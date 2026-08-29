/**
 * Zone counters and their corrections.
 *
 * A correction is a compensating entry, never a destructive edit. The original
 * count stays visible with its actor, and the correction carries the prior
 * value, the actor who recorded it, the actor correcting it, and the reason.
 * A headcount that can be silently rewritten is not evidence of anything.
 */

export type CounterDirection = "in" | "out";

export interface CounterEntry {
  /** Stable within this browser session; the server assigns the real sequence. */
  readonly localId: string;
  /** Recorded launch sequence, from the accepted command result. */
  readonly recordedSeq: number | null;
  readonly zoneId: string;
  readonly direction: CounterDirection;
  readonly count: number;
  readonly actorId: string;
}

export interface CounterCorrection {
  readonly localId: string;
  /** The recorded sequence of the entry being corrected. */
  readonly counterEventSeq: number;
  readonly zoneId: string;
  readonly direction: CounterDirection;
  /** Retained, always. */
  readonly priorCount: number;
  readonly priorActorId: string;
  readonly correctedCount: number;
  /** correctedCount - priorCount. The compensating amount. */
  readonly delta: number;
  readonly reason: string;
  readonly correctedByActorId: string;
  readonly compensating: true;
}

export type CorrectionProblem =
  | "unknown_entry"
  | "missing_seq"
  | "empty_reason"
  | "no_change"
  | "negative_count";

export type CorrectionResult =
  | { readonly ok: true; readonly correction: CounterCorrection }
  | { readonly ok: false; readonly problem: CorrectionProblem; readonly message: string };

export function buildCounterCorrection(args: {
  readonly entry: CounterEntry | null;
  readonly correctedCount: number;
  readonly reason: string;
  readonly correctedByActorId: string;
  readonly localId: string;
}): CorrectionResult {
  const entry = args.entry;
  if (entry === null) {
    return {
      ok: false,
      problem: "unknown_entry",
      message: "Select the counter entry being corrected. A correction must name what it corrects.",
    };
  }
  if (entry.recordedSeq === null) {
    return {
      ok: false,
      problem: "missing_seq",
      message:
        "That entry has no recorded sequence yet. Wait for the command to be accepted before correcting it.",
    };
  }
  if (!Number.isInteger(args.correctedCount) || args.correctedCount < 0) {
    return {
      ok: false,
      problem: "negative_count",
      message: "A corrected count must be a whole number of people, zero or more.",
    };
  }
  if (args.correctedCount === entry.count) {
    return {
      ok: false,
      problem: "no_change",
      message: "The corrected count matches the recorded count. Nothing to correct.",
    };
  }
  if (args.reason.trim() === "") {
    return {
      ok: false,
      problem: "empty_reason",
      message: "A correction requires a reason. The reason is the whole point of the record.",
    };
  }
  return {
    ok: true,
    correction: {
      localId: args.localId,
      counterEventSeq: entry.recordedSeq,
      zoneId: entry.zoneId,
      direction: entry.direction,
      priorCount: entry.count,
      priorActorId: entry.actorId,
      correctedCount: args.correctedCount,
      delta: args.correctedCount - entry.count,
      reason: args.reason.trim(),
      correctedByActorId: args.correctedByActorId,
      compensating: true,
    },
  };
}

export interface CounterTotals {
  readonly in: number;
  readonly out: number;
  readonly occupancy: number;
  readonly correctionCount: number;
  readonly formula: string;
}

/**
 * Net occupancy. Corrections are applied as deltas on top of the originals, so
 * the arithmetic and the audit trail agree: nothing is removed from the sum,
 * a compensating amount is added to it.
 */
export function netCounts(
  entries: readonly CounterEntry[],
  corrections: readonly CounterCorrection[],
  zoneId?: string,
): CounterTotals {
  const inScope = <T extends { readonly zoneId: string }>(row: T): boolean =>
    zoneId === undefined || row.zoneId === zoneId;

  let totalIn = 0;
  let totalOut = 0;
  for (const entry of entries) {
    if (!inScope(entry)) continue;
    if (entry.direction === "in") totalIn += entry.count;
    else totalOut += entry.count;
  }
  let applied = 0;
  for (const correction of corrections) {
    if (!inScope(correction)) continue;
    applied += 1;
    if (correction.direction === "in") totalIn += correction.delta;
    else totalOut += correction.delta;
  }
  return {
    in: totalIn,
    out: totalOut,
    occupancy: totalIn - totalOut,
    correctionCount: applied,
    formula:
      "occupancy = sum(in) + sum(in corrections delta) - sum(out) - sum(out corrections delta). " +
      "Originals are retained; corrections are compensating entries.",
  };
}
