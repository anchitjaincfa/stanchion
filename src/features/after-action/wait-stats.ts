/**
 * Wait distribution.
 *
 * The report never prints "average wait". An average hides the tail, and the
 * tail is the part a brand gets complained about and an insurer asks about.
 * Minimum, median, p90 and maximum are reported together with the SAMPLE COUNT,
 * because twelve samples and twelve hundred samples support very different
 * claims and the reader is entitled to know which one they are looking at.
 *
 * p90 uses the NEAREST-RANK definition: the value at position ceil(0.9 * n) in
 * the ascending sample list. Interpolated percentiles invent a value that was
 * never observed, which is the wrong trade for an evidentiary document.
 */
import type { Metric } from "../../kernel/ports/provenance";
import { measured, unavailable } from "../../kernel/ports/provenance";

export interface WaitDistribution {
  readonly min: number;
  readonly median: number;
  readonly p90: number;
  readonly max: number;
  readonly samples: number;
}

/** Below this, the distribution is reported as insufficient rather than shaped. */
export const MIN_WAIT_SAMPLES = 5;

export const WAIT_FORMULA =
  "min, median, p90 (nearest rank, ceil(0.9n)) and max over recorded wait samples, in minutes";

export function computeWaitDistribution(samplesMin: readonly number[]): WaitDistribution | null {
  if (samplesMin.length === 0) return null;
  const sorted = samplesMin.slice().sort((a, b) => a - b);
  const n = sorted.length;
  return {
    min: sorted[0],
    median: medianOfSorted(sorted),
    p90: nearestRank(sorted, 0.9),
    max: sorted[n - 1],
    samples: n,
  };
}

export function medianOfSorted(sorted: readonly number[]): number {
  const n = sorted.length;
  if (n === 0) throw new Error("medianOfSorted: empty");
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Nearest-rank percentile. Always returns a value that was actually observed. */
export function nearestRank(sorted: readonly number[], p: number): number {
  const n = sorted.length;
  if (n === 0) throw new Error("nearestRank: empty");
  const rank = Math.max(1, Math.min(n, Math.ceil(p * n)));
  return sorted[rank - 1];
}

/**
 * Build the reportable metric. Fewer than MIN_WAIT_SAMPLES samples yields
 * `insufficient_data`, not a shape computed from three numbers.
 */
export function waitDistributionMetric(
  samplesMin: readonly number[],
  inputSeqs: readonly number[],
): Metric<WaitDistribution> {
  if (samplesMin.length === 0) {
    return unavailable("not_measured", "No wait samples were recorded for this launch.");
  }
  if (samplesMin.length < MIN_WAIT_SAMPLES) {
    return unavailable(
      "insufficient_data",
      "Only " +
        String(samplesMin.length) +
        " wait sample(s) recorded; a distribution is not reported below " +
        String(MIN_WAIT_SAMPLES) +
        ".",
    );
  }
  const dist = computeWaitDistribution(samplesMin);
  if (dist === null) return unavailable("insufficient_data");
  return measured(dist, "DERIVED", {
    formula: WAIT_FORMULA,
    inputSeqs,
    caveat:
      "Samples are point observations taken by staff at the tail of the line, not a census of every party's wait.",
  });
}
