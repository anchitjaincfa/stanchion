/**
 * Coverage roll-ups under cancellation and standby backfill.
 *
 * The point of the grid is that it moves. A no-show has to open a hole, and
 * calling a standby in has to close it -- with the hole still on the record.
 */
import { describe, expect, it } from "vitest";
import { REQUIREMENTS, ROSTER, LAUNCH_OFFSET_MINUTES } from "../../src/features/workforce/fixture";
import { buildCoverage, buildCostRollUp } from "../../src/features/workforce/staffing";
import { applyBackfill, applyTransition } from "../../src/features/workforce/roster";
import type { CrewRoster } from "../../src/features/workforce/model";

function coverageFor(roster: CrewRoster) {
  return buildCoverage({
    requirements: REQUIREMENTS,
    shifts: roster.shifts,
    offsetMinutes: LAUNCH_OFFSET_MINUTES,
  });
}

function rowFor(roster: CrewRoster, role: string) {
  const row = coverageFor(roster).rows.find((candidate) => candidate.role === role);
  if (row === undefined) throw new Error("no coverage row for " + role);
  return row;
}

describe("the published fixture", () => {
  it("spans the whole operating day in hourly buckets", () => {
    expect(coverageFor(ROSTER).buckets).toHaveLength(13);
  });

  it("shows security short by one because a guard did not show", () => {
    const row = rowFor(ROSTER, "security");
    expect(row.peakRequired).toBe(10);
    expect(row.peakAssigned).toBe(9);
    expect(row.worstShortfall).toBe(1);
    expect(row.standbyPool).toBe(1);
  });

  it("counts back-to-back shifts by one person as continuous cover, not as one body twice", () => {
    const row = rowFor(ROSTER, "check_in");
    expect(row.peakRequired).toBe(4);
    expect(row.worstShortfall).toBe(0);
    for (const cell of row.cells) {
      if (cell.required === 0) continue;
      expect(cell.assigned).toBe(4);
    }
  });

  it("meets the NFPA crowd-manager count from the plan", () => {
    const row = rowFor(ROSTER, "crowd_manager");
    expect(row.peakRequired).toBe(3);
    expect(row.peakAssigned).toBe(3);
    expect(row.worstShortfall).toBe(0);
  });

  it("flags exactly the one person booked into two places at once", () => {
    const conflicts = coverageFor(ROSTER).conflicts;
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toContain("Priya Raman");
  });

  it("reports security as the only short role", () => {
    expect(coverageFor(ROSTER).shortRoles).toEqual(["security"]);
    expect(coverageFor(ROSTER).totalShortfall).toBe(13);
  });
});

describe("cancellation", () => {
  it("opens a hole in the grid when a confirmed shift is cancelled", () => {
    const before = rowFor(ROSTER, "check_in");
    expect(before.worstShortfall).toBe(0);

    const result = applyTransition(ROSTER, "ci-05", "cancelled", {
      actor: "S. Marchetti",
      reason: "Released to another activation.",
    });
    expect(result.outcome.ok).toBe(true);

    const after = rowFor(result.roster, "check_in");
    expect(after.peakAssigned).toBe(3);
    expect(after.worstShortfall).toBe(1);
    expect(coverageFor(result.roster).shortRoles).toContain("check_in");
  });

  it("leaves the cancelled shift on the roster rather than deleting it", () => {
    const result = applyTransition(ROSTER, "ci-05", "cancelled", {
      actor: "S. Marchetti",
      reason: "Released to another activation.",
    });
    expect(result.roster.shifts).toHaveLength(ROSTER.shifts.length);
    const shift = result.roster.shifts.find((candidate) => candidate.id === "ci-05");
    expect(shift?.status).toBe("cancelled");
    expect(shift?.note ?? "").toContain("S. Marchetti");
  });

  it("does not mutate the roster it was given", () => {
    applyTransition(ROSTER, "ci-05", "cancelled", { actor: "x", reason: "y" });
    const original = ROSTER.shifts.find((candidate) => candidate.id === "ci-05");
    expect(original?.status).toBe("confirmed");
  });
});

describe("standby backfill", () => {
  const request = {
    replacedShiftId: "sec-07",
    standbyShiftId: "sec-sb-01",
    reason: "Unreachable at call time.",
    approvedBy: "S. Marchetti",
    approvedAt: "2026-09-19T07:25-07:00",
    recordId: "bf-test-01",
  };

  it("closes the shortfall and consumes the standby", () => {
    const outcome = applyBackfill(ROSTER, request);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    const row = rowFor(outcome.roster, "security");
    expect(row.peakAssigned).toBe(10);
    expect(row.worstShortfall).toBe(0);
    expect(row.standbyPool).toBe(0);
    expect(coverageFor(outcome.roster).totalShortfall).toBe(0);
  });

  it("writes a replacement record rather than editing a name", () => {
    const outcome = applyBackfill(ROSTER, request);
    if (!outcome.ok) throw new Error(outcome.reason);

    expect(outcome.roster.backfills).toHaveLength(1);
    expect(outcome.record.replacedPerson).toBe("Dana Whitfield");
    expect(outcome.record.standbyPerson).toBe("Priyanka Bose");
    expect(outcome.record.approvedBy).toBe("S. Marchetti");
    expect(outcome.record.approvedAt).toBe("2026-09-19T07:25-07:00");

    const failed = outcome.roster.shifts.find((shift) => shift.id === "sec-07");
    expect(failed?.status).toBe("no_show");
    expect(failed?.person).toBe("Dana Whitfield");

    const promoted = outcome.roster.shifts.find((shift) => shift.id === "sec-sb-01");
    expect(promoted?.standby).toBe(false);
    expect(promoted?.backfilledForShiftId).toBe("sec-07");
  });

  it("refuses to backfill a shift that is still covering", () => {
    const outcome = applyBackfill(ROSTER, { ...request, replacedShiftId: "sec-01" });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain("still");
  });

  it("refuses a role mismatch", () => {
    const outcome = applyBackfill(ROSTER, { ...request, standbyShiftId: "ci-sb-01" });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain("Role mismatch");
  });

  it("refuses to promote a shift that is not a standby", () => {
    const outcome = applyBackfill(ROSTER, { ...request, standbyShiftId: "sec-01" });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain("not a standby");
  });

  it("refuses a replacement with no named approver", () => {
    const outcome = applyBackfill(ROSTER, { ...request, approvedBy: "   " });
    expect(outcome.ok).toBe(false);
  });

  it("refuses to call the same standby in twice", () => {
    const first = applyBackfill(ROSTER, request);
    if (!first.ok) throw new Error(first.reason);
    const second = applyBackfill(first.roster, { ...request, recordId: "bf-test-02" });
    expect(second.ok).toBe(false);
  });
});

describe("cost roll-up", () => {
  it("excludes non-covering shifts and reports how many it dropped", () => {
    const cost = buildCostRollUp(ROSTER.shifts);
    expect(cost.excludedShiftCount).toBe(1);
    expect(cost.total.kind).toBe("measured");
    if (cost.total.kind !== "measured") return;
    expect(cost.total.value.high).toBeGreaterThan(cost.total.value.low);
    expect(cost.total.provenance).toBe("ESTIMATE");
  });

  it("prices standby crew separately from primary crew", () => {
    const cost = buildCostRollUp(ROSTER.shifts);
    expect(cost.primary.kind).toBe("measured");
    expect(cost.standby.kind).toBe("measured");
    if (cost.primary.kind !== "measured" || cost.standby.kind !== "measured") return;
    if (cost.total.kind !== "measured") return;
    const parts = cost.primary.value.low + cost.standby.value.low;
    expect(Math.abs(cost.total.value.low - parts)).toBeLessThanOrEqual(1);
  });
});
