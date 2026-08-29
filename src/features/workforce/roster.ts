/**
 * Crew roster mechanics: status transitions, double-booking, standby backfill
 * and certification attestations.
 *
 * Nothing here mutates in place. Every operation returns a new roster plus the
 * record of what happened, because "who was short-handed, for how long, and who
 * approved the replacement" is exactly the question an insurer asks afterwards,
 * and editing a name in a table destroys the answer.
 */
import type {
  BackfillRecord,
  CertificationAttestation,
  CrewRoster,
  CrewShift,
  ShiftStatus,
  VerificationStatus,
} from "./model";
import { VERIFICATION_DISCLOSURE, isCovering } from "./model";
import type { RoleId } from "./reference";
import { roleRef } from "./reference";
import { overlapsHalfOpen, parseInstant, toInterval } from "./time";

// ---------------------------------------------------------------------------
// Status lifecycle
// ---------------------------------------------------------------------------

/**
 * planned -> confirmed -> on_site -> on_station -> released
 * with `no_show` reachable while the person has not yet arrived, and `cancelled`
 * reachable while the shift has not yet started. All three ends are terminal.
 */
export const ALLOWED_TRANSITIONS: Readonly<Record<ShiftStatus, readonly ShiftStatus[]>> = {
  planned: ["confirmed", "no_show", "cancelled"],
  confirmed: ["on_site", "no_show", "cancelled"],
  on_site: ["on_station", "released"],
  on_station: ["released"],
  released: [],
  no_show: [],
  cancelled: [],
};

export function canTransition(from: ShiftStatus, to: ShiftStatus): boolean {
  if (from === to) return false;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export type TransitionOutcome =
  | { readonly ok: true; readonly shift: CrewShift; readonly from: ShiftStatus; readonly to: ShiftStatus }
  | { readonly ok: false; readonly reason: string };

export function transitionShift(
  shift: CrewShift,
  to: ShiftStatus,
  context: { readonly actor: string; readonly reason: string },
): TransitionOutcome {
  if (shift.status === to) {
    return { ok: false, reason: "Shift " + shift.id + " is already " + to + "." };
  }
  if (!canTransition(shift.status, to)) {
    const allowed = ALLOWED_TRANSITIONS[shift.status];
    return {
      ok: false,
      reason:
        "Shift " + shift.id + " cannot move from " + shift.status + " to " + to + ". " +
        (allowed.length === 0
          ? shift.status + " is terminal."
          : "Allowed from " + shift.status + ": " + allowed.join(", ") + "."),
    };
  }
  const note =
    (shift.note !== undefined && shift.note.length > 0 ? shift.note + " " : "") +
    "[" + shift.status + " to " + to + " by " + context.actor + ": " + context.reason + "]";
  return { ok: true, shift: { ...shift, status: to, note }, from: shift.status, to };
}

export function applyTransition(
  roster: CrewRoster,
  shiftId: string,
  to: ShiftStatus,
  context: { readonly actor: string; readonly reason: string },
): { readonly roster: CrewRoster; readonly outcome: TransitionOutcome } {
  const target = roster.shifts.find((shift) => shift.id === shiftId);
  if (target === undefined) {
    return { roster, outcome: { ok: false, reason: "No shift " + shiftId + " on this roster." } };
  }
  const outcome = transitionShift(target, to, context);
  if (!outcome.ok) return { roster, outcome };
  const next = outcome.shift;
  return {
    roster: { ...roster, shifts: roster.shifts.map((shift) => (shift.id === shiftId ? next : shift)) },
    outcome,
  };
}

// ---------------------------------------------------------------------------
// Double-booking
// ---------------------------------------------------------------------------

export interface ShiftConflict {
  readonly personId: string;
  readonly person: string;
  readonly shiftA: string;
  readonly shiftB: string;
  readonly detail: string;
}

/**
 * Half-open intervals. Two shifts that meet exactly at the top of an hour are a
 * handover, not a conflict.
 */
export function findShiftConflicts(shifts: readonly CrewShift[]): readonly ShiftConflict[] {
  const conflicts: ShiftConflict[] = [];
  for (let i = 0; i < shifts.length; i += 1) {
    for (let j = i + 1; j < shifts.length; j += 1) {
      const a = shifts[i];
      const b = shifts[j];
      if (a.personId !== b.personId) continue;
      if (!isCovering(a.status) || !isCovering(b.status)) continue;
      const wa = toInterval(a.callTime, a.endTime);
      const wb = toInterval(b.callTime, b.endTime);
      if (wa === null || wb === null) continue;
      if (!overlapsHalfOpen(wa, wb)) continue;
      conflicts.push({
        personId: a.personId,
        person: a.person,
        shiftA: a.id,
        shiftB: b.id,
        detail:
          roleRef(a.role).label + " " + a.callTime + " to " + a.endTime + " overlaps " +
          roleRef(b.role).label + " " + b.callTime + " to " + b.endTime + ".",
      });
    }
  }
  return conflicts;
}

// ---------------------------------------------------------------------------
// Standby backfill
// ---------------------------------------------------------------------------

export interface BackfillRequest {
  readonly replacedShiftId: string;
  readonly standbyShiftId: string;
  readonly reason: string;
  readonly approvedBy: string;
  readonly approvedAt: string;
  readonly recordId: string;
}

export type BackfillOutcome =
  | { readonly ok: true; readonly roster: CrewRoster; readonly record: BackfillRecord }
  | { readonly ok: false; readonly reason: string };

/**
 * Promote a standby shift to cover a primary that failed.
 *
 * Preconditions are deliberately strict. The replaced shift must already be in a
 * non-covering state: a backfill is not a way to quietly reassign someone who is
 * still working, and the roster must show the moment coverage was lost before it
 * shows the moment it was restored.
 */
export function applyBackfill(roster: CrewRoster, request: BackfillRequest): BackfillOutcome {
  const replaced = roster.shifts.find((shift) => shift.id === request.replacedShiftId);
  const standby = roster.shifts.find((shift) => shift.id === request.standbyShiftId);

  if (replaced === undefined) {
    return { ok: false, reason: "No shift " + request.replacedShiftId + " to replace." };
  }
  if (standby === undefined) {
    return { ok: false, reason: "No standby shift " + request.standbyShiftId + " on this roster." };
  }
  if (!standby.standby) {
    return {
      ok: false,
      reason: "Shift " + standby.id + " is not a standby shift; promoting it would strip cover elsewhere.",
    };
  }
  if (standby.backfilledForShiftId !== null) {
    return {
      ok: false,
      reason: "Standby " + standby.id + " has already backfilled " + standby.backfilledForShiftId + ".",
    };
  }
  if (!isCovering(standby.status)) {
    return { ok: false, reason: "Standby " + standby.id + " is " + standby.status + " and cannot take a shift." };
  }
  if (isCovering(replaced.status)) {
    return {
      ok: false,
      reason:
        "Shift " + replaced.id + " is still " + replaced.status +
        ". Record the no-show or cancellation first so the gap in cover is on the record.",
    };
  }
  if (replaced.role !== standby.role) {
    return {
      ok: false,
      reason:
        "Role mismatch: " + roleRef(replaced.role).label + " cannot be backfilled by " +
        roleRef(standby.role).label + ".",
    };
  }
  if (!Number.isFinite(parseInstant(request.approvedAt))) {
    return { ok: false, reason: "A backfill needs the instant it was approved." };
  }
  if (request.approvedBy.trim().length === 0) {
    return { ok: false, reason: "A backfill needs the name of the person who approved it." };
  }

  const promoted: CrewShift = {
    ...standby,
    standby: false,
    callTime: replaced.callTime,
    endTime: replaced.endTime,
    zoneId: replaced.zoneId,
    backfilledForShiftId: replaced.id,
    note:
      (standby.note !== undefined && standby.note.length > 0 ? standby.note + " " : "") +
      "[promoted from standby to cover " + replaced.id + "]",
  };

  const record: BackfillRecord = {
    id: request.recordId,
    replacedShiftId: replaced.id,
    standbyShiftId: standby.id,
    role: replaced.role,
    replacedPerson: replaced.person,
    standbyPerson: standby.person,
    reason: request.reason,
    approvedBy: request.approvedBy,
    approvedAt: request.approvedAt,
    recordedAtSeq: null,
  };

  return {
    ok: true,
    roster: {
      ...roster,
      shifts: roster.shifts.map((shift) => (shift.id === standby.id ? promoted : shift)),
      backfills: [...roster.backfills, record],
    },
    record,
  };
}

// ---------------------------------------------------------------------------
// Certification attestations
// ---------------------------------------------------------------------------

/**
 * There is no automatic verification here and there must never be one. Stanchion
 * does not query a licensing authority, so a green tick would be a lie. Expiry is
 * evaluated against an instant the caller supplies, never a wall-clock read.
 */
export function effectiveVerificationStatus(
  attestation: CertificationAttestation,
  asOfIso: string,
): VerificationStatus {
  if (attestation.verificationStatus === "rejected") return "rejected";
  if (attestation.expiresAt === null) return attestation.verificationStatus;
  const expires = parseInstant(attestation.expiresAt);
  const asOf = parseInstant(asOfIso);
  if (!Number.isFinite(expires) || !Number.isFinite(asOf)) return attestation.verificationStatus;
  return expires <= asOf ? "expired" : attestation.verificationStatus;
}

export function attestationDisclosure(
  attestation: CertificationAttestation,
  asOfIso: string,
): string {
  return VERIFICATION_DISCLOSURE[effectiveVerificationStatus(attestation, asOfIso)];
}

export function attestationsFor(
  roster: CrewRoster,
  personId: string,
): readonly CertificationAttestation[] {
  return roster.attestations.filter((attestation) => attestation.personId === personId);
}

export interface AttestationGap {
  readonly role: RoleId;
  readonly personId: string;
  readonly person: string;
  readonly detail: string;
}

/**
 * Safety roles whose crew hold no usable attestation. This is a PROMPT for a
 * human, not a compliance finding: an attestation the product cannot verify is
 * not evidence that anyone is qualified.
 */
export function findAttestationGaps(
  roster: CrewRoster,
  requiredKindByRole: Readonly<Partial<Record<RoleId, string>>>,
  asOfIso: string,
): readonly AttestationGap[] {
  const gaps: AttestationGap[] = [];
  const seen = new Set<string>();
  for (const shift of roster.shifts) {
    if (!isCovering(shift.status)) continue;
    const requiredKind = requiredKindByRole[shift.role];
    if (requiredKind === undefined) continue;
    const key = shift.role + "|" + shift.personId;
    if (seen.has(key)) continue;
    seen.add(key);
    const held = attestationsFor(roster, shift.personId).filter(
      (attestation) => attestation.kind === requiredKind,
    );
    if (held.length === 0) {
      gaps.push({
        role: shift.role,
        personId: shift.personId,
        person: shift.person,
        detail: "No " + requiredKind + " attestation on file.",
      });
      continue;
    }
    const usable = held.filter((attestation) => {
      const status = effectiveVerificationStatus(attestation, asOfIso);
      return status !== "expired" && status !== "rejected";
    });
    if (usable.length === 0) {
      gaps.push({
        role: shift.role,
        personId: shift.personId,
        person: shift.person,
        detail: "Every " + requiredKind + " attestation on file is expired or rejected.",
      });
    }
  }
  return gaps;
}

/** Which attestation kind a safety role is expected to assert. */
export const REQUIRED_ATTESTATION_BY_ROLE: Readonly<Partial<Record<RoleId, string>>> = {
  crowd_manager: "nfpa_crowd_manager",
  security: "guard_licence",
  medic: "first_aid_cpr",
};
