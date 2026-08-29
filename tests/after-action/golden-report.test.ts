/**
 * The expected content of version 1 of the launch report, frozen at basis
 * sequence 471.
 *
 * These are the numbers the demo is judged on. Each assertion checks the value
 * AND its provenance, because a right number with the wrong tag is the failure
 * this product exists to prevent: it is how a modelled estimate gets read as a
 * recorded observation.
 */
import { describe, expect, it } from "vitest";
import { createFixtureSource } from "../../src/features/after-action/fixture/source";
import { FIXTURE_LAUNCH_ID, FIXTURE_REPORT_VERSIONS } from "../../src/features/after-action/fixture/timeline";
import { loadFrozenReport } from "../../src/features/after-action/report-model";
import type { FrozenReport } from "../../src/features/after-action/report-model";
import { DEMO_AUTHORED_AAR } from "../../src/features/after-action/aar-model";
import { figureMetric } from "../../src/features/after-action/report-types";
import type { Measured, Metric, ProvenanceTag } from "../../src/kernel/ports/provenance";
import { isMeasured } from "../../src/kernel/ports/provenance";
import { computeWaitDistribution } from "../../src/features/after-action/wait-stats";

const V1 = { ...FIXTURE_REPORT_VERSIONS[0] };

async function buildV1(): Promise<FrozenReport> {
  return loadFrozenReport(createFixtureSource(), FIXTURE_LAUNCH_ID, V1, DEMO_AUTHORED_AAR);
}

function measuredFigure(report: FrozenReport, id: string): Measured<unknown> {
  const metric: Metric<unknown> | null = figureMetric(report.sections, id);
  if (metric === null) throw new Error("no figure with id " + id);
  if (!isMeasured(metric)) throw new Error("figure " + id + " is unavailable but was expected to have a value");
  return metric;
}

function expectValue(report: FrozenReport, id: string, value: number, tag: ProvenanceTag): Measured<unknown> {
  const metric = measuredFigure(report, id);
  expect(metric.value, id).toBe(value);
  expect(metric.provenance, id).toBe(tag);
  return metric;
}

describe("launch report version 1, basis sequence 471", () => {
  it("reports attendance as an observation citing the check-in event", async () => {
    const report = await buildV1();
    const checkedIn = expectValue(report, "attendance.checkedIn", 684, "OBSERVED");
    expect(checkedIn.inputSeqs).toEqual([354]);
  });

  it("reports the wait distribution as derived, with its formula and input sequence", async () => {
    const report = await buildV1();
    for (const [id, value] of [
      ["wait.samples", 12],
      ["wait.min", 14],
      ["wait.median", 19.5],
      ["wait.p90", 26],
      ["wait.max", 29],
    ] as const) {
      const metric = expectValue(report, id, value, "DERIVED");
      expect(metric.inputSeqs, id).toEqual([355]);
      expect(metric.formula, id).toContain("nearest rank");
    }
  });

  it("computes p90 by nearest rank, so it is a wait somebody actually had", () => {
    const samples = [21, 19, 17, 26, 14, 23, 16, 29, 18, 25, 15, 20];
    const dist = computeWaitDistribution(samples);
    expect(dist).not.toBeNull();
    if (dist === null) return;
    expect(dist.samples).toBe(12);
    expect(dist.min).toBe(14);
    expect(dist.median).toBe(19.5);
    expect(dist.p90).toBe(26);
    expect(dist.max).toBe(29);
    expect(samples).toContain(dist.p90);
  });

  it("reconciles inventory by state", async () => {
    const report = await buildV1();
    expectValue(report, "inventory.expected", 420, "OBSERVED");
    expectValue(report, "inventory.expectedUnreceived", 34, "DERIVED");
    expectValue(report, "inventory.saleable", 30, "OBSERVED");
    expectValue(report, "inventory.reserved", 280, "OBSERVED");
    expectValue(report, "inventory.withdrawn", 76, "OBSERVED");
    // The identity has to close: everything on the floor is somewhere.
    expectValue(report, "inventory.receivedTotal", 386, "DERIVED");
  });

  it("keeps the firm frontier and the at-risk set separate", async () => {
    const report = await buildV1();
    expectValue(report, "ledger.firmContiguous", 248, "DERIVED");
    expectValue(report, "ledger.atRisk", 92, "DERIVED");
  });

  it("reports communications without ever claiming delivery", async () => {
    const report = await buildV1();
    const delivery = figureMetric(report.sections, "comms.deliveryConfirmed");
    expect(delivery).not.toBeNull();
    expect(delivery === null ? true : isMeasured(delivery)).toBe(false);

    expectValue(report, "comms.failed", 1, "OBSERVED");
    expectValue(report, "comms.manualAnnouncements", 1, "OBSERVED");
    expectValue(report, "comms.acknowledged", 1, "OBSERVED");
  });

  it("reports zero overrides as a measured zero, not as an absence", async () => {
    const report = await buildV1();
    const overrides = expectValue(report, "overrides.firmExceptions", 0, "DERIVED");
    expect(isMeasured(overrides)).toBe(true);
  });

  it("reports one minor incident, none open", async () => {
    const report = await buildV1();
    expectValue(report, "incidents.S3", 1, "OBSERVED");
    expectValue(report, "incidents.S1", 0, "OBSERVED");
    expectValue(report, "incidents.S2", 0, "OBSERVED");
    expectValue(report, "incidents.S4", 0, "OBSERVED");
    expectValue(report, "incidents.open", 0, "DERIVED");
  });

  it("names the person who approved the cutoff", async () => {
    const report = await buildV1();
    expectValue(report, "approvals.cutoffCount", 1, "DERIVED");
    const approver = measuredFigure(report, "approvals.cutoffApprover");
    expect(approver.value).toBe("Maya Chen");
    expect(approver.provenance).toBe("OBSERVED");
  });

  it("carries the six after-action sections with the derived ones marked", async () => {
    const report = await buildV1();
    expect(report.aar.sections.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6]);
    const derived = report.aar.sections.filter((s) => s.source === "derived").map((s) => s.n);
    expect(derived).toEqual([2, 6]);
    const authored = report.aar.sections.filter((s) => s.source === "authored").map((s) => s.n);
    expect(authored).toEqual([1, 3, 4, 5]);
    // Section 2 is populated from the stream, not written.
    const whatHappened = report.aar.sections.find((s) => s.n === 2);
    expect(whatHappened === undefined ? 0 : whatHappened.timeline.length).toBeGreaterThan(5);
  });

  it("states its own basis, projector version and digest", async () => {
    const report = await buildV1();
    expect(report.meta.basisSeq).toBe(471);
    expect(report.meta.version).toBe(1);
    expect(report.meta.projectorVersion).toBe(1);
    expect(report.meta.frozenAtSeq).toBe(473);
    expect(report.meta.signatory).toBe("Maya Chen");
    expect(report.meta.authority).toBe("REPORT_SIGNATORY");
    expect(report.contentDigest.startsWith("fnv1a64:")).toBe(true);
  });
});
