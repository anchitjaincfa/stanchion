/**
 * Cursor arithmetic for GET /api/launches/{id}/console?since=N.
 *
 * Kept pure and separate from the route so the contract in
 * src/kernel/ports/projection-reader.ts can be tested without a database, a
 * request, or a running Next server.
 *
 * The contract, restated:
 *   - `since` is EXCLUSIVE
 *   - advance at most MAX_DELTA_SPAN sequences per response
 *   - 304 when caught up and unchanged
 *   - 400 when the cursor is ahead of the stream
 *   - { reset: true } plus a full snapshot when projectorVersion or
 *     fixtureGeneration changed; clients MUST discard local state
 */
import { DEFAULT_RETRY_AFTER_MS, MAX_DELTA_SPAN } from "../kernel/ports/projection-reader";

export interface CursorInput {
  /** Exclusive lower bound supplied by the client. */
  readonly since: number;
  /** last_seq of the launch stream. */
  readonly highWatermark: number;
  readonly serverProjectorVersion: number;
  readonly serverFixtureGeneration: number;
  /** null when the client did not declare one; a fresh client never resets. */
  readonly clientProjectorVersion: number | null;
  readonly clientFixtureGeneration: number | null;
}

export type CursorPlan =
  | { readonly kind: "invalid"; readonly reason: string }
  | { readonly kind: "reset"; readonly throughSeq: number; readonly reason: string }
  | { readonly kind: "ahead"; readonly highWatermark: number; readonly since: number }
  | { readonly kind: "caught_up"; readonly throughSeq: number }
  | {
      readonly kind: "delta";
      readonly fromExclusive: number;
      readonly throughSeq: number;
      /** true when the span was clamped, so the client should poll immediately. */
      readonly truncated: boolean;
    };

/** Absent `since` means "from the beginning", which is sequence 0 exclusive. */
export function parseSince(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return 0;
  return parseOptionalInt(raw);
}

export function parseOptionalInt(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (trimmed === "" || !/^\d+$/.test(trimmed)) return null;
  const n = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * Reset is decided BEFORE "ahead". After a fixture regeneration the stream is
 * shorter than it was, so a stale cursor is legitimately ahead; answering 400
 * would strand that client on a permanent error instead of handing it a fresh
 * snapshot.
 */
export function planCursor(input: CursorInput): CursorPlan {
  const since = input.since;
  const highWatermark = input.highWatermark;

  if (!Number.isSafeInteger(since) || since < 0) {
    return { kind: "invalid", reason: "since must be a non-negative integer" };
  }
  if (!Number.isSafeInteger(highWatermark) || highWatermark < 0) {
    return { kind: "invalid", reason: "stream high watermark is not a valid sequence" };
  }

  if (
    input.clientProjectorVersion !== null &&
    input.clientProjectorVersion !== input.serverProjectorVersion
  ) {
    return {
      kind: "reset",
      throughSeq: highWatermark,
      reason:
        "projectorVersion changed from " +
        String(input.clientProjectorVersion) +
        " to " +
        String(input.serverProjectorVersion),
    };
  }
  if (
    input.clientFixtureGeneration !== null &&
    input.clientFixtureGeneration !== input.serverFixtureGeneration
  ) {
    return {
      kind: "reset",
      throughSeq: highWatermark,
      reason:
        "fixtureGeneration changed from " +
        String(input.clientFixtureGeneration) +
        " to " +
        String(input.serverFixtureGeneration),
    };
  }

  if (since > highWatermark) {
    return { kind: "ahead", highWatermark, since };
  }
  if (since === highWatermark) {
    return { kind: "caught_up", throughSeq: highWatermark };
  }

  const capped = since + MAX_DELTA_SPAN;
  const throughSeq = capped < highWatermark ? capped : highWatermark;
  return {
    kind: "delta",
    fromExclusive: since,
    throughSeq,
    truncated: throughSeq < highWatermark,
  };
}

/** A truncated response means more is already waiting; do not idle 1.5s first. */
export function retryAfterMsFor(plan: CursorPlan): number {
  if (plan.kind === "delta" && plan.truncated) return 0;
  return DEFAULT_RETRY_AFTER_MS;
}
