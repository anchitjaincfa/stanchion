/**
 * Command envelopes. Deterministic keys, and payloads that conform to the frozen
 * catalogue rather than to the richer local model.
 */
import { describe, expect, it } from "vitest";
import { COMMAND_PERMISSIONS } from "../../src/contracts/commands";
import { LAUNCH_ID, REQUIREMENTS, ROSTER } from "../../src/features/workforce/fixture";
import {
  buildBackfillStandby,
  buildEvaluateReadiness,
  buildPublishCrewRoster,
  buildPublishStaffingPlan,
  buildRecordStaffOverride,
  stableHash,
  toCrewRosterPayload,
  toStaffingPlanPayload,
} from "../../src/features/workforce/commands";
import { GATES } from "../../src/features/workforce/fixture";

describe("idempotency keys", () => {
  it("are stable across calls with the same content", () => {
    const first = buildPublishStaffingPlan(LAUNCH_ID, REQUIREMENTS);
    const second = buildPublishStaffingPlan(LAUNCH_ID, REQUIREMENTS);
    expect(first.idempotencyKey).toBe(second.idempotencyKey);
  });

  it("change when the content changes", () => {
    const original = buildPublishStaffingPlan(LAUNCH_ID, REQUIREMENTS);
    const revised = buildPublishStaffingPlan(
      LAUNCH_ID,
      REQUIREMENTS.map((requirement) =>
        requirement.role === "security" ? { ...requirement, count: 12 } : requirement,
      ),
    );
    expect(revised.idempotencyKey).not.toBe(original.idempotencyKey);
  });

  it("are derived, never random", () => {
    expect(stableHash("abc")).toBe(stableHash("abc"));
    expect(stableHash("abc")).not.toBe(stableHash("abd"));
    expect(stableHash("")).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("payload conformance", () => {
  it("narrows requirements to the four fields the frozen payload carries", () => {
    const payload = toStaffingPlanPayload(REQUIREMENTS);
    expect(payload.requirements).toHaveLength(REQUIREMENTS.length);
    for (const requirement of payload.requirements) {
      expect(Object.keys(requirement).sort()).toEqual(["count", "fromHour", "role", "toHour"]);
    }
  });

  it("narrows shifts to the frozen roster shape and drops status and attestations", () => {
    const payload = toCrewRosterPayload(ROSTER);
    expect(payload.shifts).toHaveLength(ROSTER.shifts.length);
    for (const shift of payload.shifts) {
      expect(Object.keys(shift).sort()).toEqual([
        "callTime",
        "endTime",
        "id",
        "person",
        "role",
        "standby",
        "zoneId",
      ]);
    }
  });

  it("sends BackfillStandby with just the two shift ids", () => {
    const envelope = buildBackfillStandby(LAUNCH_ID, "sec-07", "sec-sb-01");
    expect(envelope.type).toBe("BackfillStandby");
    expect(envelope.payload).toEqual({ replacedShiftId: "sec-07", standbyShiftId: "sec-sb-01" });
  });

  it("sends EvaluateReadiness with no payload, so a browser cannot assert readiness", () => {
    const envelope = buildEvaluateReadiness(LAUNCH_ID, GATES);
    expect(envelope.type).toBe("EvaluateReadiness");
    expect(Object.keys(envelope.payload)).toHaveLength(0);
  });

  it("routes an exceptional status change through RecordStaffOverride", () => {
    const envelope = buildRecordStaffOverride(LAUNCH_ID, {
      shiftId: "sec-07",
      priorState: "confirmed",
      newState: "no_show",
      reason: "Unreachable at call time",
      expectedEffect: "Security drops to nine against a requirement of ten.",
    });
    expect(envelope.type).toBe("RecordStaffOverride");
    expect(envelope.payload.subject).toBe("sec-07");
    expect(envelope.payload.newState).toBe("no_show");
  });
});

describe("authorisation shape", () => {
  it("only ever names commands the frozen catalogue knows about", () => {
    for (const type of [
      "PublishStaffingPlan",
      "PublishCrewRoster",
      "EvaluateReadiness",
      "BackfillStandby",
      "RecordStaffOverride",
    ] as const) {
      expect(COMMAND_PERMISSIONS[type]).toBeDefined();
      expect(COMMAND_PERMISSIONS[type].length).toBeGreaterThan(0);
    }
  });
});
