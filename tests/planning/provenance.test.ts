/**
 * Every number a planning surface renders travels as a `Metric` with a tag from
 * the vocabulary. This test walks every metric the five surfaces display and
 * fails the build if one of them is bare, mistagged, or silently zero.
 */
import { describe, expect, it } from "vitest";
import type { Metric, ProvenanceTag } from "../../src/kernel/ports/provenance";
import { PROVENANCE_MEANING, isMeasured } from "../../src/kernel/ports/provenance";
import { buildLinePlan } from "../../src/features/planning/line-plan";
import { planThroughput } from "../../src/features/planning/throughput";
import { exposureIndex } from "../../src/features/planning/risk";
import { gracePeriodMetric, perPersonLimitMetric } from "../../src/features/planning/policy";
import {
  COMPLIANCE_ITEMS,
  GUARD_LICENSING_ITEMS,
  PERMIT_CITIES,
  permitItemsForCity,
} from "../../src/features/planning/permits";
import { getPlanningSnapshot } from "../../src/features/planning/seed";

const VALID_TAGS = Object.keys(PROVENANCE_MEANING) as ProvenanceTag[];

/** Tags whose whole purpose is to say "do not treat this as settled". */
const NEEDS_CAVEAT: readonly ProvenanceTag[] = ["INDUSTRY-PRACTICE", "PROPOSED", "UNVERIFIED", "ESTIMATE"];

interface Labelled {
  readonly where: string;
  readonly metric: Metric<unknown>;
}

function collect(): readonly Labelled[] {
  const snapshot = getPlanningSnapshot("cinder-rook-la");
  const out: Labelled[] = [];

  out.push({ where: "brief.expectedUnits", metric: snapshot.brief.expectedUnits });
  out.push({ where: "brief.expectedPeakArrivals", metric: snapshot.brief.expectedPeakArrivals });
  for (const a of snapshot.brief.assumptions) {
    out.push({ where: "brief.assumption." + a.id, metric: a.value });
  }

  const plan = buildLinePlan(snapshot.zones, snapshot.brief.expectedPeakArrivals);
  for (const segment of plan.segments) {
    out.push({ where: "line.segment." + segment.zoneId, metric: segment.capacity });
  }
  out.push({ where: "line.totalCapacity", metric: plan.totalCapacity });
  out.push({ where: "line.queuePathCapacity", metric: plan.queuePathCapacity });
  out.push({ where: "line.linearFeet", metric: plan.linearFeet });
  out.push({ where: "line.overflow.headroom", metric: plan.overflow.headroom });
  out.push({ where: "line.singleFileLinearFtPerPerson", metric: plan.singleFileLinearFtPerPerson });

  const throughput = planThroughput({
    stages: snapshot.throughputStages,
    peopleAhead: snapshot.peopleAhead,
  });
  out.push({ where: "throughput.serviceRate", metric: throughput.serviceRate });
  out.push({ where: "throughput.waitRange", metric: throughput.waitRange });
  out.push({ where: "throughput.closeCushion", metric: throughput.closeCushion });

  for (const row of snapshot.risks) {
    out.push({ where: "risk.exposure." + row.id, metric: exposureIndex(row) });
  }

  out.push({ where: "policy.perPersonLimit", metric: perPersonLimitMetric(snapshot.policy.spec) });
  out.push({ where: "policy.gracePeriod", metric: gracePeriodMetric(snapshot.policy.spec) });

  for (const city of PERMIT_CITIES) {
    for (const item of permitItemsForCity(city.id)) {
      out.push({ where: "permits." + item.id, metric: item.figure });
    }
  }
  for (const item of COMPLIANCE_ITEMS) {
    if (item.figure !== null) out.push({ where: "compliance." + item.id, metric: item.figure });
  }
  for (const item of GUARD_LICENSING_ITEMS) {
    out.push({ where: "guardLicensing." + item.state, metric: item.figure });
  }

  return out;
}

describe("every displayed metric carries provenance", () => {
  const metrics = collect();

  it("collects metrics from every planning surface", () => {
    expect(metrics.length).toBeGreaterThan(60);
  });

  it("uses only vocabulary tags", () => {
    for (const { where, metric } of metrics) {
      if (isMeasured(metric)) {
        expect(VALID_TAGS, where).toContain(metric.provenance);
      } else {
        expect(["not_measured", "insufficient_data", "not_applicable"], where).toContain(metric.reason);
      }
    }
  });

  it("explains itself when a value is unavailable, rather than showing zero", () => {
    for (const { where, metric } of metrics) {
      if (!isMeasured(metric)) {
        expect(metric.note, where).toBeDefined();
        expect((metric.note ?? "").length, where).toBeGreaterThan(0);
      }
    }
  });

  it("shows the formula behind every derived value", () => {
    for (const { where, metric } of metrics) {
      if (isMeasured(metric) && metric.provenance === "DERIVED") {
        expect(metric.formula, where).toBeDefined();
        expect((metric.formula ?? "").length, where).toBeGreaterThan(0);
      }
    }
  });

  it("attaches a caveat or a source to every qualified figure", () => {
    for (const { where, metric } of metrics) {
      if (isMeasured(metric) && NEEDS_CAVEAT.indexOf(metric.provenance) >= 0) {
        const explained = (metric.caveat ?? "").length > 0 || (metric.source ?? "").length > 0;
        expect(explained, where).toBe(true);
      }
    }
  });

  it("never presents an unverified figure without a caveat", () => {
    for (const { where, metric } of metrics) {
      if (isMeasured(metric) && metric.provenance === "UNVERIFIED") {
        expect((metric.caveat ?? "").length, where).toBeGreaterThan(0);
      }
    }
  });
});
