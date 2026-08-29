/**
 * The projector, wired to the promise ledger.
 *
 * projector-core.ts is the pure reduction and knows nothing about promises.
 * This file is the seam: it folds the events, asks the promise engine for the
 * ledger, and assembles the console projection. It exists separately so the
 * reducer stays testable without the promise workstream, and so there is
 * exactly one place where the ledger is computed.
 *
 * The ledger itself is owned by src/features/promise/** and is deliberately NOT
 * reimplemented here. Forecast, eligibility and commitment are three different
 * things, and a second implementation of that distinction is a second chance to
 * collapse it.
 */
import type { OperationalEvent } from "../contracts/events";
import type { ConsoleProjection } from "../contracts/projections";
import { computeLedger } from "../features/promise/ledger";
import { DEFAULT_CLOSE_CUSHION_MIN } from "./config";
import type { ProjectorState, StationContext } from "./projector-core";
import { buildStationContext, foldEvents, initialState, reduce, toConsole } from "./projector-core";

export interface ProjectInput {
  readonly events: readonly OperationalEvent[];
  /** From the Clock port. */
  readonly nowIso: string;
  readonly fixtureGeneration: number;
  readonly closeCushionMin?: number;
}

export interface ProjectOutput {
  readonly state: ProjectorState;
  readonly console: ConsoleProjection;
}

export function project(input: ProjectInput): ProjectOutput {
  const state = foldEvents(input.events);
  const ledger = computeLedger({
    events: input.events,
    nowIso: input.nowIso,
    // With no published close time the ledger has no service window to reason
    // about; passing `now` makes the remaining window zero rather than infinite,
    // which is the conservative direction.
    closeTimeIso: state.closesAt ?? input.nowIso,
    closeCushionMin: input.closeCushionMin ?? DEFAULT_CLOSE_CUSHION_MIN,
  });
  return {
    state,
    console: toConsole(state, { nowIso: input.nowIso, fixtureGeneration: input.fixtureGeneration }, ledger),
  };
}

export { buildStationContext, foldEvents, initialState, reduce, toConsole };
export type { ProjectorState, StationContext };
export {
  assertClientSafe,
  AUDIENCE_CLASSES,
  findForbiddenField,
  narrowFor,
  toAuditorProjection,
  toClientProjection,
  toStationProjection,
} from "./audience";
export type { AuditorEvidenceRow, AuditorProjection, AudiencePayload, NarrowInput } from "./audience";
