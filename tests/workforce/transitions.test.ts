/**
 * Shift status lifecycle.
 *
 * planned -> confirmed -> on_site -> on_station -> released, with no_show and
 * cancelled as recorded terminal branches. Every other move is rejected, because
 * a roster that lets a shift jump from planned to released is a roster that
 * cannot say whether anyone was ever on the door.
 */
import { describe, expect, it } from "vitest";
import type { CrewShift, ShiftStatus } from "../../src/features/workforce/model";
import { SHIFT_STATUSES, isCovering } from "../../src/features/workforce/model";
import {
  ALLOWED_TRANSITIONS,
  canTransition,
  transitionShift,
} from "../../src/features/workforce/roster";

const base: CrewShift = {
  id: "test-01",
  role: "security",
  person: "Test Person",
  personId: "p-test",
  callTime: "2026-09-19T07:00-07:00",
  endTime: "2026-09-19T20:00-07:00",
  zoneId: "Z-ENTRY",
  standby: false,
  status: "planned",
  backfilledForShiftId: null,
};

const at = (status: ShiftStatus): CrewShift => ({ ...base, status });

describe("permitted transitions", () => {
  it("walks the whole happy path", () => {
    let shift = at("planned");
    for (const next of ["confirmed", "on_site", "on_station", "released"] as const) {
      const outcome = transitionShift(shift, next, { actor: "Crew Lead", reason: "progress" });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) return;
      shift = outcome.shift;
      expect(shift.status).toBe(next);
    }
  });

  it("records who moved it and why on the shift itself", () => {
    const outcome = transitionShift(at("confirmed"), "no_show", {
      actor: "S. Marchetti",
      reason: "Unreachable at call time",
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.shift.note ?? "").toContain("S. Marchetti");
    expect(outcome.shift.note ?? "").toContain("Unreachable at call time");
    expect(outcome.from).toBe("confirmed");
    expect(outcome.to).toBe("no_show");
  });

  it("allows a no-show only before the person is on site", () => {
    expect(canTransition("planned", "no_show")).toBe(true);
    expect(canTransition("confirmed", "no_show")).toBe(true);
    expect(canTransition("on_site", "no_show")).toBe(false);
    expect(canTransition("on_station", "no_show")).toBe(false);
  });

  it("allows a cancellation only before the shift has begun", () => {
    expect(canTransition("planned", "cancelled")).toBe(true);
    expect(canTransition("confirmed", "cancelled")).toBe(true);
    expect(canTransition("on_site", "cancelled")).toBe(false);
  });
});

describe("rejected transitions", () => {
  it("rejects skipping a step", () => {
    const outcome = transitionShift(at("planned"), "on_site", { actor: "x", reason: "y" });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain("cannot move from planned to on_site");
  });

  it("rejects moving backwards", () => {
    expect(canTransition("on_station", "on_site")).toBe(false);
    expect(canTransition("confirmed", "planned")).toBe(false);
    expect(canTransition("released", "on_station")).toBe(false);
  });

  it("rejects any move out of a terminal state", () => {
    for (const terminal of ["released", "no_show", "cancelled"] as const) {
      expect(ALLOWED_TRANSITIONS[terminal]).toHaveLength(0);
      for (const target of SHIFT_STATUSES) {
        const outcome = transitionShift(at(terminal), target, { actor: "x", reason: "y" });
        expect(outcome.ok).toBe(false);
      }
    }
  });

  it("rejects a no-op restatement of the current status", () => {
    const outcome = transitionShift(at("confirmed"), "confirmed", { actor: "x", reason: "y" });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain("already");
  });

  it("names what would have been allowed instead", () => {
    const outcome = transitionShift(at("planned"), "released", { actor: "x", reason: "y" });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain("confirmed");
  });
});

describe("which statuses count as cover", () => {
  it("counts everything on the happy path and nothing on the failure branches", () => {
    expect(isCovering("planned")).toBe(true);
    expect(isCovering("confirmed")).toBe(true);
    expect(isCovering("on_site")).toBe(true);
    expect(isCovering("on_station")).toBe(true);
    expect(isCovering("released")).toBe(true);
    expect(isCovering("no_show")).toBe(false);
    expect(isCovering("cancelled")).toBe(false);
  });
});
