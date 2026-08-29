/**
 * The single read path.
 *
 * `current` prefers the materialised row for the audience, which is written
 * inside the same transaction as the append, so a read never races a projector
 * run. Two cases fall back to an on-demand projection:
 *
 *   - the station audience, because a station projection is per station and
 *     materialising one row per phone is not worth it at this scale, and
 *   - `asOf`, which is by definition not the current state.
 *
 * Neither path ever returns an event. The projection is the boundary.
 */
import { PROJECTOR_VERSION } from "../contracts/projections";
import type { ConsoleProjection } from "../contracts/projections";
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

/**
 * Project the stream (optionally truncated at `upToSeq`) and narrow it for one
 * audience. Used by asOf, by the station audience, and by any delta whose
 * window stops short of the high watermark.
 */
export async function projectView(
  tenantId: string,
  launchId: string,
  audience: AudienceClass,
  station: string | null,
  upToSeq: number | null,
  clock: Clock,
): Promise<AudienceView> {
  const head = await readStreamHead(tenantId, launchId);
  if (head === null) throw new LaunchNotFoundError(launchId);

  const events = await loadEvents(tenantId, launchId, upToSeq);
  const projected = project({
    events,
    nowIso: clock.now(),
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
      // `seq` is a recorded launch sequence, never a wall-clock time.
      const view = await projectView(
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
