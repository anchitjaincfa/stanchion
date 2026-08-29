/**
 * Presentation-only `Metric<T>` wrapping for `StaffingProjection` figures.
 *
 * `StaffingProjection` (contracts/projections.ts, FROZEN) carries `required`,
 * `assigned` and `standby` as plain numbers per bucket. A bucket the planner
 * published with zero assigned is a genuinely OBSERVED zero — nobody has
 * been put on that shift — not an absent measurement, so every bucket figure
 * here is OBSERVED rather than `unavailable(...)`.
 *
 * The gap count is DERIVED from the buckets and carries its formula. Raw
 * event sequences never reach the browser, so `throughSeq` is the only input
 * sequence a client-side read model can honestly cite.
 */
import type { StaffingProjection } from "../../../contracts/projections";
import { measured, type Metric } from "../../../kernel/ports/provenance";

export function staffingBucketMetric(value: number, throughSeq: number): Metric<number> {
  return measured(value, "OBSERVED", {
    source: "published staffing plan",
    inputSeqs: [throughSeq],
  });
}

export function staffingGapCountMetric(
  staffing: StaffingProjection,
  throughSeq: number,
): Metric<number> {
  const gaps = staffing.buckets.filter((bucket) => bucket.assigned < bucket.required).length;
  return measured(gaps, "DERIVED", {
    formula: "count of buckets where assigned < required",
    inputSeqs: [throughSeq],
  });
}
