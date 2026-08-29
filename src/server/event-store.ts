/**
 * The append path. One transaction, or nothing.
 *
 * In order:
 *   1. idempotency lookup on (tenant_id, launch_id, key)
 *   2. UPDATE launch_stream SET last_seq = last_seq + N RETURNING last_seq
 *   3. insert the event rows
 *   4. project, and write launch_projection_current for EVERY audience class
 *   5. write a launch_state_snapshot every SNAPSHOT_EVERY events
 *   6. write the idempotency row
 *   7. commit
 *
 * The row lock taken by step 2 is the whole concurrency story. Two commands on
 * the same launch serialise on that single row; commands on different launches
 * never contend. At the operational scale this product runs at - a few people
 * with phones outside one store - that is ample, and it is far easier to reason
 * about than an advisory lock or an optimistic retry loop.
 *
 * If any step throws, nothing is written: no event, no sequence increment, no
 * projection. A half-appended command is worse than a rejected one, because the
 * audit trail would then describe something that never happened.
 */
import type { EventType, OperationalEvent } from "../contracts/events";
import { AUTHORITY_REQUIRED } from "../contracts/events";
import { PROJECTOR_VERSION } from "../contracts/projections";
import type { AudienceClass, CommandFailure } from "../kernel/ports/command-bus";
import { assertClientSafe, AUDIENCE_CLASSES, narrowFor } from "./audience";
import type { AuditorEvidenceRow } from "./audience";
import { errorMessage, SNAPSHOT_EVERY, sqlStateOf, UNIQUE_VIOLATION } from "./config";
import { getSql } from "./db";
import type { Db } from "./db";
import { asEventType } from "./event-types";
import { decideIdempotency } from "./idempotency";
import type { IdempotencyRecord } from "./idempotency";
import { asRecord, buildStationContext } from "./projector-core";
import { project } from "./projector";

/** The station identity used for the stored station-audience row. A request for
 *  a specific station is answered by projecting on demand; this row exists so
 *  every audience class is materialised, as the schema requires. */
export const CANONICAL_STATION = "all-stations";

export interface DraftEvent {
  readonly type: EventType;
  readonly payload: Record<string, unknown>;
  /** Device or authoring time. Defaults to the command's clock reading. */
  readonly occurredAt?: string;
  readonly reason?: string;
  readonly approvedBy?: string;
  readonly authority?: string;
}

export interface LaunchBootstrap {
  readonly name: string;
  readonly city: string;
  readonly venue: string;
  readonly opensAt: string | null;
  readonly closesAt: string | null;
}

export type PlanOutcome =
  | { readonly ok: true; readonly events: readonly DraftEvent[] }
  | { readonly ok: false; readonly error: CommandFailure };

export interface AppendInput {
  readonly tenantId: string;
  readonly launchId: string;
  readonly commandType: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly actorId: string;
  readonly actorRole: string;
  /** From the Clock port. Used as recordedAt and as the projection's `now`. */
  readonly nowIso: string;
  /** Mutually exclusive with `plan` -- exactly one is supplied. */
  readonly events?: readonly DraftEvent[];
  /**
   * For a command whose event CONTENT depends on current stream state (only
   * `IssuePromise` today: it must plan through the promise ledger and can only
   * accept a planner-matching intent -- CONFIRMED #1). Runs AFTER the
   * per-launch row lock is acquired and BEFORE any sequence is allocated,
   * given the fully caught-up event stream read through the SAME transaction
   * that holds the lock, so no concurrent append can be missed or raced.
   * Returning `ok: false` aborts before any sequence is consumed -- refusing
   * the command costs nothing in the stream's sequence space.
   */
  readonly plan?: (events: readonly OperationalEvent[]) => PlanOutcome;
  /** Present only for CreateLaunch, which has to create the stream it appends to. */
  readonly bootstrap?: LaunchBootstrap;
}

export type AppendOutcome =
  | {
      readonly ok: true;
      readonly throughSeq: number;
      readonly emitted: readonly string[];
      readonly replayed: boolean;
    }
  | { readonly ok: false; readonly error: CommandFailure };

// ---------------------------------------------------------------------------
// Row decoding. int8 comes back as a string and timestamptz as a Date, so every
// column is converted explicitly rather than trusted.
// ---------------------------------------------------------------------------

type IdemRow = {
  command_type: string;
  request_hash: string;
  through_seq: unknown;
  emitted: unknown;
};

type AllocRow = {
  last_seq: unknown;
  fixture_generation: unknown;
};

type EventRow = {
  seq: unknown;
  type: string;
  schema_version: unknown;
  occurred_at: unknown;
  recorded_at: unknown;
  actor_id: string;
  actor_role: string;
  approved_by: string | null;
  authority: string | null;
  reason: string | null;
  payload: unknown;
};

type ProjectionRow = {
  through_seq: unknown;
  state: unknown;
  updated_at: unknown;
};

export function toInt(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return "";
}

function toStringList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) if (typeof item === "string") out.push(item);
  return out;
}

/**
 * postgres.js types `sql.json()` against a structural JSON type that an
 * interface cannot satisfy - interfaces get no implicit index signature - so a
 * ConsoleProjection is rejected even though it is plain data. Serialising here
 * and casting in SQL keeps the parameter a plain string and keeps the types
 * honest, with no cast on our side.
 */
function jsonText(value: unknown): string {
  return JSON.stringify(value ?? null) ?? "null";
}

/**
 * A jsonb column can come back as an object or, if it was written through a
 * driver path that JSON-encoded an already-serialised string, as a JSON string
 * one level too deep. Unwrapping here means a stream written by either path
 * still projects, instead of silently reducing to zeroes.
 */
function unwrapJson(raw: unknown): unknown {
  let value = raw;
  for (let i = 0; i < 2 && typeof value === "string"; i += 1) {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return {};
    }
  }
  return value;
}

function rowToEvent(tenantId: string, launchId: string, row: EventRow): OperationalEvent | null {
  const type = asEventType(row.type);
  // Unreachable in practice: every write goes through DraftEvent, whose type is
  // the EventType union. Guarded anyway rather than casting a bare string.
  if (type === null) return null;
  return {
    seq: toInt(row.seq),
    tenantId,
    launchId,
    type,
    schemaVersion: toInt(row.schema_version),
    occurredAt: toIso(row.occurred_at),
    recordedAt: toIso(row.recorded_at),
    actorId: row.actor_id,
    actorRole: row.actor_role,
    approvedBy: row.approved_by ?? undefined,
    authority: row.authority ?? undefined,
    reason: row.reason ?? undefined,
    payload: asRecord(unwrapJson(row.payload)),
  };
}

function rowsToEvents(
  tenantId: string,
  launchId: string,
  rows: readonly EventRow[],
): readonly OperationalEvent[] {
  const out: OperationalEvent[] = [];
  for (const row of rows) {
    const event = rowToEvent(tenantId, launchId, row);
    if (event !== null) out.push(event);
  }
  return out;
}

/** The auditor's index: what happened, in recorded order, under whose authority.
 *  Deliberately without payloads - raw events never reach a browser. */
export function toEvidence(events: readonly OperationalEvent[]): readonly AuditorEvidenceRow[] {
  return events.map((e) => ({
    seq: e.seq,
    type: e.type,
    actorId: e.actorId,
    actorRole: e.actorRole,
    occurredAt: e.occurredAt,
    recordedAt: e.recordedAt,
    approvedBy: e.approvedBy ?? null,
    authority: e.authority ?? null,
    reason: e.reason ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export interface StreamHead {
  readonly lastSeq: number;
  readonly fixtureGeneration: number;
}

export async function readStreamHead(
  tenantId: string,
  launchId: string,
): Promise<StreamHead | null> {
  const sql = await getSql();
  const rows = await sql<AllocRow[]>`
    select last_seq, fixture_generation
      from stanchion.launch_stream
     where tenant_id = ${tenantId} and launch_id = ${launchId}
  `;
  if (rows.length === 0) return null;
  return {
    lastSeq: toInt(rows[0].last_seq),
    fixtureGeneration: toInt(rows[0].fixture_generation),
  };
}

/** Ordered by recorded seq. `upToSeq` is inclusive; null means the whole stream. */
export async function loadEvents(
  tenantId: string,
  launchId: string,
  upToSeq: number | null,
): Promise<readonly OperationalEvent[]> {
  const sql = await getSql();
  const rows =
    upToSeq === null
      ? await sql<EventRow[]>`
          select seq, type, schema_version, occurred_at, recorded_at, actor_id,
                 actor_role, approved_by, authority, reason, payload
            from stanchion.operational_event
           where tenant_id = ${tenantId} and launch_id = ${launchId}
           order by seq asc
        `
      : await sql<EventRow[]>`
          select seq, type, schema_version, occurred_at, recorded_at, actor_id,
                 actor_role, approved_by, authority, reason, payload
            from stanchion.operational_event
           where tenant_id = ${tenantId} and launch_id = ${launchId} and seq <= ${upToSeq}
           order by seq asc
        `;
  return rowsToEvents(tenantId, launchId, rows);
}

/** Events in (fromExclusive, throughSeq]. The delta window of the poll contract. */
export async function loadEventRange(
  tenantId: string,
  launchId: string,
  fromExclusive: number,
  throughSeq: number,
): Promise<readonly OperationalEvent[]> {
  const sql = await getSql();
  const rows = await sql<EventRow[]>`
    select seq, type, schema_version, occurred_at, recorded_at, actor_id,
           actor_role, approved_by, authority, reason, payload
      from stanchion.operational_event
     where tenant_id = ${tenantId} and launch_id = ${launchId}
       and seq > ${fromExclusive} and seq <= ${throughSeq}
     order by seq asc
  `;
  return rowsToEvents(tenantId, launchId, rows);
}

export interface StoredProjection {
  readonly throughSeq: number;
  readonly state: unknown;
  /** When this row was written. CONFIRMED #10: staleness is judged from this,
   *  not from the moment it happens to be read. */
  readonly updatedAt: string;
}

export async function readCurrentProjection(
  tenantId: string,
  launchId: string,
  audience: AudienceClass,
): Promise<StoredProjection | null> {
  const sql = await getSql();
  const rows = await sql<ProjectionRow[]>`
    select through_seq, state, updated_at
      from stanchion.launch_projection_current
     where tenant_id = ${tenantId} and launch_id = ${launchId}
       and audience_class = ${audience} and projector_version = ${PROJECTOR_VERSION}
  `;
  if (rows.length === 0) return null;
  return {
    throughSeq: toInt(rows[0].through_seq),
    state: unwrapJson(rows[0].state),
    updatedAt: toIso(rows[0].updated_at),
  };
}

async function readIdempotency(
  sql: Db,
  tenantId: string,
  launchId: string,
  key: string,
): Promise<IdempotencyRecord | null> {
  const rows = await sql<IdemRow[]>`
    select command_type, request_hash, through_seq, emitted
      from stanchion.command_idempotency
     where tenant_id = ${tenantId} and launch_id = ${launchId} and key = ${key}
  `;
  if (rows.length === 0) return null;
  return {
    commandType: rows[0].command_type,
    requestHash: rows[0].request_hash,
    throughSeq: toInt(rows[0].through_seq),
    emitted: toStringList(rows[0].emitted),
  };
}

// ---------------------------------------------------------------------------
// The append
// ---------------------------------------------------------------------------

function authorityGapsIn(events: readonly DraftEvent[]): readonly string[] {
  const gaps: string[] = [];
  for (const e of events) {
    if (!AUTHORITY_REQUIRED.has(e.type)) continue;
    if (e.authority === undefined || e.approvedBy === undefined) {
      gaps.push(e.type + " requires a named authority and an approver");
    }
  }
  return gaps;
}

export async function appendEvents(input: AppendInput): Promise<AppendOutcome> {
  let sql: Db;
  try {
    sql = await getSql();
  } catch (err) {
    return { ok: false, error: { code: "INTERNAL", message: errorMessage(err) } };
  }

  if (input.events === undefined && input.plan === undefined) {
    return {
      ok: false,
      error: { code: "VALIDATION_FAILED", message: "appendEvents requires either events or plan." },
    };
  }
  if (input.events !== undefined && input.plan !== undefined) {
    return {
      ok: false,
      error: { code: "VALIDATION_FAILED", message: "appendEvents accepts either events or plan, not both." },
    };
  }

  // Authority is checked against whatever `events` was supplied up front; a
  // `plan`-based command's events are not known yet and are checked again
  // once the planner has run, inside the transaction, before they are ever
  // written.
  if (input.events !== undefined) {
    const gaps = authorityGapsIn(input.events);
    if (gaps.length > 0) {
      return {
        ok: false,
        error: { code: "UNAUTHORIZED", message: gaps.join("; ") },
      };
    }
  }

  let outcome: AppendOutcome = {
    ok: false,
    error: { code: "INTERNAL", message: "The append transaction did not complete." },
  };

  try {
    await sql.begin(async (tx) => {
      // 1. Idempotency. Decided before anything is allocated or written.
      const idemRows = await tx<IdemRow[]>`
        select command_type, request_hash, through_seq, emitted
          from stanchion.command_idempotency
         where tenant_id = ${input.tenantId}
           and launch_id = ${input.launchId}
           and key = ${input.idempotencyKey}
      `;
      const existing: IdempotencyRecord | null =
        idemRows.length === 0
          ? null
          : {
              commandType: idemRows[0].command_type,
              requestHash: idemRows[0].request_hash,
              throughSeq: toInt(idemRows[0].through_seq),
              emitted: toStringList(idemRows[0].emitted),
            };

      const decision = decideIdempotency(existing, input.commandType, input.requestHash);
      if (decision.kind === "replay") {
        outcome = {
          ok: true,
          throughSeq: decision.throughSeq,
          emitted: decision.emitted,
          replayed: true,
        };
        return;
      }
      if (decision.kind === "conflict") {
        outcome = { ok: false, error: { code: "IDEMPOTENCY_CONFLICT", message: decision.reason } };
        return;
      }

      // CreateLaunch has to create the stream it is about to append to.
      // (Never combined with `plan`: nothing plans against a stream that does
      // not exist yet.)
      const bootstrap = input.bootstrap;
      if (bootstrap !== undefined) {
        await tx`
          insert into stanchion.tenant (id, slug, display_name, is_demo)
          values (${input.tenantId}, ${input.tenantId}, ${input.tenantId}, true)
          on conflict (id) do nothing
        `;
        await tx`
          insert into stanchion.launch (tenant_id, id, name, city, venue, opens_at, closes_at)
          values (${input.tenantId}, ${input.launchId}, ${bootstrap.name}, ${bootstrap.city},
                  ${bootstrap.venue}, ${bootstrap.opensAt}, ${bootstrap.closesAt})
          on conflict (tenant_id, id) do nothing
        `;
        await tx`
          insert into stanchion.launch_stream (tenant_id, launch_id)
          values (${input.tenantId}, ${input.launchId})
          on conflict (tenant_id, launch_id) do nothing
        `;
      }

      let draftEvents: readonly DraftEvent[];
      if (input.plan === undefined) {
        draftEvents = input.events ?? [];
      } else {
        // 2a. Take the per-launch row lock BEFORE reading state, so the
        // planner sees a fully caught-up, race-free view: no concurrent
        // append (which itself needs this same row) can land between the
        // read and the decision. `for update` locks without yet knowing how
        // many sequences the plan will consume.
        const locked = await tx<AllocRow[]>`
          select last_seq, fixture_generation
            from stanchion.launch_stream
           where tenant_id = ${input.tenantId} and launch_id = ${input.launchId}
           for update
        `;
        if (locked.length === 0) {
          outcome = {
            ok: false,
            error: {
              code: "PRECONDITION_FAILED",
              message: "Launch " + input.launchId + " does not exist for this tenant.",
            },
          };
          return;
        }
        const priorRows = await tx<EventRow[]>`
          select seq, type, schema_version, occurred_at, recorded_at, actor_id,
                 actor_role, approved_by, authority, reason, payload
            from stanchion.operational_event
           where tenant_id = ${input.tenantId} and launch_id = ${input.launchId}
           order by seq asc
        `;
        const priorEvents = rowsToEvents(input.tenantId, input.launchId, priorRows);
        const planned = input.plan(priorEvents);
        if (!planned.ok) {
          outcome = { ok: false, error: planned.error };
          return;
        }
        draftEvents = planned.events;

        const gaps = authorityGapsIn(draftEvents);
        if (gaps.length > 0) {
          outcome = { ok: false, error: { code: "UNAUTHORIZED", message: gaps.join("; ") } };
          return;
        }
      }

      const count = draftEvents.length;
      if (count === 0) {
        outcome = {
          ok: false,
          error: { code: "VALIDATION_FAILED", message: "A command must emit at least one event." },
        };
        return;
      }

      // 2b. Allocate a contiguous block of sequences. For the plain `events`
      // path this row lock IS the serialisation point (identical to before);
      // for the `plan` path the row is already locked above and this simply
      // records how many sequences the plan actually consumed.
      const alloc = await tx<AllocRow[]>`
        update stanchion.launch_stream
           set last_seq = last_seq + ${count}
         where tenant_id = ${input.tenantId} and launch_id = ${input.launchId}
        returning last_seq, fixture_generation
      `;
      if (alloc.length === 0) {
        outcome = {
          ok: false,
          error: {
            code: "PRECONDITION_FAILED",
            message: "Launch " + input.launchId + " does not exist for this tenant.",
          },
        };
        return;
      }
      const throughSeq = toInt(alloc[0].last_seq);
      const priorSeq = throughSeq - count;
      const generation = toInt(alloc[0].fixture_generation);

      // 3. Insert the events, each individually sequenced.
      for (let i = 0; i < count; i += 1) {
        const draft = draftEvents[i];
        const seq = priorSeq + 1 + i;
        await tx`
          insert into stanchion.operational_event
            (tenant_id, launch_id, seq, type, schema_version, occurred_at, recorded_at,
             actor_id, actor_role, approved_by, authority, reason, payload)
          values
            (${input.tenantId}, ${input.launchId}, ${seq}, ${draft.type}, 1,
             ${draft.occurredAt ?? input.nowIso}, ${input.nowIso},
             ${input.actorId}, ${input.actorRole},
             ${draft.approvedBy ?? null}, ${draft.authority ?? null}, ${draft.reason ?? null},
             ${jsonText(draft.payload)}::jsonb)
        `;
      }

      // 4. Project the whole stream and materialise every audience class.
      const rows = await tx<EventRow[]>`
        select seq, type, schema_version, occurred_at, recorded_at, actor_id,
               actor_role, approved_by, authority, reason, payload
          from stanchion.operational_event
         where tenant_id = ${input.tenantId} and launch_id = ${input.launchId}
         order by seq asc
      `;
      const events = rowsToEvents(input.tenantId, input.launchId, rows);
      const projected = project({
        events,
        nowIso: input.nowIso,
        fixtureGeneration: generation,
      });
      const evidence = toEvidence(events);
      const station = buildStationContext(projected.state, CANONICAL_STATION);

      for (const audience of AUDIENCE_CLASSES) {
        const payload = narrowFor(audience, {
          console: projected.console,
          station,
          evidence,
          broadcasts: projected.state.broadcasts,
        });
        // Redaction is server-side and it is checked here, not in React. A
        // projector change that leaks a restricted field rolls the whole
        // command back rather than reaching a browser.
        if (audience === "client") assertClientSafe(payload);
        await tx`
          insert into stanchion.launch_projection_current
            (tenant_id, launch_id, audience_class, projector_version, through_seq, state, updated_at)
          values
            (${input.tenantId}, ${input.launchId}, ${audience}, ${PROJECTOR_VERSION},
             ${throughSeq}, ${jsonText(payload)}::jsonb, now())
          on conflict (tenant_id, launch_id, audience_class, projector_version)
          do update set through_seq = excluded.through_seq,
                        state = excluded.state,
                        updated_at = now()
        `;
      }

      // 5. Snapshot on every SNAPSHOT_EVERY boundary crossed, so "state as of N"
      //    is a bounded replay rather than a full one.
      if (Math.floor(throughSeq / SNAPSHOT_EVERY) > Math.floor(priorSeq / SNAPSHOT_EVERY)) {
        await tx`
          insert into stanchion.launch_state_snapshot
            (tenant_id, launch_id, projector_version, seq, state)
          values
            (${input.tenantId}, ${input.launchId}, ${PROJECTOR_VERSION}, ${throughSeq},
             ${jsonText(projected.console)}::jsonb)
          on conflict (tenant_id, launch_id, projector_version, seq) do nothing
        `;
      }

      // 6. Record the idempotency key last, so it can only exist if everything
      //    above succeeded.
      const emitted = draftEvents.map((e) => e.type);
      await tx`
        insert into stanchion.command_idempotency
          (tenant_id, launch_id, key, command_type, request_hash, through_seq, emitted)
        values
          (${input.tenantId}, ${input.launchId}, ${input.idempotencyKey}, ${input.commandType},
           ${input.requestHash}, ${throughSeq}, ${jsonText(emitted)}::jsonb)
      `;

      outcome = { ok: true, throughSeq, emitted, replayed: false };
    });
  } catch (err) {
    if (sqlStateOf(err) === UNIQUE_VIOLATION) {
      // A concurrent request with the same key committed first. Re-read and
      // answer as a replay or a conflict rather than as an internal error.
      try {
        const record = await readIdempotency(sql, input.tenantId, input.launchId, input.idempotencyKey);
        const decision = decideIdempotency(record, input.commandType, input.requestHash);
        if (decision.kind === "replay") {
          return {
            ok: true,
            throughSeq: decision.throughSeq,
            emitted: decision.emitted,
            replayed: true,
          };
        }
        if (decision.kind === "conflict") {
          return { ok: false, error: { code: "IDEMPOTENCY_CONFLICT", message: decision.reason } };
        }
      } catch {
        // fall through to INTERNAL
      }
    }
    return { ok: false, error: { code: "INTERNAL", message: errorMessage(err) } };
  }

  return outcome;
}
