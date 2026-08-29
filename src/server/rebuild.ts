/**
 * Rebuilds every projection for a launch from its whole event stream.
 *
 * The append path projects incrementally, but a demo reset writes 473 events in
 * bulk and then has nothing materialised. This walks the stream once, writing a
 * snapshot on each SNAPSHOT_EVERY boundary so "state as of N" stays a bounded
 * replay afterwards, then writes the current projection for every audience class.
 *
 * It reads the events THROUGH the caller's transaction rather than through the
 * pool. Rows inserted by an uncommitted reset are invisible to a second
 * connection, so a pooled read here would rebuild from an empty stream and
 * silently produce a launch with events and no projections.
 */
import { PROJECTOR_VERSION } from "@/contracts/projections";
import type { EventType, OperationalEvent } from "@/contracts/events";
import { AUDIENCE_CLASSES, assertClientSafe, narrowFor } from "./audience";
import { SNAPSHOT_EVERY } from "./config";
import { buildStationContext, project } from "./projector";
import { CANONICAL_STATION, toEvidence } from "./event-store";

export type Tx = {
  unsafe: (text: string, params?: readonly unknown[]) => Promise<unknown>;
};

function jsonText(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : new Date(0).toISOString();
}

/**
 * A payload written before the binding fix is a JSON *string* rather than an
 * object. Parsing defensively means an already-seeded stream still projects
 * instead of silently reducing to zeroes.
 */
function readPayload(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

function toEvent(tenantId: string, launchId: string, row: Record<string, unknown>): OperationalEvent {
  const payload = row.payload;
  return {
    seq: Number(row.seq ?? 0),
    tenantId,
    launchId,
    type: str(row.type) as EventType,
    schemaVersion: Number(row.schema_version ?? 1),
    occurredAt: iso(row.occurred_at),
    recordedAt: iso(row.recorded_at),
    actorId: str(row.actor_id),
    actorRole: str(row.actor_role),
    approvedBy: typeof row.approved_by === "string" ? row.approved_by : undefined,
    authority: typeof row.authority === "string" ? row.authority : undefined,
    reason: typeof row.reason === "string" ? row.reason : undefined,
    payload: readPayload(payload),
  };
}

export interface RebuildInput {
  readonly tenantId: string;
  readonly launchId: string;
  readonly nowIso: string;
  readonly fixtureGeneration: number;
}

export interface RebuildOutcome {
  readonly throughSeq: number;
  readonly eventCount: number;
  readonly snapshots: number;
}

export async function rebuildProjections(tx: Tx, input: RebuildInput): Promise<RebuildOutcome> {
  const rows = (await tx.unsafe(
    `select seq, type, schema_version, occurred_at, recorded_at, actor_id,
            actor_role, approved_by, authority, reason, payload
       from stanchion.operational_event
      where tenant_id = $1 and launch_id = $2
      order by seq asc`,
    [input.tenantId, input.launchId],
  )) as Record<string, unknown>[];

  const events: OperationalEvent[] = rows.map((r) => toEvent(input.tenantId, input.launchId, r));
  if (events.length === 0) {
    return { throughSeq: 0, eventCount: 0, snapshots: 0 };
  }

  let snapshots = 0;
  let lastBoundary = 0;
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (event === undefined) continue;
    const seq = event.seq;
    if (Math.floor(seq / SNAPSHOT_EVERY) > Math.floor(lastBoundary / SNAPSHOT_EVERY)) {
      const projectedAt = project({
        events: events.slice(0, i + 1),
        nowIso: input.nowIso,
        fixtureGeneration: input.fixtureGeneration,
      });
      await tx.unsafe(
        `insert into stanchion.launch_state_snapshot
           (tenant_id, launch_id, projector_version, seq, state)
         values ($1, $2, $3, $4, $5::text::jsonb)
         on conflict (tenant_id, launch_id, projector_version, seq) do nothing`,
        [input.tenantId, input.launchId, PROJECTOR_VERSION, seq, jsonText(projectedAt.console)],
      );
      snapshots += 1;
    }
    lastBoundary = seq;
  }

  const projected = project({
    events,
    nowIso: input.nowIso,
    fixtureGeneration: input.fixtureGeneration,
  });
  const throughSeq = events[events.length - 1]?.seq ?? 0;
  const evidence = toEvidence(events);
  const station = buildStationContext(projected.state, CANONICAL_STATION);

  for (const audience of AUDIENCE_CLASSES) {
    const payload = narrowFor(audience, {
      console: projected.console,
      station,
      evidence,
      broadcasts: projected.state.broadcasts,
    });
    // The same guard the append path uses: a leak rolls the transaction back
    // rather than reaching a browser.
    if (audience === "client") assertClientSafe(payload);
    await tx.unsafe(
      `insert into stanchion.launch_projection_current
         (tenant_id, launch_id, audience_class, projector_version, through_seq, state, updated_at)
       values ($1, $2, $3, $4, $5, $6::text::jsonb, now())
       on conflict (tenant_id, launch_id, audience_class, projector_version)
       do update set through_seq = excluded.through_seq,
                     state = excluded.state,
                     updated_at = now()`,
      [input.tenantId, input.launchId, audience, PROJECTOR_VERSION, throughSeq, jsonText(payload)],
    );
  }

  return { throughSeq, eventCount: events.length, snapshots };
}
