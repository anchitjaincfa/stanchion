/**
 * Replay state, as a reducer with no React in it.
 *
 * The scrubber moves over RECORDED SEQUENCE. There is no time axis anywhere in
 * this file, and that is the point: an offline handheld submits events whose
 * device clock precedes events already recorded, so a time slider would let a
 * viewer stand at a moment the system was never in.
 *
 * The second rule this file exists to enforce: when `projectorVersion` changes,
 * every locally held snapshot is discarded. A projector change means the same
 * sequence now means something different, and mixing the two produces a view
 * that was never true under either version.
 */
import type { AudienceClass, SnapshotEnvelope } from "./projection-source";
import { DEFAULT_REPLAY_SEQ } from "./markers";

export type ReplayStatus = "idle" | "loading" | "ready" | "error";

export interface ReplayState {
  /** Where the scrubber is. */
  readonly requestedSeq: number;
  readonly audience: AudienceClass;
  readonly status: ReplayStatus;
  readonly error: string | null;
  readonly envelope: SnapshotEnvelope | null;
  readonly projectorVersion: number | null;
  readonly firstSeq: number;
  readonly headSeq: number | null;
  /** Set when a projector-version change forced local state to be thrown away. */
  readonly discardedForProjectorChange: boolean;
}

export type ReplayAction =
  | { readonly type: "scrub"; readonly seq: number }
  | { readonly type: "setAudience"; readonly audience: AudienceClass }
  | { readonly type: "boundsLoaded"; readonly firstSeq: number; readonly headSeq: number }
  | { readonly type: "loadStarted"; readonly seq: number }
  | { readonly type: "loadSucceeded"; readonly envelope: SnapshotEnvelope }
  | { readonly type: "loadFailed"; readonly seq: number; readonly message: string }
  | { readonly type: "acknowledgeDiscard" };

export function initialReplayState(
  audience: AudienceClass = "operator",
  seq: number = DEFAULT_REPLAY_SEQ,
): ReplayState {
  return {
    requestedSeq: seq,
    audience,
    status: "idle",
    error: null,
    envelope: null,
    projectorVersion: null,
    firstSeq: 1,
    headSeq: null,
    discardedForProjectorChange: false,
  };
}

function clamp(seq: number, firstSeq: number, headSeq: number | null): number {
  const floored = Math.floor(seq);
  const low = Math.max(firstSeq, floored);
  return headSeq === null ? low : Math.min(headSeq, low);
}

export function replayReducer(state: ReplayState, action: ReplayAction): ReplayState {
  switch (action.type) {
    case "scrub": {
      const seq = clamp(action.seq, state.firstSeq, state.headSeq);
      if (seq === state.requestedSeq) return state;
      // The snapshot already held is for a different position. It stays in
      // state so the next read can be compared against it, but the status drops
      // out of "ready" so nothing stale can be rendered under the new label.
      return { ...state, requestedSeq: seq, status: "idle" };
    }

    case "setAudience": {
      if (action.audience === state.audience) return state;
      // The payload for a different audience is a different, separately redacted
      // projection. Nothing already loaded may be shown while the new one is in
      // flight, or a viewer would briefly see the previous audience's fields.
      return { ...state, audience: action.audience, envelope: null, status: "idle", error: null };
    }

    case "boundsLoaded": {
      const headSeq = action.headSeq;
      return {
        ...state,
        firstSeq: action.firstSeq,
        headSeq,
        requestedSeq: clamp(state.requestedSeq, action.firstSeq, headSeq),
      };
    }

    case "loadStarted": {
      if (action.seq !== state.requestedSeq) return state;
      return { ...state, status: "loading", error: null };
    }

    case "loadSucceeded": {
      const envelope = action.envelope;

      // A projector-version change invalidates every locally held snapshot.
      // Discard, do not merge: the same sequence means something different now.
      if (state.projectorVersion !== null && envelope.projectorVersion !== state.projectorVersion) {
        return {
          ...initialReplayState(state.audience, DEFAULT_REPLAY_SEQ),
          firstSeq: state.firstSeq,
          headSeq: state.headSeq,
          projectorVersion: envelope.projectorVersion,
          discardedForProjectorChange: true,
        };
      }

      // A response for a sequence the scrubber has already moved off is stale.
      if (envelope.requestedSeq !== state.requestedSeq) {
        return state.projectorVersion === null
          ? { ...state, projectorVersion: envelope.projectorVersion }
          : state;
      }

      if (envelope.snapshot.audience !== state.audience) {
        // Same reason: an in-flight response from the previous audience.
        return state;
      }

      return {
        ...state,
        status: "ready",
        error: null,
        envelope,
        projectorVersion: envelope.projectorVersion,
      };
    }

    case "loadFailed": {
      if (action.seq !== state.requestedSeq) return state;
      return { ...state, status: "error", error: action.message, envelope: null };
    }

    case "acknowledgeDiscard":
      return state.discardedForProjectorChange
        ? { ...state, discardedForProjectorChange: false }
        : state;

    default:
      return state;
  }
}

/**
 * The only envelope a surface may render.
 *
 * A snapshot is shown when, and only when, it was read at the sequence the
 * scrubber currently names and the load completed. Anything else on screen
 * would be a picture of one position wearing the label of another.
 */
export function displayedEnvelope(state: ReplayState): SnapshotEnvelope | null {
  if (state.status !== "ready") return null;
  const envelope = state.envelope;
  if (envelope === null) return null;
  if (envelope.requestedSeq !== state.requestedSeq) return null;
  if (envelope.snapshot.audience !== state.audience) return null;
  return envelope;
}

/** Slider debounce. A scrub drags across hundreds of sequences; each one is a read. */
export const SCRUB_DEBOUNCE_MS = 180;
