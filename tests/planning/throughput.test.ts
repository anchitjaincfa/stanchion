/**
 * Little's Law in 5-minute buckets, always a range, never an ETA.
 */
import { describe, expect, it } from "vitest";
import { isMeasured } from "../../src/kernel/ports/provenance";
import * as throughputModule from "../../src/features/planning/throughput";
import { BUCKET_MINUTES, planThroughput } from "../../src/features/planning/throughput";
import { DEMO_PEOPLE_AHEAD, DEMO_THROUGHPUT_STAGES } from "../../src/features/planning/seed";

describe("the bottleneck", () => {
  it("is the bag check whenever a bag check is in the path", () => {
    const plan = planThroughput({ stages: DEMO_THROUGHPUT_STAGES, peopleAhead: DEMO_PEOPLE_AHEAD });
    expect(plan.bottleneck).not.toBeNull();
    expect(plan.bottleneck?.methodId).toBe("bag_check_magnetometer");
  });

  it("is the bag check even when another stage is arithmetically slower", () => {
    const plan = planThroughput({
      stages: [
        { methodId: "bag_check_magnetometer", lanes: 20 },
        { methodId: "manual_visual_check", lanes: 1 },
      ],
      peopleAhead: 400,
    });
    expect(plan.bottleneck?.methodId).toBe("bag_check_magnetometer");
    expect(plan.bottleneckReason).toContain("regardless");
  });

  it("falls back to the slowest stage when there is no bag check", () => {
    const plan = planThroughput({
      stages: [
        { methodId: "automated_speed_gate", lanes: 2 },
        { methodId: "manual_visual_check", lanes: 1 },
      ],
      peopleAhead: 400,
    });
    expect(plan.bottleneck?.methodId).toBe("manual_visual_check");
  });
});

describe("the wait is a range, computed in buckets", () => {
  it("evaluates in five-minute buckets", () => {
    expect(BUCKET_MINUTES).toBe(5);
    const plan = planThroughput({ stages: DEMO_THROUGHPUT_STAGES, peopleAhead: DEMO_PEOPLE_AHEAD });
    for (const bucket of plan.buckets) {
      expect(bucket.toMinute - bucket.fromMinute).toBe(BUCKET_MINUTES);
    }
  });

  it("always returns a strictly widened range, never a single number", () => {
    for (const peopleAhead of [1, 12, 60, 137, 684, 1250]) {
      const plan = planThroughput({ stages: DEMO_THROUGHPUT_STAGES, peopleAhead });
      if (!isMeasured(plan.waitRange)) throw new Error("expected a wait range");
      expect(plan.waitRange.value.highMin).toBeGreaterThan(plan.waitRange.value.lowMin);
      expect(plan.waitRange.value.lowMin % BUCKET_MINUTES).toBe(0);
      expect(plan.waitRange.value.highMin % BUCKET_MINUTES).toBe(0);
    }
  });

  it("carries the steady-state caveat and the no-ETA rule", () => {
    const plan = planThroughput({ stages: DEMO_THROUGHPUT_STAGES, peopleAhead: DEMO_PEOPLE_AHEAD });
    if (!isMeasured(plan.waitRange)) throw new Error("expected a wait range");
    expect(plan.waitRange.provenance).toBe("DERIVED");
    expect(plan.waitRange.caveat).toContain("doors-open pulse");
    expect(plan.waitRange.caveat).toContain("never shows an exact ETA");
    expect(plan.waitRange.formula).toContain("L = λ × W");
  });

  it("computes the seeded scenario as roughly two hours, bounded both ways", () => {
    const plan = planThroughput({ stages: DEMO_THROUGHPUT_STAGES, peopleAhead: DEMO_PEOPLE_AHEAD });
    if (!isMeasured(plan.waitRange)) throw new Error("expected a wait range");
    expect(plan.waitRange.value.lowMin).toBe(105);
    expect(plan.waitRange.value.highMin).toBe(125);
  });

  it("says not-applicable rather than zero when nobody is queued", () => {
    const plan = planThroughput({ stages: DEMO_THROUGHPUT_STAGES, peopleAhead: 0 });
    expect(isMeasured(plan.waitRange)).toBe(false);
    if (isMeasured(plan.waitRange)) throw new Error("unreachable");
    expect(plan.waitRange.reason).toBe("not_applicable");
    expect(plan.waitRange.note).toContain("not a wait of zero minutes");
  });

  it("says insufficient data rather than inventing a rate when no lane is staffed", () => {
    const plan = planThroughput({ stages: [], peopleAhead: 500 });
    expect(isMeasured(plan.serviceRate)).toBe(false);
    expect(isMeasured(plan.waitRange)).toBe(false);
  });
});

describe("the module refuses to expose a per-position ETA", () => {
  it("exports no exact-ETA function", () => {
    for (const forbidden of ["etaForPosition", "exactEta", "etaAt", "estimatedArrivalTime", "waitForPosition"]) {
      expect(forbidden in throughputModule).toBe(false);
    }
  });

  it("states the prohibition in a string the UI can render", () => {
    expect(throughputModule.EXACT_ETA_PROHIBITION).toContain("never shows an exact ETA");
  });
});
