/**
 * Command envelopes this feature stages.
 *
 * Everything the workforce surfaces write goes through the frozen command
 * catalogue. Nothing here talks to a database, invents an endpoint or mutates
 * anything: it builds the envelope, and the command bus in `src/server/**` is
 * what makes it real.
 *
 * Idempotency keys are content-derived and stable, so replaying the same
 * publication does not create a second one and the golden fixture replays
 * identically. No Math.random, no Date.now.
 */
import type { CommandPayloads, CommandType } from "../../contracts/commands";
import type { CommandEnvelope } from "../../kernel/ports/command-bus";
import type { CrewRoster, ReadinessGateSpec, StaffingRequirement } from "./model";

/** FNV-1a. Small, deterministic and adequate for an idempotency discriminator. */
export function stableHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function idempotencyKey(
  launchId: string,
  type: CommandType,
  contentParts: readonly string[],
): string {
  return launchId + ":" + type + ":" + stableHash(contentParts.join("|"));
}

export function toStaffingPlanPayload(
  requirements: readonly StaffingRequirement[],
): CommandPayloads["PublishStaffingPlan"] {
  return {
    requirements: requirements.map((requirement) => ({
      role: requirement.role,
      fromHour: requirement.fromHour,
      toHour: requirement.toHour,
      count: requirement.count,
    })),
  };
}

export function buildPublishStaffingPlan(
  launchId: string,
  requirements: readonly StaffingRequirement[],
): CommandEnvelope<CommandPayloads["PublishStaffingPlan"]> {
  const payload = toStaffingPlanPayload(requirements);
  return {
    type: "PublishStaffingPlan",
    launchId,
    idempotencyKey: idempotencyKey(
      launchId,
      "PublishStaffingPlan",
      payload.requirements.map(
        (requirement) =>
          requirement.role + "@" + requirement.fromHour + "-" + requirement.toHour +
          "x" + String(requirement.count),
      ),
    ),
    payload,
  };
}

export function toCrewRosterPayload(roster: CrewRoster): CommandPayloads["PublishCrewRoster"] {
  return {
    shifts: roster.shifts.map((shift) => ({
      id: shift.id,
      role: shift.role,
      person: shift.person,
      callTime: shift.callTime,
      endTime: shift.endTime,
      zoneId: shift.zoneId ?? undefined,
      standby: shift.standby,
    })),
  };
}

export function buildPublishCrewRoster(
  launchId: string,
  roster: CrewRoster,
): CommandEnvelope<CommandPayloads["PublishCrewRoster"]> {
  const payload = toCrewRosterPayload(roster);
  return {
    type: "PublishCrewRoster",
    launchId,
    idempotencyKey: idempotencyKey(
      launchId,
      "PublishCrewRoster",
      payload.shifts.map(
        (shift) =>
          shift.id + ":" + shift.role + ":" + shift.person + ":" + shift.callTime + "-" +
          shift.endTime + ":" + String(shift.standby),
      ),
    ),
    payload,
  };
}

export function buildBackfillStandby(
  launchId: string,
  replacedShiftId: string,
  standbyShiftId: string,
): CommandEnvelope<CommandPayloads["BackfillStandby"]> {
  return {
    type: "BackfillStandby",
    launchId,
    idempotencyKey: idempotencyKey(launchId, "BackfillStandby", [replacedShiftId, standbyShiftId]),
    payload: { replacedShiftId, standbyShiftId },
  };
}

/**
 * A shift status change has no dedicated command in the frozen catalogue.
 * RecordStaffOverride already carries subject / priorState / newState / reason /
 * expectedEffect and requires a named authority, which is the right shape for
 * the exceptional branches (no-show, cancellation).
 */
export function buildRecordStaffOverride(
  launchId: string,
  args: {
    readonly shiftId: string;
    readonly priorState: string;
    readonly newState: string;
    readonly reason: string;
    readonly expectedEffect: string;
  },
): CommandEnvelope<CommandPayloads["RecordStaffOverride"]> {
  return {
    type: "RecordStaffOverride",
    launchId,
    idempotencyKey: idempotencyKey(launchId, "RecordStaffOverride", [
      args.shiftId,
      args.priorState,
      args.newState,
    ]),
    payload: {
      subject: args.shiftId,
      priorState: args.priorState,
      newState: args.newState,
      reason: args.reason,
      expectedEffect: args.expectedEffect,
    },
  };
}

export function buildEvaluateReadiness(
  launchId: string,
  gates: readonly ReadinessGateSpec[],
): CommandEnvelope<CommandPayloads["EvaluateReadiness"]> {
  return {
    type: "EvaluateReadiness",
    launchId,
    idempotencyKey: idempotencyKey(
      launchId,
      "EvaluateReadiness",
      gates.map((gate) => gate.id + ":" + String(gate.ownerAsserted)),
    ),
    payload: {},
  };
}

/** Pretty-print an envelope for the staged-command panel. Stable key order. */
export function describeEnvelope(envelope: CommandEnvelope<unknown>): string {
  return JSON.stringify(
    {
      type: envelope.type,
      launchId: envelope.launchId,
      idempotencyKey: envelope.idempotencyKey,
      payload: envelope.payload,
    },
    null,
    2,
  );
}
