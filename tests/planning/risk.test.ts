/**
 * The register blocks readiness; it never concludes safety.
 */
import { describe, expect, it } from "vitest";
import type { RiskRow } from "../../src/contracts/commands";
import * as riskModule from "../../src/features/planning/risk";
import {
  buildMatrix,
  exposureIndex,
  isBlocking,
  isDisputedBlocking,
  orderedRows,
  riskReadiness,
} from "../../src/features/planning/risk";
import { isMeasured } from "../../src/kernel/ports/provenance";
import { DEMO_RISKS } from "../../src/features/planning/seed";

const ROW: RiskRow = {
  id: "r-1",
  mode: "normal",
  phase: "ingress",
  influence: "management",
  hazard: "No named cut-off approver on site.",
  severity: 4,
  likelihood: 4,
  mitigation: "Roster one with a named alternate.",
  owner: "Event Lead",
  residual: "high",
  blocksReadiness: true,
};

describe("readiness", () => {
  it("is false when a high-residual row is marked as blocking", () => {
    const readiness = riskReadiness([ROW]);
    expect(readiness.ready).toBe(false);
    expect(readiness.blocking).toHaveLength(1);
    expect(readiness.note).toContain("Readiness cannot pass");
  });

  it("is true when the same row is mitigated down to a low residual", () => {
    const readiness = riskReadiness([{ ...ROW, residual: "low" }]);
    expect(readiness.ready).toBe(true);
  });

  it("never claims the launch is safe", () => {
    const readiness = riskReadiness([{ ...ROW, residual: "low" }]);
    expect(readiness.note).toContain("not a finding that the launch is safe");
  });

  it("separates a blocking flag from a residual that does not justify it", () => {
    const readiness = riskReadiness([{ ...ROW, residual: "medium" }]);
    expect(readiness.ready).toBe(true);
    expect(readiness.disputed).toHaveLength(1);
    expect(isDisputedBlocking({ ...ROW, residual: "medium" })).toBe(true);
    expect(isBlocking({ ...ROW, residual: "medium" })).toBe(false);
  });

  it("finds the seeded register blocked by exactly one row", () => {
    const readiness = riskReadiness(DEMO_RISKS);
    expect(readiness.ready).toBe(false);
    expect(readiness.blocking).toHaveLength(1);
    expect(readiness.blocking[0].id).toBe("risk-01");
  });
});

describe("the DIM-ICE matrix", () => {
  it("always has nine cells", () => {
    expect(buildMatrix(DEMO_RISKS)).toHaveLength(9);
    expect(buildMatrix(DEMO_RISKS, "normal")).toHaveLength(9);
    expect(buildMatrix(DEMO_RISKS, "emergency")).toHaveLength(9);
  });

  it("places every row in exactly one cell for its mode", () => {
    const normal = buildMatrix(DEMO_RISKS, "normal");
    const placed = normal.reduce((acc, cell) => acc + cell.rows.length, 0);
    expect(placed).toBe(DEMO_RISKS.filter((r) => r.mode === "normal").length);
  });

  it("counts blocking rows per cell", () => {
    const normal = buildMatrix(DEMO_RISKS, "normal");
    const total = normal.reduce((acc, cell) => acc + cell.blockingCount, 0);
    expect(total).toBe(DEMO_RISKS.filter((r) => r.mode === "normal" && isBlocking(r)).length);
  });
});

describe("scoring", () => {
  it("exposes severity x likelihood per row with its formula", () => {
    const metric = exposureIndex(ROW);
    if (!isMeasured(metric)) throw new Error("expected a measured index");
    expect(metric.value).toBe(16);
    expect(metric.provenance).toBe("DERIVED");
    expect(metric.caveat).toContain("not a safety rating");
  });

  it("exposes no aggregate or overall risk score", () => {
    for (const forbidden of ["overallScore", "riskScore", "safetyScore", "aggregateRisk", "isSafe"]) {
      expect(forbidden in riskModule).toBe(false);
    }
  });

  it("orders blocking rows first", () => {
    const ordered = orderedRows(DEMO_RISKS);
    expect(isBlocking(ordered[0])).toBe(true);
  });
});
