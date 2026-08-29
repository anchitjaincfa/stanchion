/**
 * Throughput and wait, from Little's Law.
 *
 *   L = lambda * W
 *
 * Little's Law is a STEADY-STATE result. A doors-open pulse is the opposite of
 * steady state, so the law is evaluated here in 5-minute buckets rather than
 * applied once to the whole event, and the answer is always a RANGE.
 *
 * An exact ETA by queue position is explicitly forbidden. There is no function
 * in this module that returns one, and `tests/planning/throughput.test.ts`
 * asserts that the module does not export one.
 */
import type { Metric } from "../../kernel/ports/provenance";
import { measured, unavailable } from "../../kernel/ports/provenance";
import type { ThroughputMethodDoc } from "./reference";
import { THROUGHPUT, throughputMethod } from "./reference";
import { UNIT, fmtDecimal, fmtInt } from "./units";

export const BUCKET_MINUTES = 5;

/** Twelve hours. Past this the model is not saying anything useful. */
const MAX_BUCKETS = (12 * 60) / BUCKET_MINUTES;

export const EXACT_ETA_PROHIBITION =
  "Stanchion never shows an exact ETA for a queue position. A wait is a range, computed in " +
  BUCKET_MINUTES + "-minute buckets, and it is a forecast — not a commitment.";

export const STEADY_STATE_CAVEAT = THROUGHPUT.model.caveat;

export interface LaneStage {
  /** An id from contracts/reference/throughput.json. */
  readonly methodId: string;
  readonly lanes: number;
}

export interface ThroughputInput {
  readonly stages: readonly LaneStage[];
  /** L: people ahead in the queue at the moment being modelled. */
  readonly peopleAhead: number;
}

export interface StageRate {
  readonly methodId: string;
  readonly label: string;
  readonly lanes: number;
  readonly perLaneLow: number;
  readonly perLaneHigh: number;
  readonly stageLow: number;
  readonly stageHigh: number;
  readonly provenance: ThroughputMethodDoc["provenance"];
  readonly source: string | null;
  readonly isBottleneckFloor: boolean;
}

export interface BucketRow {
  readonly index: number;
  readonly fromMinute: number;
  readonly toMinute: number;
  readonly servedSlow: number;
  readonly servedFast: number;
  readonly remainingSlow: number;
  readonly remainingFast: number;
}

export interface ThroughputPlan {
  readonly law: string;
  readonly steadyStateCaveat: string;
  readonly stages: readonly StageRate[];
  readonly bottleneck: StageRate | null;
  readonly bottleneckReason: string;
  readonly serviceRate: Metric<{ readonly low: number; readonly high: number }>;
  readonly waitRange: Metric<{ readonly lowMin: number; readonly highMin: number }>;
  readonly buckets: readonly BucketRow[];
  readonly closeCushion: Metric<number>;
}

function stageRate(stage: LaneStage): StageRate | null {
  const doc = throughputMethod(stage.methodId);
  if (doc === null) return null;
  const lanes = Number.isFinite(stage.lanes) && stage.lanes > 0 ? Math.floor(stage.lanes) : 0;
  return {
    methodId: doc.id,
    label: doc.label,
    lanes,
    perLaneLow: doc.peoplePerMinuteLow,
    perLaneHigh: doc.peoplePerMinuteHigh,
    stageLow: doc.peoplePerMinuteLow * lanes,
    stageHigh: doc.peoplePerMinuteHigh * lanes,
    provenance: doc.provenance,
    source: doc.source ?? null,
    isBottleneckFloor: doc.isBottleneckFloor === true,
  };
}

/**
 * Stages are in series, so the system rate is the slowest stage.
 *
 * One override: when a bag check is anywhere in the path it binds, because the
 * reference document says so and because a 2.75-3.3 people/min screening lane
 * is not something a faster stage downstream can compensate for.
 */
function pickBottleneck(stages: readonly StageRate[]): { stage: StageRate | null; reason: string } {
  const usable = stages.filter((s) => s.lanes > 0);
  if (usable.length === 0) return { stage: null, reason: "No staffed lanes are modelled." };

  let slowest = usable[0];
  for (const s of usable) if (s.stageLow < slowest.stageLow) slowest = s;

  const bagCheck = usable.find((s) => s.isBottleneckFloor);
  if (bagCheck !== undefined) {
    if (bagCheck.methodId === slowest.methodId) {
      return {
        stage: bagCheck,
        reason:
          "A bag check is in the path, and it is also the slowest stage by arithmetic. " +
          "It binds the whole line at " + fmtDecimal(bagCheck.perLaneLow, 2) + "-" +
          fmtDecimal(bagCheck.perLaneHigh, 2) + " " + UNIT.perMinute + " per lane.",
      };
    }
    return {
      stage: bagCheck,
      reason:
        "A bag check is in the path. It binds regardless of what the arithmetic minimum would pick " +
        "(here “" + slowest.label + "” at " + fmtDecimal(slowest.stageLow, 2) + " " + UNIT.perMinute + "), " +
        "because screening throughput cannot be recovered by a faster stage downstream.",
    };
  }
  return {
    stage: slowest,
    reason:
      "Stages are in series, so the slowest stage sets the rate: “" + slowest.label + "” at " +
      fmtDecimal(slowest.stageLow, 2) + "-" + fmtDecimal(slowest.stageHigh, 2) + " " + UNIT.perMinute + ".",
  };
}

/** Buckets needed to clear `people` at `ratePerMinute`. Returns null past the horizon. */
function bucketsToClear(people: number, ratePerMinute: number): number | null {
  if (ratePerMinute <= 0) return null;
  let remaining = people;
  let buckets = 0;
  while (remaining > 0) {
    if (buckets >= MAX_BUCKETS) return null;
    remaining -= ratePerMinute * BUCKET_MINUTES;
    buckets += 1;
  }
  return buckets;
}

export function planThroughput(input: ThroughputInput): ThroughputPlan {
  const stages: StageRate[] = [];
  for (const s of input.stages) {
    const rate = stageRate(s);
    if (rate !== null) stages.push(rate);
  }
  const picked = pickBottleneck(stages);
  const bottleneck = picked.stage;
  const cushion = THROUGHPUT.closeCushionMinutes;
  const closeCushion = measured(cushion.value, cushion.provenance, {
    source: "contracts/reference/throughput.json",
    caveat: "Configurable. The cushion is a planning buffer before close, not a promise of service.",
  });

  if (bottleneck === null) {
    return {
      law: THROUGHPUT.model.law,
      steadyStateCaveat: STEADY_STATE_CAVEAT,
      stages,
      bottleneck: null,
      bottleneckReason: picked.reason,
      serviceRate: unavailable("insufficient_data", picked.reason),
      waitRange: unavailable("insufficient_data", "No service rate, so no wait range."),
      buckets: [],
      closeCushion,
    };
  }

  const serviceRate = measured(
    { low: bottleneck.stageLow, high: bottleneck.stageHigh },
    "DERIVED",
    {
      formula:
        "bottleneck_per_lane × lanes = " + fmtDecimal(bottleneck.perLaneLow, 2) + "-" +
        fmtDecimal(bottleneck.perLaneHigh, 2) + " × " + fmtInt(bottleneck.lanes) + " = " +
        fmtDecimal(bottleneck.stageLow, 2) + "-" + fmtDecimal(bottleneck.stageHigh, 2) + " " + UNIT.perMinute,
      source: bottleneck.source ?? undefined,
      caveat:
        "Per-lane rates are planning ranges from " + bottleneck.provenance + " sources, not measured " +
        "throughput for this door. " + STEADY_STATE_CAVEAT,
    },
  );

  if (!Number.isFinite(input.peopleAhead) || input.peopleAhead <= 0) {
    return {
      law: THROUGHPUT.model.law,
      steadyStateCaveat: STEADY_STATE_CAVEAT,
      stages,
      bottleneck,
      bottleneckReason: picked.reason,
      serviceRate,
      waitRange: unavailable(
        "not_applicable",
        "No queue length was supplied, so there is nothing to clear. This is not a wait of zero minutes.",
      ),
      buckets: [],
      closeCushion,
    };
  }

  const slowBuckets = bucketsToClear(input.peopleAhead, bottleneck.stageLow);
  const fastBuckets = bucketsToClear(input.peopleAhead, bottleneck.stageHigh);

  const buckets: BucketRow[] = [];
  const horizon = slowBuckets === null ? MAX_BUCKETS : slowBuckets;
  const displayed = Math.min(horizon, 24);
  let remainingSlow = input.peopleAhead;
  let remainingFast = input.peopleAhead;
  for (let i = 0; i < displayed; i += 1) {
    const servedSlow = Math.min(remainingSlow, bottleneck.stageLow * BUCKET_MINUTES);
    const servedFast = Math.min(remainingFast, bottleneck.stageHigh * BUCKET_MINUTES);
    remainingSlow -= servedSlow;
    remainingFast -= servedFast;
    buckets.push({
      index: i + 1,
      fromMinute: i * BUCKET_MINUTES,
      toMinute: (i + 1) * BUCKET_MINUTES,
      servedSlow,
      servedFast,
      remainingSlow,
      remainingFast,
    });
  }

  if (slowBuckets === null || fastBuckets === null) {
    return {
      law: THROUGHPUT.model.law,
      steadyStateCaveat: STEADY_STATE_CAVEAT,
      stages,
      bottleneck,
      bottleneckReason: picked.reason,
      serviceRate,
      waitRange: unavailable(
        "insufficient_data",
        "At the modelled rate the queue does not clear inside a 12-hour planning horizon. " +
          "The plan needs more lanes or fewer arrivals, not a longer forecast.",
      ),
      buckets,
      closeCushion,
    };
  }

  let lowMin = fastBuckets * BUCKET_MINUTES;
  let highMin = slowBuckets * BUCKET_MINUTES;
  let widened = false;
  if (highMin <= lowMin) {
    highMin = lowMin + BUCKET_MINUTES;
    widened = true;
  }
  const bucketNote =
    "Resolution is one " + BUCKET_MINUTES + "-minute bucket" +
    (widened ? "; the fast and slow runs landed in the same bucket, so the range was widened to it." : ".");

  const waitRange = measured({ lowMin, highMin }, "DERIVED", {
    formula:
      "L = λ × W, evaluated in " + BUCKET_MINUTES + "-minute buckets. L = " + fmtInt(input.peopleAhead) +
      " " + UNIT.people + "; λ = " + fmtDecimal(bottleneck.stageHigh, 2) + " " + UNIT.perMinute +
      " (fast) and " + fmtDecimal(bottleneck.stageLow, 2) + " " + UNIT.perMinute + " (slow); " +
      "W = " + fmtInt(fastBuckets) + " and " + fmtInt(slowBuckets) + " buckets = " +
      fmtInt(lowMin) + "-" + fmtInt(highMin) + " " + UNIT.minutes,
    source: bottleneck.source ?? undefined,
    caveat: STEADY_STATE_CAVEAT + " " + bucketNote + " " + EXACT_ETA_PROHIBITION,
  });

  return {
    law: THROUGHPUT.model.law,
    steadyStateCaveat: STEADY_STATE_CAVEAT,
    stages,
    bottleneck,
    bottleneckReason: picked.reason,
    serviceRate,
    waitRange,
    buckets,
    closeCushion,
  };
}

/** Rate sourcing policy, surfaced in the UI so the operator knows why the number is conservative. */
export const OBSERVED_RATE_POLICY = THROUGHPUT.observedRatePolicy;

export const THROUGHPUT_METHOD_OPTIONS: readonly ThroughputMethodDoc[] = THROUGHPUT.methods;
