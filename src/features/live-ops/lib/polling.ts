/**
 * The console polling cursor.
 *
 * There is no SSE and no WebSocket here by design: long-lived streams pin
 * serverless executions and Postgres is not a broadcast bus. The contract is
 * `GET /api/launches/{id}/console?since=N` with `since` EXCLUSIVE, described in
 * `src/kernel/ports/projection-reader.ts`.
 *
 * Everything in this module is pure. The network lives in the hook; the rules
 * about when to discard local state live here so they can be tested without a
 * server, because "silently kept stale state across a projector change" is the
 * kind of bug that only shows up in front of a client.
 */
import {
  DEFAULT_RETRY_AFTER_MS,
  MAX_DELTA_SPAN,
} from "../../../kernel/ports/projection-reader";

export const MIN_RETRY_AFTER_MS = 250;
export const MAX_RETRY_AFTER_MS = 30000;

/** Local mirror of the wire shape, widened so a malformed field cannot crash a render. */
export interface ConsoleDeltaEnvelope {
  readonly projectorVersion: number;
  readonly fixtureGeneration: number;
  readonly fromExclusive: number;
  readonly throughSeq: number;
  readonly highWatermark: number;
  readonly changes: readonly unknown[];
  readonly caughtUp: boolean;
  readonly nextSince: number;
  readonly retryAfterMs: number;
  readonly reset?: boolean;
  readonly snapshot?: unknown;
}

export type PollResponse =
  /** 200 with a delta envelope. */
  | { readonly kind: "delta"; readonly delta: ConsoleDeltaEnvelope }
  /** 304: caught up and unchanged. */
  | { readonly kind: "not_modified"; readonly retryAfterMs?: number }
  /** 400: our cursor is ahead of the stream. The only correct answer is a full resync. */
  | { readonly kind: "cursor_ahead"; readonly message?: string }
  /** Transport or shape failure. The cursor is NOT advanced. */
  | { readonly kind: "error"; readonly message: string; readonly retryAfterMs?: number };

export type PollOutcome =
  | "initial"
  | "advanced"
  | "unchanged"
  | "reset"
  | "resync"
  | "error";

export interface PollState<S> {
  /** Exclusive cursor sent as `?since=`. */
  readonly since: number;
  readonly projectorVersion: number | null;
  readonly fixtureGeneration: number | null;
  readonly snapshot: S | null;
  /**
   * The last raw snapshot/change payload the server sent, kept even when
   * `readSnapshot` rejected its shape. A shape rejection on its own just means
   * "wait for a real one" — but a caller with its own tripwire (the station
   * audience-leak check is the reason this field exists) needs the actual
   * payload to inspect, not silence. Discarded back to `null` on a resync,
   * since that state has nothing left to say about what the server sent.
   */
  readonly rawSnapshot: unknown;
  readonly throughSeq: number;
  readonly highWatermark: number;
  readonly caughtUp: boolean;
  readonly retryAfterMs: number;
  readonly outcome: PollOutcome;
  /** How many times local state has been thrown away. Surfaced in the UI. */
  readonly discardCount: number;
  readonly discardReason: string | null;
  readonly error: string | null;
  /** Contract deviations observed in the last response. Shown, never hidden. */
  readonly warnings: readonly string[];
  readonly polls: number;
}

export function initialPollState<S>(): PollState<S> {
  return {
    since: 0,
    projectorVersion: null,
    fixtureGeneration: null,
    snapshot: null,
    rawSnapshot: null,
    throughSeq: 0,
    highWatermark: 0,
    caughtUp: false,
    retryAfterMs: DEFAULT_RETRY_AFTER_MS,
    outcome: "initial",
    discardCount: 0,
    discardReason: null,
    error: null,
    warnings: [],
    polls: 0,
  };
}

export function clampRetry(ms: unknown): number {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return DEFAULT_RETRY_AFTER_MS;
  if (ms < MIN_RETRY_AFTER_MS) return MIN_RETRY_AFTER_MS;
  if (ms > MAX_RETRY_AFTER_MS) return MAX_RETRY_AFTER_MS;
  return Math.floor(ms);
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Accept the delta envelope, an envelope nested under `delta`, or a bare
 * projection snapshot.
 *
 * The third case exists because the read endpoint is built by another
 * workstream in parallel. Refusing to render anything that is not the exact
 * envelope would turn a shape mismatch into a blank control room, which is a
 * worse failure than tolerating a plainer response and saying so.
 */
export function normalizeConsoleResponse(
  body: unknown,
  since: number,
): { readonly delta: ConsoleDeltaEnvelope; readonly warnings: readonly string[] } | null {
  if (!isRecord(body)) return null;

  const nested = isRecord(body.delta) ? body.delta : null;
  const raw = nested !== null ? nested : body;
  const warnings: string[] = [];

  const looksLikeEnvelope =
    typeof raw.nextSince === "number" ||
    typeof raw.fromExclusive === "number" ||
    typeof raw.highWatermark === "number" ||
    Array.isArray(raw.changes);

  if (!looksLikeEnvelope) {
    // A bare snapshot. Treat it as a caught-up delta so the cursor still moves.
    if (typeof raw.throughSeq !== "number") return null;
    warnings.push(
      "Read endpoint returned a bare projection rather than a ConsoleDelta envelope; treating it as a caught-up snapshot.",
    );
    const through = num(raw.throughSeq, since);
    return {
      warnings,
      delta: {
        projectorVersion: num(raw.projectorVersion, 1),
        fixtureGeneration: num(raw.fixtureGeneration, 0),
        fromExclusive: since,
        throughSeq: through,
        highWatermark: through,
        changes: [],
        caughtUp: true,
        nextSince: through,
        retryAfterMs: DEFAULT_RETRY_AFTER_MS,
        reset: since === 0 ? true : undefined,
        snapshot: raw,
      },
    };
  }

  const throughSeq = num(raw.throughSeq, since);
  const highWatermark = num(raw.highWatermark, throughSeq);
  const nextSince = num(raw.nextSince, throughSeq);
  const changes = Array.isArray(raw.changes) ? (raw.changes as readonly unknown[]) : [];

  if (changes.length > MAX_DELTA_SPAN) {
    warnings.push(
      "Response carried " +
        String(changes.length) +
        " changes; the contract caps a delta at " +
        String(MAX_DELTA_SPAN) +
        " sequences.",
    );
  }
  if (throughSeq - num(raw.fromExclusive, since) > MAX_DELTA_SPAN) {
    warnings.push(
      "Response advanced more than " + String(MAX_DELTA_SPAN) + " sequences in one delta.",
    );
  }

  return {
    warnings,
    delta: {
      projectorVersion: num(raw.projectorVersion, 1),
      fixtureGeneration: num(raw.fixtureGeneration, 0),
      fromExclusive: num(raw.fromExclusive, since),
      throughSeq,
      highWatermark,
      changes,
      caughtUp: raw.caughtUp === true,
      nextSince,
      retryAfterMs: clampRetry(raw.retryAfterMs),
      reset: raw.reset === true ? true : undefined,
      snapshot: raw.snapshot,
    },
  };
}

/**
 * Throw away everything local and start the cursor again from zero.
 *
 * Used for a 400 (our cursor is ahead of the stream) and for a reset we cannot
 * satisfy from the payload. Keeping a partial view after either of those would
 * mean rendering a control room from state the server has disowned.
 */
export function resyncPollState<S>(state: PollState<S>, reason: string): PollState<S> {
  return {
    ...initialPollState<S>(),
    retryAfterMs: state.retryAfterMs,
    outcome: "resync",
    discardCount: state.discardCount + 1,
    discardReason: reason,
    polls: state.polls + 1,
  };
}

export function applyPollResponse<S>(
  state: PollState<S>,
  response: PollResponse,
  readSnapshot: (candidate: unknown) => S | null,
): PollState<S> {
  const polls = state.polls + 1;

  if (response.kind === "not_modified") {
    return {
      ...state,
      polls,
      caughtUp: true,
      outcome: "unchanged",
      error: null,
      warnings: [],
      retryAfterMs: clampRetry(response.retryAfterMs ?? state.retryAfterMs),
    };
  }

  if (response.kind === "cursor_ahead") {
    return resyncPollState(
      state,
      response.message !== undefined && response.message !== ""
        ? "Cursor was ahead of the stream (400): " + response.message
        : "Cursor was ahead of the stream (400). Local state discarded.",
    );
  }

  if (response.kind === "error") {
    return {
      ...state,
      polls,
      outcome: "error",
      error: response.message,
      warnings: [],
      caughtUp: false,
      retryAfterMs: clampRetry(response.retryAfterMs ?? state.retryAfterMs * 2),
    };
  }

  const delta = response.delta;

  const versionChanged =
    state.projectorVersion !== null &&
    (delta.projectorVersion !== state.projectorVersion ||
      delta.fixtureGeneration !== state.fixtureGeneration);

  const mustDiscard = delta.reset === true || versionChanged;

  const fromSnapshot = readSnapshot(delta.snapshot);
  const fromLastChange =
    fromSnapshot === null && delta.changes.length > 0
      ? readSnapshot(delta.changes[delta.changes.length - 1])
      : null;
  const incoming = fromSnapshot !== null ? fromSnapshot : fromLastChange;

  // The raw payload behind `incoming`, kept even when it failed to parse — see
  // `PollState.rawSnapshot`. Falls back to the last change entry so a caller's
  // tripwire still has something to inspect when there was no `snapshot` field.
  const rawCandidate: unknown =
    delta.snapshot !== undefined
      ? delta.snapshot
      : delta.changes.length > 0
        ? delta.changes[delta.changes.length - 1]
        : undefined;

  const warnings: readonly string[] = collectWarnings(state, delta, mustDiscard, incoming);

  if (mustDiscard && incoming === null) {
    return {
      ...resyncPollState(
        state,
        versionChanged
          ? "Projector or fixture generation changed and no snapshot accompanied the reset."
          : "Server asked for a reset but sent no snapshot.",
      ),
      // A resync clears everything else, but the payload that failed to parse
      // is exactly what a tripwire (e.g. the station audience-leak check)
      // needs to see — resyncing forever while never showing it is the bug.
      rawSnapshot: rawCandidate !== undefined ? rawCandidate : null,
      warnings,
    };
  }

  const nextSince = Math.min(
    Math.max(0, delta.nextSince),
    Math.max(delta.highWatermark, delta.throughSeq),
  );

  if (mustDiscard) {
    return {
      since: nextSince,
      projectorVersion: delta.projectorVersion,
      fixtureGeneration: delta.fixtureGeneration,
      snapshot: incoming,
      rawSnapshot: rawCandidate !== undefined ? rawCandidate : null,
      throughSeq: delta.throughSeq,
      highWatermark: delta.highWatermark,
      caughtUp: delta.caughtUp,
      retryAfterMs: clampRetry(delta.retryAfterMs),
      outcome: "reset",
      discardCount: state.discardCount + 1,
      discardReason: versionChanged
        ? "Projector version or fixture generation changed; local state discarded and the snapshot taken."
        : "Server sent reset: true; local state discarded and the snapshot taken.",
      error: null,
      warnings,
      polls,
    };
  }

  const snapshot = incoming !== null ? incoming : state.snapshot;
  const moved = delta.throughSeq !== state.throughSeq || delta.changes.length > 0;

  return {
    since: nextSince,
    projectorVersion: delta.projectorVersion,
    fixtureGeneration: delta.fixtureGeneration,
    snapshot,
    rawSnapshot: rawCandidate !== undefined ? rawCandidate : state.rawSnapshot,
    throughSeq: delta.throughSeq,
    highWatermark: delta.highWatermark,
    caughtUp: delta.caughtUp,
    retryAfterMs: clampRetry(delta.retryAfterMs),
    outcome: moved ? "advanced" : "unchanged",
    discardCount: state.discardCount,
    discardReason: state.discardReason,
    error: null,
    warnings,
    polls,
  };
}

function collectWarnings<S>(
  state: PollState<S>,
  delta: ConsoleDeltaEnvelope,
  mustDiscard: boolean,
  incoming: S | null,
): readonly string[] {
  const out: string[] = [];
  if (!mustDiscard && delta.fromExclusive !== state.since && state.polls > 0) {
    out.push(
      "Server answered from sequence " +
        String(delta.fromExclusive) +
        " but the cursor asked for " +
        String(state.since) +
        ".",
    );
  }
  if (delta.throughSeq < state.throughSeq) {
    out.push(
      "Server sequence moved backwards (" +
        String(state.throughSeq) +
        " to " +
        String(delta.throughSeq) +
        ").",
    );
  }
  if (!mustDiscard && incoming === null && state.snapshot === null) {
    out.push("No projection in the response yet; nothing to render.");
  }
  return out;
}
