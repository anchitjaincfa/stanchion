/**
 * Readiness is never green on workforce data alone.
 *
 * Two conditions hold the verdict red no matter what anyone signed: an open
 * blocking row on the DIM-ICE register, and a required role short in the
 * coverage grid. The gates that measure those two cannot be ticked.
 */
import { describe, expect, it } from "vitest";
import type { RiskRow } from "../../src/contracts/commands";
import type { ReadinessGateSpec } from "../../src/features/workforce/model";
import { GATES, LAUNCH_OFFSET_MINUTES, REQUIREMENTS, RISK_ROWS, ROSTER } from "../../src/features/workforce/fixture";
import { buildCoverage } from "../../src/features/workforce/staffing";
import { applyBackfill } from "../../src/features/workforce/roster";
import { evaluateReadiness } from "../../src/features/workforce/readiness";

const clearRisks: readonly RiskRow[] = RISK_ROWS.filter((row) => !row.blocksReadiness);

function coverageFor(shifts: typeof ROSTER.shifts) {
  return buildCoverage({ requirements: REQUIREMENTS, shifts, offsetMinutes: LAUNCH_OFFSET_MINUTES });
}

const shortCoverage = coverageFor(ROSTER.shifts);

const backfilled = applyBackfill(ROSTER, {
  replacedShiftId: "sec-07",
  standbyShiftId: "sec-sb-01",
  reason: "Unreachable at call time.",
  approvedBy: "S. Marchetti",
  approvedAt: "2026-09-19T07:25-07:00",
  recordId: "bf-readiness-01",
});
if (!backfilled.ok) throw new Error(backfilled.reason);
const wholeCoverage = coverageFor(backfilled.roster.shifts);

const allManualAsserted: readonly ReadinessGateSpec[] = GATES.map((gate) =>
  gate.kind === "manual"
    ? { ...gate, ownerAsserted: true, assertedBy: "Test Owner", assertedAt: "2026-09-19T08:00-07:00" }
    : gate,
);

function gate(gates: readonly { id: string; satisfied: boolean }[], id: string) {
  const found = gates.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error("no gate " + id);
  return found;
}

describe("the published fixture", () => {
  it("is not ready: a blocking risk is open and a role is short", () => {
    const result = evaluateReadiness({ gates: GATES, coverage: shortCoverage, riskRows: RISK_ROWS });
    expect(result.ready).toBe(false);
    expect(result.unresolvedBlockingRisks.map((row) => row.id)).toEqual(["RK-01"]);
    expect(result.shortRoles).toEqual(["security"]);
    expect(gate(result.gates, "g-blocking-risks").satisfied).toBe(false);
    expect(gate(result.gates, "g-staffing-coverage").satisfied).toBe(false);
  });

  it("mirrors the verdict into the frozen projection shape", () => {
    const result = evaluateReadiness({ gates: GATES, coverage: shortCoverage, riskRows: RISK_ROWS });
    expect(result.projection.ready).toBe(result.ready);
    expect(result.projection.gates).toHaveLength(GATES.length);
    for (const projected of result.projection.gates) {
      expect(typeof projected.blocking).toBe("boolean");
      expect(typeof projected.satisfied).toBe("boolean");
      expect(projected.owner.length).toBeGreaterThan(0);
    }
  });

  it("drags dependent gates red even when their owner signed them", () => {
    const result = evaluateReadiness({ gates: GATES, coverage: shortCoverage, riskRows: RISK_ROWS });
    const briefed = GATES.find((candidate) => candidate.id === "g-security-briefed");
    expect(briefed?.ownerAsserted).toBe(true);
    expect(gate(result.gates, "g-security-briefed").satisfied).toBe(false);
  });

  it("lists both hard blockers separately", () => {
    const result = evaluateReadiness({ gates: GATES, coverage: shortCoverage, riskRows: RISK_ROWS });
    const kinds = result.blockers.map((blocker) => blocker.kind);
    expect(kinds).toContain("blocking_risk");
    expect(kinds).toContain("staffing_shortfall");
  });
});

describe("a blocking risk alone holds the gate", () => {
  it("stays red with a whole crew and an open blocking row", () => {
    const result = evaluateReadiness({
      gates: allManualAsserted,
      coverage: wholeCoverage,
      riskRows: RISK_ROWS,
    });
    expect(wholeCoverage.totalShortfall).toBe(0);
    expect(result.ready).toBe(false);
    expect(gate(result.gates, "g-staffing-coverage").satisfied).toBe(true);
    expect(gate(result.gates, "g-blocking-risks").satisfied).toBe(false);
  });
});

describe("a staffing gap alone holds the gate", () => {
  it("stays red with a clean register and a short role", () => {
    const result = evaluateReadiness({
      gates: allManualAsserted,
      coverage: shortCoverage,
      riskRows: clearRisks,
    });
    expect(result.ready).toBe(false);
    expect(gate(result.gates, "g-blocking-risks").satisfied).toBe(true);
    expect(gate(result.gates, "g-staffing-coverage").satisfied).toBe(false);
  });
});

describe("derived gates cannot be ticked", () => {
  it("ignores an owner assertion on the computed gates", () => {
    const forced: readonly ReadinessGateSpec[] = GATES.map((candidate) =>
      candidate.kind === "manual"
        ? candidate
        : { ...candidate, ownerAsserted: true, assertedBy: "Someone", assertedAt: "2026-09-19T08:00-07:00" },
    );
    const result = evaluateReadiness({ gates: forced, coverage: shortCoverage, riskRows: RISK_ROWS });
    expect(gate(result.gates, "g-staffing-coverage").satisfied).toBe(false);
    expect(gate(result.gates, "g-blocking-risks").satisfied).toBe(false);
    expect(result.ready).toBe(false);
  });

  it("marks them as derived so the UI does not offer a tick box", () => {
    const result = evaluateReadiness({ gates: GATES, coverage: shortCoverage, riskRows: RISK_ROWS });
    expect(gate(result.gates, "g-staffing-coverage").satisfied).toBe(false);
    const derived = result.gates.filter((candidate) => candidate.derived).map((candidate) => candidate.id);
    expect(derived.sort()).toEqual(["g-blocking-risks", "g-staffing-coverage"]);
  });
});

describe("when everything really is clear", () => {
  it("goes green", () => {
    const result = evaluateReadiness({
      gates: allManualAsserted,
      coverage: wholeCoverage,
      riskRows: clearRisks,
    });
    expect(result.ready).toBe(true);
    expect(result.blockers).toHaveLength(0);
    for (const candidate of result.gates) {
      if (candidate.blocking) expect(candidate.satisfied).toBe(true);
    }
  });

  it("still refuses to go green if a blocking gate is unsigned", () => {
    const unsigned: readonly ReadinessGateSpec[] = allManualAsserted.map((candidate) =>
      candidate.id === "g-permits-filed"
        ? { ...candidate, ownerAsserted: false, assertedBy: null, assertedAt: null }
        : candidate,
    );
    const result = evaluateReadiness({
      gates: unsigned,
      coverage: wholeCoverage,
      riskRows: clearRisks,
    });
    expect(result.ready).toBe(false);
  });
});

describe("malformed gate graphs", () => {
  const cyclic: readonly ReadinessGateSpec[] = [
    { id: "a", label: "A", detail: "", blocking: true, owner: "o", evidence: null, blockedBy: ["b"], kind: "manual", ownerAsserted: true, assertedBy: "x", assertedAt: "t" },
    { id: "b", label: "B", detail: "", blocking: true, owner: "o", evidence: null, blockedBy: ["a"], kind: "manual", ownerAsserted: true, assertedBy: "x", assertedAt: "t" },
  ];

  it("refuses to resolve a cycle rather than guessing", () => {
    const result = evaluateReadiness({ gates: cyclic, coverage: wholeCoverage, riskRows: clearRisks });
    expect(result.ready).toBe(false);
    expect(result.gates.every((candidate) => !candidate.satisfied)).toBe(true);
  });

  it("treats a dependency on an unknown gate as unmet", () => {
    const dangling: readonly ReadinessGateSpec[] = [
      { id: "a", label: "A", detail: "", blocking: true, owner: "o", evidence: null, blockedBy: ["missing"], kind: "manual", ownerAsserted: true, assertedBy: "x", assertedAt: "t" },
    ];
    const result = evaluateReadiness({ gates: dangling, coverage: wholeCoverage, riskRows: clearRisks });
    expect(result.ready).toBe(false);
    expect(result.gates[0].reasons.join(" ")).toContain("unknown gate");
  });
});
