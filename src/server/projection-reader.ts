/**
 * The single read path.
 *
 * `current` prefers the materialised row for the audience, which is written
 * inside the same transaction as the append, so a read never races a projector
 * run. Three cases fall back to an on-demand projection:
 *
 *   - the station audience, because a station projection is per station and
 *     materialising one row per phone is not worth it at this scale,
 *   - `asOf`, which is by definition not the current state, and
 *   - a cache hit whose recorded time-based deadline has passed since it was
 *     written (CONFIRMED #10(a)) -- a time-sensitive figure otherwise never
 *     changes just because time passed with no new event.
 *
 * Neither path ever returns an event. The projection is the boundary.
 */
import type { OperationalEvent } from "../contracts/events";
import { PROJECTOR_VERSION } from "../contracts/projections";
import type { ConsoleProjection } from "../contracts/projections";
import { BUFFER_POLICY } from "../features/promise/inventory";
import type { Clock } from "../kernel/ports/clock";
import type { AudienceClass } from "../kernel/ports/command-bus";
import type {
  AsOfQuery,
  ProjectionQuery,
  ProjectionReader,
  ProjectionResult,
} from "../kernel/ports/projection-reader";
import { narrowFor } from "./audience";
import { fixtureGeneration } from "./config";
import { loadEvents, readCurrentProjection, readStreamHead, toEvidence } from "./event-store";
import { project } from "./projector";
import { buildStationContext } from "./projector-core";
import type { ProjectorState } from "./projector-core";

export class LaunchNotFoundError extends Error {
  constructor(launchId: string) {
    super("Launch " + launchId + " does not exist for this tenant.");
    this.name = "LaunchNotFoundError";
  }
}

export interface AudienceView {
  readonly projectorVersion: number;
  readonly fixtureGeneration: number;
  readonly throughSeq: number;
  readonly state: unknown;
}

/** Shared by `projectView` and `projectAsOf`: load, fold, narrow. The two
 *  differ only in what instant they treat as "now". */
async function projectAtSeq(
  tenantId: string,
  launchId: string,
  audience: AudienceClass,
  station: string | null,
  upToSeq: number | null,
  nowIsoFor: (events: readonly OperationalEvent[]) => string,
): Promise<AudienceView> {
  const head = await readStreamHead(tenantId, launchId);
  if (head === null) throw new LaunchNotFoundError(launchId);

  const events = await loadEvents(tenantId, launchId, upToSeq);
  const projected = project({
    events,
    nowIso: nowIsoFor(events),
    fixtureGeneration: head.fixtureGeneration,
  });
  const state = narrowFor(audience, {
    console: projected.console,
    station: station === null ? null : buildStationContext(projected.state, station),
    evidence: toEvidence(events),
    broadcasts: projected.state.broadcasts,
  });
  return {
    projectorVersion: PROJECTOR_VERSION,
    fixtureGeneration: head.fixtureGeneration,
    throughSeq: projected.console.throughSeq,
    state,
  };
}

/**
 * Project the stream (optionally truncated at `upToSeq`) and narrow it for one
 * audience, evaluated at the CURRENT instant. Used by the station audience and
 * by any live delta whose window stops short of the high watermark. Never use
 * this for a deliberate historical read -- see `projectAsOf`.
 */
export async function projectView(
  tenantId: string,
  launchId: string,
  audience: AudienceClass,
  station: string | null,
  upToSeq: number | null,
  clock: Clock,
): Promise<AudienceView> {
  return projectAtSeq(tenantId, launchId, audience, station, upToSeq, () => clock.now());
}

/**
 * The instant a deliberate historical read is evaluated at: the RECORDED
 * `recordedAt` of the last event at or before the basis sequence, never
 * today's wall-clock. Pure and exported so the "recorded, not wall-clock"
 * rule is directly testable without a database. CONFIRMED #10(b): using the
 * current clock here means the exact same historical sequence describes a
 * different state depending on what day it happens to be viewed -- a
 * count-age freeze, a service-window remaining-capacity figure, all drift by
 * however long has passed since the events themselves occurred, even though
 * nothing about the past changed. `fallbackNowIso` is used only when the
 * stream (truncated to the basis sequence) has no events at all, so there is
 * no recorded instant to read.
 */
export function basisInstant(events: readonly OperationalEvent[], fallbackNowIso: string): string {
  return events.length > 0 ? events[events.length - 1].recordedAt : fallbackNowIso;
}

/**
 * Like `projectView`, but for a DELIBERATE historical read -- `asOf`, replay,
 * a frozen report. See `basisInstant` for why this never uses the live clock
 * except as a last-resort fallback.
 */
export async function projectAsOf(
  tenantId: string,
  launchId: string,
  audience: AudienceClass,
  station: string | null,
  upToSeq: number | null,
  clock: Clock,
): Promise<AudienceView> {
  return projectAtSeq(tenantId, launchId, audience, station, upToSeq, (events) =>
    basisInstant(events, clock.now()),
  );
}

/**
 * Whether the launch's physical-count freeze boundary (docs/PROMISE-LEDGER.md:
 * "count older than 60 minutes") has been crossed since a materialised
 * operator row was written. CONFIRMED #10(a).
 *
 * `frozenCountAgeSec` is the count's age the row recorded AT THE TIME it was
 * written. Adding the wall-clock time elapsed since then gives the count's
 * TRUE age now, without folding the whole event stream just to answer "has
 * this one deadline passed" -- the cheap check this function exists to be.
 */
export function inventoryFreezeCrossed(
  frozenCountAgeSec: number | null,
  updatedAtIso: string,
  nowIso: string,
): boolean {
  if (frozenCountAgeSec === null) return false;
  // Already >= frozen at write time: the cached row already reflects it.
  if (frozenCountAgeSec > BUFFER_POLICY.staleMaxAgeSec) return false;
  const updatedAtMs = Date.parse(updatedAtIso);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(updatedAtMs) || !Number.isFinite(nowMs)) return false;
  const elapsedSec = Math.max(0, (nowMs - updatedAtMs) / 1000);
  return frozenCountAgeSec + elapsedSec > BUFFER_POLICY.staleMaxAgeSec;
}

/** Reads `inventory.countAgeSec` out of an already-narrowed operator-audience
 *  payload without assuming anything else about its shape. */
export function countAgeSecFromOperatorState(state: unknown): number | null {
  if (state === null || typeof state !== "object") return null;
  const inventory = (state as Record<string, unknown>)["inventory"];
  if (inventory === null || typeof inventory !== "object") return null;
  const countAgeSec = (inventory as Record<string, unknown>)["countAgeSec"];
  return typeof countAgeSec === "number" && Number.isFinite(countAgeSec) ? countAgeSec : null;
}

export async function currentView(
  tenantId: string,
  launchId: string,
  audience: AudienceClass,
  station: string | null,
  clock: Clock,
): Promise<AudienceView> {
  if (audience === "station") {
    return projectView(tenantId, launchId, audience, station, null, clock);
  }
  const head = await readStreamHead(tenantId, launchId);
  if (head === null) throw new LaunchNotFoundError(launchId);

  const stored = await readCurrentProjection(tenantId, launchId, audience);
  if (stored === null || stored.throughSeq !== head.lastSeq) {
    // No materialised row yet, or one written by an older projector version.
    return projectView(tenantId, launchId, audience, station, null, clock);
  }

  // CONFIRMED #10(a): the sequence has not moved, but time alone may have
  // crossed the one deadline this product tracks -- the inventory count's
  // 60-minute freeze boundary. The operator row (materialised alongside every
  // audience, in the same transaction, so its `updatedAt` matches this row's)
  // is the cheap place to read that signal regardless of which audience was
  // actually requested.
  const operatorRow =
    audience === "operator" ? stored : await readCurrentProjection(tenantId, launchId, "operator");
  if (
    operatorRow !== null &&
    operatorRow.throughSeq === head.lastSeq &&
    inventoryFreezeCrossed(countAgeSecFromOperatorState(operatorRow.state), operatorRow.updatedAt, clock.now())
  ) {
    return projectView(tenantId, launchId, audience, station, null, clock);
  }

  return {
    projectorVersion: PROJECTOR_VERSION,
    fixtureGeneration: head.fixtureGeneration,
    throughSeq: stored.throughSeq,
    state: stored.state,
  };
}

/**
 * The port's generic is caller-asserted: a jsonb column cannot prove it holds a
 * `T`. This is the only place that assertion is made, and it is made once.
 */
function decode<T>(state: unknown): T {
  return state as T;
}

export interface ProjectionReaderDeps {
  /** From the signed session. */
  readonly tenantId: string;
  readonly clock: Clock;
}

function stationOf(query: ProjectionQuery): string | null {
  return query.audience === "station" && query.view.length > 0 ? query.view : null;
}

export function createProjectionReader(deps: ProjectionReaderDeps): ProjectionReader {
  return {
    async current<T>(q: ProjectionQuery): Promise<ProjectionResult<T>> {
      const view = await currentView(deps.tenantId, q.launchId, q.audience, stationOf(q), deps.clock);
      return {
        projectorVersion: view.projectorVersion,
        throughSeq: view.throughSeq,
        state: decode<T>(view.state),
      };
    },
    async asOf<T>(q: AsOfQuery): Promise<ProjectionResult<T>> {
      // `seq` is a recorded launch sequence, never a wall-clock time -- and
      // CONFIRMED #10(b): the state at that sequence is evaluated as of the
      // RECORDED instant it was appended, never today's wall-clock.
      const view = await projectAsOf(
        deps.tenantId,
        q.launchId,
        q.audience,
        stationOf(q),
        q.seq,
        deps.clock,
      );
      return {
        projectorVersion: view.projectorVersion,
        throughSeq: view.throughSeq,
        state: decode<T>(view.state),
      };
    },
  };
}

/** Used by /api/health, which has no launch in hand. */
export function configuredFixtureGeneration(): number {
  return fixtureGeneration();
}

/**
 * The full, unredacted `ProjectorState` alongside the operator
 * `ConsoleProjection`, for the rare server-side caller that must build its
 * OWN redaction rather than pick one of the four audience classes -- today,
 * only the public guest pass (`/api/pass/{code}`), which has no session and
 * therefore no `AudienceClass` to ask `currentView` for. Nothing returned
 * here is safe to hand to a browser directly; the caller redacts it.
 */
export async function currentRawView(
  tenantId: string,
  launchId: string,
  clock: Clock,
): Promise<{ readonly state: ProjectorState; readonly console: ConsoleProjection } | null> {
  const head = await readStreamHead(tenantId, launchId);
  if (head === null) return null;
  const events = await loadEvents(tenantId, launchId, null);
  return project({ events, nowIso: clock.now(), fixtureGeneration: head.fixtureGeneration });
}
