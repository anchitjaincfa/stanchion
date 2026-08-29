/**
 * Workforce domain types.
 *
 * These are deliberately wider than the frozen command payloads in
 * `src/contracts/commands.ts`. The payloads carry the minimum a command needs;
 * the projection a supervisor reads needs status, provenance and the paper trail
 * behind a replacement. `toStaffingPlanPayload` and `toCrewRosterPayload` in
 * `./commands.ts` narrow these back down to the frozen shapes.
 */
import type { RoleId } from "./reference";

/**
 * Shift lifecycle.
 *
 * planned -> confirmed -> on_site -> on_station -> released
 * with two non-covering terminal branches: `no_show` (called, did not arrive)
 * and `cancelled` (stood down before the day).
 *
 * The frozen event catalogue has no ShiftStatusChanged event. Routine progress
 * rides on a republished roster; the exceptional branches are recorded through
 * RecordStaffOverride, which already carries subject / priorState / newState /
 * reason / expectedEffect and requires a named authority.
 */
export type ShiftStatus =
  | "planned"
  | "confirmed"
  | "on_site"
  | "on_station"
  | "released"
  | "no_show"
  | "cancelled";

export const SHIFT_STATUSES: readonly ShiftStatus[] = [
  "planned",
  "confirmed",
  "on_site",
  "on_station",
  "released",
  "no_show",
  "cancelled",
];

/** Statuses in which a shift still counts towards coverage of its own window. */
export const COVERING_STATUSES: ReadonlySet<ShiftStatus> = new Set<ShiftStatus>([
  "planned",
  "confirmed",
  "on_site",
  "on_station",
  "released",
]);

export function isCovering(status: ShiftStatus): boolean {
  return COVERING_STATUSES.has(status);
}

export const STATUS_LABEL: Readonly<Record<ShiftStatus, string>> = {
  planned: "Planned",
  confirmed: "Confirmed",
  on_site: "On site",
  on_station: "On station",
  released: "Released",
  no_show: "No show",
  cancelled: "Cancelled",
};

export interface CrewShift {
  readonly id: string;
  readonly role: RoleId;
  readonly person: string;
  readonly personId: string;
  /** Half-open window: the shift covers [callTime, endTime). */
  readonly callTime: string;
  readonly endTime: string;
  readonly zoneId: string | null;
  readonly standby: boolean;
  readonly status: ShiftStatus;
  /** Set when a standby shift was promoted to cover a failed primary. */
  readonly backfilledForShiftId: string | null;
  readonly note?: string;
}

export interface StaffingRequirement {
  readonly id: string;
  readonly role: RoleId;
  /** Half-open window: the requirement applies over [fromHour, toHour). */
  readonly fromHour: string;
  readonly toHour: string;
  readonly count: number;
  readonly rationale: string;
}

/**
 * A certification a person has ASSERTED. Nothing in this product contacts an
 * issuing authority, so nothing here may be presented as verified unless a named
 * human recorded that they checked it.
 */
export type VerificationStatus =
  | "self_attested"
  | "document_on_file"
  | "checked_by_supervisor"
  | "expired"
  | "rejected";

export const VERIFICATION_DISCLOSURE: Readonly<Record<VerificationStatus, string>> = {
  self_attested:
    "Self-attested by the crew member. Not checked against the issuing authority.",
  document_on_file:
    "A document was supplied and filed. Its authenticity has not been checked with the issuer.",
  checked_by_supervisor:
    "A named supervisor recorded that they sighted the credential. Still not an issuer check.",
  expired: "Recorded expiry has passed as at the launch date.",
  rejected: "A named supervisor rejected this attestation.",
};

export type CertificationKind =
  | "nfpa_crowd_manager"
  | "guard_licence"
  | "first_aid_cpr"
  | "food_handler"
  | "other";

export interface CertificationAttestation {
  readonly id: string;
  readonly personId: string;
  readonly kind: CertificationKind;
  readonly label: string;
  /** The identifier exactly as the crew member typed it. Never validated. */
  readonly assertedIdentifier: string | null;
  readonly jurisdiction: string | null;
  readonly verificationStatus: VerificationStatus;
  readonly verifiedBy: string | null;
  readonly verifiedAt: string | null;
  readonly expiresAt: string | null;
  readonly note?: string;
}

/**
 * A replacement, not an edit. Who failed, who took the shift, when, and which
 * named person approved it. Overwriting the name in the roster would destroy the
 * only record that the launch ran short-handed for a period.
 */
export interface BackfillRecord {
  readonly id: string;
  readonly replacedShiftId: string;
  readonly standbyShiftId: string;
  readonly role: RoleId;
  readonly replacedPerson: string;
  readonly standbyPerson: string;
  readonly reason: string;
  readonly approvedBy: string;
  readonly approvedAt: string;
  /** Recorded launch sequence once the command committed. Null while staged. */
  readonly recordedAtSeq: number | null;
}

/**
 * The security headcount a NAMED HUMAN decided on, alongside the guidance range
 * it was chosen from. The product never derives this number; it records it.
 */
export interface SecuritySignOff {
  readonly riskBand: string;
  readonly basisAttendees: number;
  readonly basisNote: string;
  readonly guardsSignedOff: number;
  readonly signedOffBy: string;
  readonly signedOffRole: string;
  readonly signedOffAt: string;
  readonly rationale: string;
}

export interface CrewRoster {
  readonly shifts: readonly CrewShift[];
  readonly attestations: readonly CertificationAttestation[];
  readonly backfills: readonly BackfillRecord[];
}

export type ReadinessGateKind =
  | "manual"
  | "staffing_coverage"
  | "blocking_risks";

export interface ReadinessGateSpec {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly blocking: boolean;
  readonly owner: string;
  readonly evidence: string | null;
  /** Ids of gates that must be satisfied first. */
  readonly blockedBy: readonly string[];
  readonly kind: ReadinessGateKind;
  /**
   * What the gate owner asserted. Only consulted for `manual` gates: the derived
   * gates are computed from the risk register and the coverage grid, and a tick
   * cannot turn them green.
   */
  readonly ownerAsserted: boolean;
  readonly assertedBy: string | null;
  readonly assertedAt: string | null;
}

export type RunOfShowPhase = "build" | "brief" | "doors" | "run" | "close" | "strike";

export const RUN_OF_SHOW_PHASE_LABEL: Readonly<Record<RunOfShowPhase, string>> = {
  build: "Build",
  brief: "Brief",
  doors: "Doors",
  run: "Run",
  close: "Close",
  strike: "Strike",
};

export interface RunOfShowItem {
  readonly id: string;
  readonly plannedAt: string;
  readonly durationMin: number;
  readonly label: string;
  readonly detail: string;
  readonly owner: string;
  readonly ownerRole: RoleId | "event_lead" | "client" | "venue";
  readonly zoneId: string | null;
  readonly dependsOn: readonly string[];
  readonly phase: RunOfShowPhase;
  /** Recorded on the day. Null until someone records it. Never inferred. */
  readonly actualAt: string | null;
  readonly actualRecordedBy: string | null;
  readonly actualRecordedAtSeq: number | null;
}
