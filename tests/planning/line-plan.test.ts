/**
 * The zone graph as a whole: publication gate, totals and overflow.
 */
import { describe, expect, it } from "vitest";
import type { ZoneSpec } from "../../src/contracts/commands";
import { isMeasured, measured, unavailable } from "../../src/kernel/ports/provenance";
import { buildLinePlan, validateZoneGraph } from "../../src/features/planning/line-plan";
import { DEMO_BRIEF, DEMO_ZONES } from "../../src/features/planning/seed";

const PEAK = DEMO_BRIEF.expectedPeakArrivals;

describe("publication gate", () => {
  it("accepts the seeded graph", () => {
    const validation = validateZoneGraph(DEMO_ZONES);
    expect(validation.blockers).toEqual([]);
    expect(validation.publishable).toBe(true);
  });

  it("blocks publication when a segment has no usable area", () => {
    const broken: ZoneSpec[] = DEMO_ZONES.map((z) =>
      z.id === "z-switchback" ? { ...z, areaSqFt: Number.NaN } : z,
    );
    const validation = validateZoneGraph(broken);
    expect(validation.publishable).toBe(false);
    expect(validation.blockers.some((b) => b.field === "areaSqFt")).toBe(true);
  });

  it("blocks publication when a segment has no capacity parameter", () => {
    const broken: ZoneSpec[] = DEMO_ZONES.map((z) =>
      z.id === "z-entry" ? { ...z, capacityParam: Number.NaN } : z,
    );
    expect(validateZoneGraph(broken).publishable).toBe(false);
  });

  it("blocks publication when a downstream link does not resolve", () => {
    const broken: ZoneSpec[] = DEMO_ZONES.map((z) =>
      z.id === "z-switchback" ? { ...z, downstream: ["z-nowhere"] } : z,
    );
    const validation = validateZoneGraph(broken);
    expect(validation.publishable).toBe(false);
    expect(validation.blockers.some((b) => b.field === "downstream")).toBe(true);
  });

  it("blocks publication when the graph has no entry or no exit", () => {
    const noExit = DEMO_ZONES.filter((z) => z.type !== "exit").map((z) => ({
      ...z,
      downstream: z.downstream.filter((d) => d !== "z-exit"),
    }));
    expect(validateZoneGraph(noExit).publishable).toBe(false);
  });

  it("warns rather than blocks when a switchback has no attendant", () => {
    const relaxed: ZoneSpec[] = DEMO_ZONES.map((z) =>
      z.id === "z-switchback" ? { ...z, requiresAttendant: false } : z,
    );
    const validation = validateZoneGraph(relaxed);
    expect(validation.publishable).toBe(true);
    expect(validation.warnings.some((w) => w.field === "requiresAttendant")).toBe(true);
  });
});

describe("totals", () => {
  it("sums each segment at its own selected method", () => {
    const plan = buildLinePlan(DEMO_ZONES, PEAK);
    if (!isMeasured(plan.totalCapacity)) throw new Error("expected a total");
    let expected = 0;
    for (const segment of plan.segments) {
      if (!isMeasured(segment.capacity)) throw new Error("expected every segment measured");
      expected += segment.capacity.value;
    }
    expect(plan.totalCapacity.value).toBe(expected);
    expect(plan.totalCapacity.provenance).toBe("DERIVED");
    expect(plan.totalCapacity.formula).toContain("=");
  });

  it("refuses to total when any segment capacity is unavailable", () => {
    const broken: ZoneSpec[] = DEMO_ZONES.map((z) =>
      z.id === "z-media-pen" ? { ...z, areaSqFt: Number.NaN } : z,
    );
    const plan = buildLinePlan(broken, PEAK);
    expect(isMeasured(plan.totalCapacity)).toBe(false);
    if (isMeasured(plan.totalCapacity)) throw new Error("unreachable");
    expect(plan.totalCapacity.note).toContain("partial sum");
  });

  it("counts linear footage over queue-path segments only", () => {
    const plan = buildLinePlan(DEMO_ZONES, PEAK);
    if (!isMeasured(plan.linearFeet)) throw new Error("expected linear footage");
    expect(plan.linearFeet.value).toBe(240 + 420 + 60 + 40);
  });

  it("marks linear footage unavailable when a queue-path segment has no length", () => {
    const broken: ZoneSpec[] = DEMO_ZONES.map((z) =>
      z.id === "z-accessible" ? { ...z, lengthFt: undefined } : z,
    );
    expect(isMeasured(buildLinePlan(broken, PEAK).linearFeet)).toBe(false);
  });
});

describe("overflow", () => {
  it("flags a shortfall when the modelled arrivals exceed the queue path", () => {
    const plan = buildLinePlan(DEMO_ZONES, PEAK);
    expect(plan.overflow.kind).toBe("shortfall");
    expect(plan.overflow.constrainingZoneId).not.toBeNull();
    if (!isMeasured(plan.overflow.headroom)) throw new Error("expected headroom");
    expect(plan.overflow.headroom.value).toBeLessThan(0);
  });

  it("reports within-plan when the estimate fits", () => {
    const plan = buildLinePlan(DEMO_ZONES, measured(500, "ESTIMATE", { source: "test" }));
    expect(plan.overflow.kind).toBe("within_plan");
  });

  it("says unassessed rather than adequate when the arrival estimate is missing", () => {
    const plan = buildLinePlan(DEMO_ZONES, unavailable("not_measured", "no estimate recorded"));
    expect(plan.overflow.kind).toBe("unassessed");
    expect(plan.overflow.detail).toContain("not a statement that the plan is adequate");
    expect(isMeasured(plan.overflow.headroom)).toBe(false);
  });
});
