/**
 * The deterministic workforce fixture for the Cinder x Rook LA flagship drop.
 *
 * Every instant is a literal. There is no clock read and no random value here,
 * so the staffing grid, the readiness verdict and the run of show render
 * identically on every build.
 *
 * The risk rows below are a COPY of the subset of the planning workstream's
 * published register that readiness consumes. Readiness cannot be concluded from
 * workforce data alone; when the real projection is wired, this constant is the
 * seam that gets replaced.
 */
import type { Metric } from "../../kernel/ports/provenance";
import { measured } from "../../kernel/ports/provenance";
import type { RiskRow } from "../../contracts/commands";
import type {
  CertificationAttestation,
  CrewRoster,
  CrewShift,
  ReadinessGateSpec,
  RunOfShowItem,
  SecuritySignOff,
  StaffingRequirement,
} from "./model";
import type { CoverageResult, CostRollUp, GuardRange } from "./staffing";
import { buildCoverage, buildCostRollUp, crowdManagerRequirement, securityGuidanceRange } from "./staffing";
import type { ReadinessEvaluation } from "./readiness";
import { evaluateReadiness } from "./readiness";

export const LAUNCH_ID = "cinder-rook-la";
export const LAUNCH_NAME = "Cinder x Rook - LA flagship drop";
export const LAUNCH_VENUE = "Rook LA flagship, 8221 Melrose Ave";
export const LAUNCH_DAY = "2026-09-19";
/** Los Angeles, September: UTC-7. Fixed so labels never depend on a host timezone. */
export const LAUNCH_OFFSET_MINUTES = -420;
/** The instant certification expiry is judged against. Doors, not "now". */
export const LAUNCH_AS_OF = "2026-09-19T10:00-07:00";

function at(hhmm: string): string {
  return LAUNCH_DAY + "T" + hhmm + "-07:00";
}

// ---------------------------------------------------------------------------
// Bases for the two guidance figures
// ---------------------------------------------------------------------------

/**
 * Occupant load is people present AT ONCE. The 684 cumulative arrivals forecast
 * for the day is a different quantity and must never be fed to the NFPA ratio.
 */
export const OCCUPANT_LOAD: Metric<number> = measured(520, "ESTIMATE", {
  source: "Planning brief: peak simultaneous occupancy, indoor sales floor plus entry vestibule",
  caveat:
    "Planning estimate pending the published zone graph. NFPA counts occupant load, not the 684 cumulative arrivals forecast for the day.",
});

export const SECURITY_RISK_BAND = "high";
export const SECURITY_BASIS_ATTENDEES = 400;

export const SECURITY_SIGN_OFF: SecuritySignOff = {
  riskBand: SECURITY_RISK_BAND,
  basisAttendees: SECURITY_BASIS_ATTENDEES,
  basisNote:
    "Peak simultaneous attendance: 340 in the managed queue plus 60 on the sales floor. Cumulative arrivals for the day are forecast at 684 and are not the basis for this ratio.",
  guardsSignedOff: 10,
  signedOffBy: "R. Okonkwo",
  signedOffRole: "Safety Officer",
  signedOffAt: "2026-09-15T14:20-07:00",
  rationale:
    "Guidance for the high band at a 400 peak gives 8 to 16. Ten licensed guards, weighted to the street line and switchback, plus two off-duty LAPD officers on the street under a separate contract. This is a judgement, not a formal risk assessment.",
};

// ---------------------------------------------------------------------------
// The published plan
// ---------------------------------------------------------------------------

export const REQUIREMENTS: readonly StaffingRequirement[] = [
  {
    id: "req-cm",
    role: "crowd_manager",
    fromHour: at("08:00"),
    toHour: at("20:00"),
    count: 3,
    rationale: "NFPA 101 ratio applied to the published occupant load of 520.",
  },
  {
    id: "req-sec",
    role: "security",
    fromHour: at("07:00"),
    toHour: at("20:00"),
    count: 10,
    rationale: "Headcount signed off by the Safety Officer from the guidance range.",
  },
  {
    id: "req-med",
    role: "medic",
    fromHour: at("09:00"),
    toHour: at("20:00"),
    count: 1,
    rationale: "One medic on site from an hour before doors until the floor is clear.",
  },
  {
    id: "req-lc",
    role: "line_captain",
    fromHour: at("07:00"),
    toHour: at("20:00"),
    count: 2,
    rationale: "One captain on the street line, one inside from build through strike.",
  },
  {
    id: "req-ci",
    role: "check_in",
    fromHour: at("09:00"),
    toHour: at("19:00"),
    count: 4,
    rationale: "Four scan positions to hold the planned entry throughput.",
  },
  {
    id: "req-gr",
    role: "greeter",
    fromHour: at("09:00"),
    toHour: at("19:00"),
    count: 2,
    rationale: "Queue head and door.",
  },
  {
    id: "req-ba",
    role: "brand_ambassador",
    fromHour: at("10:00"),
    toHour: at("19:00"),
    count: 3,
    rationale: "Brand engagement on the floor while doors are open. Not a safety role.",
  },
  {
    id: "req-run",
    role: "runner",
    fromHour: at("09:00"),
    toHour: at("19:00"),
    count: 2,
    rationale: "Stock and comms runners between the stockroom and the floor.",
  },
  {
    id: "req-media",
    role: "media",
    fromHour: at("10:00"),
    toHour: at("16:00"),
    count: 2,
    rationale: "Capture window agreed with the brand.",
  },
];

const SHIFTS: readonly CrewShift[] = [
  // Crowd managers - NFPA safety role
  { id: "cm-01", role: "crowd_manager", person: "Alina Reyes", personId: "p-01", callTime: at("08:00"), endTime: at("20:00"), zoneId: "Z-ENTRY", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "cm-02", role: "crowd_manager", person: "Marcus Bell", personId: "p-02", callTime: at("08:00"), endTime: at("20:00"), zoneId: "Z-FLOOR", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "cm-03", role: "crowd_manager", person: "Tavi Nakamura", personId: "p-03", callTime: at("08:00"), endTime: at("20:00"), zoneId: "Z-QUEUE", standby: false, status: "confirmed", backfilledForShiftId: null },
  { id: "cm-sb-01", role: "crowd_manager", person: "Elena Voss", personId: "p-32", callTime: at("08:00"), endTime: at("20:00"), zoneId: null, standby: true, status: "confirmed", backfilledForShiftId: null },

  // Security - licensed guards, industry-practice ratio, human sign-off
  { id: "sec-01", role: "security", person: "Ruben Ortiz", personId: "p-04", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-STREET", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "sec-02", role: "security", person: "Kelis Mwangi", personId: "p-05", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-ENTRY", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "sec-03", role: "security", person: "Frank Duval", personId: "p-06", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-QUEUE", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "sec-04", role: "security", person: "Nia Petrov", personId: "p-07", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-QUEUE", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "sec-05", role: "security", person: "Omar Haddad", personId: "p-08", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-FLOOR", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "sec-06", role: "security", person: "Bea Lindqvist", personId: "p-09", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-EXIT", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "sec-07", role: "security", person: "Dana Whitfield", personId: "p-10", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-QUEUE", standby: false, status: "no_show", backfilledForShiftId: null, note: "[confirmed to no_show by S. Marchetti: unreachable at call time, 07:20]" },
  { id: "sec-08", role: "security", person: "Tomas Reyner", personId: "p-11", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-STREET", standby: false, status: "confirmed", backfilledForShiftId: null },
  { id: "sec-09", role: "security", person: "Grace Anyanwu", personId: "p-12", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-ENTRY", standby: false, status: "confirmed", backfilledForShiftId: null },
  { id: "sec-10", role: "security", person: "Ilya Sokolov", personId: "p-13", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-FLOOR", standby: false, status: "confirmed", backfilledForShiftId: null },
  { id: "sec-sb-01", role: "security", person: "Priyanka Bose", personId: "p-14", callTime: at("07:00"), endTime: at("20:00"), zoneId: null, standby: true, status: "confirmed", backfilledForShiftId: null },

  // Medic
  { id: "med-01", role: "medic", person: "Hana Okafor", personId: "p-15", callTime: at("09:00"), endTime: at("20:00"), zoneId: "Z-ENTRY", standby: false, status: "confirmed", backfilledForShiftId: null },

  // Line captains
  { id: "lc-01", role: "line_captain", person: "Jordan Amari", personId: "p-16", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-QUEUE", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "lc-02", role: "line_captain", person: "Soraya Khan", personId: "p-17", callTime: at("07:00"), endTime: at("20:00"), zoneId: "Z-FLOOR", standby: false, status: "on_station", backfilledForShiftId: null },

  // Check-in. ci-01 and ci-02 are the same person back to back at 14:00: a
  // handover, not a double booking. Half-open intervals are what make that true.
  { id: "ci-01", role: "check_in", person: "Jordan Ellis", personId: "p-18", callTime: at("09:00"), endTime: at("14:00"), zoneId: "Z-ENTRY", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "ci-02", role: "check_in", person: "Jordan Ellis", personId: "p-18", callTime: at("14:00"), endTime: at("19:00"), zoneId: "Z-ENTRY", standby: false, status: "planned", backfilledForShiftId: null },
  { id: "ci-03", role: "check_in", person: "Mina Cortez", personId: "p-19", callTime: at("09:00"), endTime: at("19:00"), zoneId: "Z-ENTRY", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "ci-04", role: "check_in", person: "Leo Fontaine", personId: "p-20", callTime: at("09:00"), endTime: at("19:00"), zoneId: "Z-ENTRY", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "ci-05", role: "check_in", person: "Yusuf Demir", personId: "p-21", callTime: at("09:00"), endTime: at("19:00"), zoneId: "Z-ENTRY", standby: false, status: "confirmed", backfilledForShiftId: null },
  { id: "ci-sb-01", role: "check_in", person: "Marta Oyelaran", personId: "p-30", callTime: at("09:00"), endTime: at("19:00"), zoneId: null, standby: true, status: "confirmed", backfilledForShiftId: null },

  // Greeters
  { id: "gr-01", role: "greeter", person: "Camille Nsengi", personId: "p-22", callTime: at("09:00"), endTime: at("19:00"), zoneId: "Z-QUEUE", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "gr-02", role: "greeter", person: "Theo Almeida", personId: "p-23", callTime: at("09:00"), endTime: at("19:00"), zoneId: "Z-ENTRY", standby: false, status: "on_station", backfilledForShiftId: null },

  // Brand ambassadors. ba-01 and md-01 are the same person at the same time:
  // both roles read as covered, and only the conflict check catches it.
  { id: "ba-01", role: "brand_ambassador", person: "Priya Raman", personId: "p-24", callTime: at("10:00"), endTime: at("19:00"), zoneId: "Z-FLOOR", standby: false, status: "confirmed", backfilledForShiftId: null },
  { id: "ba-02", role: "brand_ambassador", person: "Noor Farouk", personId: "p-25", callTime: at("10:00"), endTime: at("19:00"), zoneId: "Z-FLOOR", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "ba-03", role: "brand_ambassador", person: "Diego Salas", personId: "p-26", callTime: at("10:00"), endTime: at("19:00"), zoneId: "Z-FLOOR", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "ba-sb-01", role: "brand_ambassador", person: "Kwame Boateng", personId: "p-31", callTime: at("10:00"), endTime: at("19:00"), zoneId: null, standby: true, status: "planned", backfilledForShiftId: null },

  // Runners
  { id: "rn-01", role: "runner", person: "Bo Achebe", personId: "p-28", callTime: at("09:00"), endTime: at("19:00"), zoneId: "Z-FLOOR", standby: false, status: "on_station", backfilledForShiftId: null },
  { id: "rn-02", role: "runner", person: "Ines Duarte", personId: "p-29", callTime: at("09:00"), endTime: at("19:00"), zoneId: "Z-FLOOR", standby: false, status: "on_station", backfilledForShiftId: null },

  // Media
  { id: "md-01", role: "media", person: "Priya Raman", personId: "p-24", callTime: at("10:00"), endTime: at("16:00"), zoneId: "Z-MEDIA", standby: false, status: "confirmed", backfilledForShiftId: null },
  { id: "md-02", role: "media", person: "Sasha Vine", personId: "p-27", callTime: at("10:00"), endTime: at("16:00"), zoneId: "Z-MEDIA", standby: false, status: "confirmed", backfilledForShiftId: null },
];

/**
 * Attestations are ASSERTED, not verified. Nothing in this product contacts a
 * licensing authority, so the strongest status available is that a named
 * supervisor recorded sighting the credential.
 */
const ATTESTATIONS: readonly CertificationAttestation[] = [
  { id: "att-01", personId: "p-01", kind: "nfpa_crowd_manager", label: "NFPA 101 crowd manager training", assertedIdentifier: "CM-2025-11884", jurisdiction: null, verificationStatus: "checked_by_supervisor", verifiedBy: "S. Marchetti (Event Lead)", verifiedAt: "2026-09-10T11:05-07:00", expiresAt: "2027-04-30T00:00-07:00" },
  { id: "att-02", personId: "p-02", kind: "nfpa_crowd_manager", label: "NFPA 101 crowd manager training", assertedIdentifier: "CM-2024-40921", jurisdiction: null, verificationStatus: "document_on_file", verifiedBy: null, verifiedAt: null, expiresAt: "2026-09-26T00:00-07:00", note: "Expires seven days after the drop. Fine for this launch, not for the next one." },
  { id: "att-03", personId: "p-03", kind: "nfpa_crowd_manager", label: "NFPA 101 crowd manager training", assertedIdentifier: null, jurisdiction: null, verificationStatus: "self_attested", verifiedBy: null, verifiedAt: null, expiresAt: null, note: "Typed into the onboarding form. No document supplied." },
  { id: "att-04", personId: "p-32", kind: "nfpa_crowd_manager", label: "NFPA 101 crowd manager training", assertedIdentifier: "CM-2025-30117", jurisdiction: null, verificationStatus: "document_on_file", verifiedBy: null, verifiedAt: null, expiresAt: "2027-08-14T00:00-07:00" },
  { id: "att-05", personId: "p-04", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-4419862", jurisdiction: "CA", verificationStatus: "checked_by_supervisor", verifiedBy: "R. Okonkwo (Safety Officer)", verifiedAt: "2026-09-12T09:40-07:00", expiresAt: "2027-02-14T00:00-08:00" },
  { id: "att-06", personId: "p-05", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-3901744", jurisdiction: "CA", verificationStatus: "document_on_file", verifiedBy: null, verifiedAt: null, expiresAt: "2026-11-30T00:00-08:00" },
  { id: "att-07", personId: "p-06", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-4102266", jurisdiction: "CA", verificationStatus: "self_attested", verifiedBy: null, verifiedAt: null, expiresAt: "2026-12-31T00:00-08:00" },
  { id: "att-08", personId: "p-07", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-3388105", jurisdiction: "CA", verificationStatus: "document_on_file", verifiedBy: null, verifiedAt: null, expiresAt: "2026-08-31T00:00-07:00", note: "Recorded expiry is before the launch date." },
  { id: "att-09", personId: "p-08", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-4520019", jurisdiction: "CA", verificationStatus: "document_on_file", verifiedBy: null, verifiedAt: null, expiresAt: "2027-05-05T00:00-07:00" },
  { id: "att-10", personId: "p-09", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: null, jurisdiction: "CA", verificationStatus: "self_attested", verifiedBy: null, verifiedAt: null, expiresAt: null },
  { id: "att-11", personId: "p-10", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-4277318", jurisdiction: "CA", verificationStatus: "document_on_file", verifiedBy: null, verifiedAt: null, expiresAt: "2027-01-20T00:00-08:00" },
  { id: "att-12", personId: "p-11", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-4650903", jurisdiction: "CA", verificationStatus: "document_on_file", verifiedBy: null, verifiedAt: null, expiresAt: "2027-03-03T00:00-08:00" },
  { id: "att-13", personId: "p-13", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-4711220", jurisdiction: "CA", verificationStatus: "self_attested", verifiedBy: null, verifiedAt: null, expiresAt: "2026-10-11T00:00-07:00" },
  { id: "att-14", personId: "p-14", kind: "guard_licence", label: "BSIS Guard Card", assertedIdentifier: "G-4808551", jurisdiction: "CA", verificationStatus: "document_on_file", verifiedBy: null, verifiedAt: null, expiresAt: "2027-06-01T00:00-07:00" },
  { id: "att-15", personId: "p-15", kind: "first_aid_cpr", label: "First aid and CPR", assertedIdentifier: "AHA-BLS-771204", jurisdiction: null, verificationStatus: "checked_by_supervisor", verifiedBy: "S. Marchetti (Event Lead)", verifiedAt: "2026-09-10T11:12-07:00", expiresAt: "2027-07-01T00:00-07:00" },
];

export const ROSTER: CrewRoster = {
  shifts: SHIFTS,
  attestations: ATTESTATIONS,
  backfills: [],
};

// ---------------------------------------------------------------------------
// Risk register subset consumed by readiness (published by the planning workstream)
// ---------------------------------------------------------------------------

export const RISK_ROWS: readonly RiskRow[] = [
  {
    id: "RK-01",
    mode: "normal",
    phase: "ingress",
    influence: "design",
    hazard:
      "The switchback narrows to roughly 34 inches at the column line, below the 36-inch clear-width default the layout was drawn to.",
    evidence: "Site walk photographs 2026-09-12, frames 14-19.",
    severity: 4,
    likelihood: 3,
    mitigation:
      "Reposition the barrier run one bay east and re-measure before doors. Venue Ops to confirm in writing.",
    owner: "Site Lead",
    residual: "high",
    blocksReadiness: true,
  },
  {
    id: "RK-02",
    mode: "normal",
    phase: "ingress",
    influence: "information",
    hazard: "Queue head cannot see the holding-position signage from beyond the second switchback.",
    evidence: "Site walk 2026-09-12.",
    severity: 2,
    likelihood: 4,
    mitigation: "Second A-frame at the third bay plus a greeter with a handheld sign.",
    owner: "Brand Lead",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "RK-03",
    mode: "emergency",
    phase: "egress",
    influence: "management",
    hazard: "Crowd managers have not walked the secondary egress route with venue security.",
    evidence: null === null ? "Brief plan 2026-09-14." : "",
    severity: 4,
    likelihood: 2,
    mitigation: "Joint walk in the 07:30 brief; crowd managers sign the egress annex.",
    owner: "Safety Officer",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "RK-04",
    mode: "normal",
    phase: "circulation",
    influence: "management",
    hazard: "Runner route crosses the fitting queue during peak.",
    evidence: "Layout review 2026-09-11.",
    severity: 2,
    likelihood: 3,
    mitigation: "Runners routed behind the stock wall once the floor exceeds 40 present.",
    owner: "Line Captain",
    residual: "low",
    blocksReadiness: false,
  },
  {
    id: "RK-05",
    mode: "emergency",
    phase: "egress",
    influence: "design",
    hazard: "Media pen partially obstructs the north exit sightline.",
    evidence: "Site walk 2026-09-12.",
    severity: 3,
    likelihood: 2,
    mitigation: "Pen shortened by one panel; exit signage raised.",
    owner: "Site Lead",
    residual: "medium",
    blocksReadiness: false,
  },
];

// ---------------------------------------------------------------------------
// Readiness gates
// ---------------------------------------------------------------------------

export const GATES: readonly ReadinessGateSpec[] = [
  { id: "g-site-walk", label: "Site walk complete", detail: "Full walk of queue, entry, floor and both egress routes with the venue.", blocking: true, owner: "Site Lead", evidence: "Walk sheet 2026-09-12, 24 photographs attached.", blockedBy: [], kind: "manual", ownerAsserted: true, assertedBy: "D. Ferreira", assertedAt: "2026-09-12T16:40-07:00" },
  { id: "g-layout-approved", label: "Layout approved", detail: "Published zone graph signed by venue operations.", blocking: true, owner: "Venue Ops", evidence: "Countersigned layout rev C.", blockedBy: ["g-site-walk"], kind: "manual", ownerAsserted: true, assertedBy: "M. Alvarez", assertedAt: "2026-09-13T10:02-07:00" },
  { id: "g-permits-filed", label: "Permits filed", detail: "Temporary use and street-line permissions filed with the city.", blocking: true, owner: "Compliance", evidence: "Filing receipts LA-TU-26-8841, LA-SL-26-2207.", blockedBy: [], kind: "manual", ownerAsserted: true, assertedBy: "P. Nightingale", assertedAt: "2026-09-09T13:15-07:00" },
  { id: "g-blocking-risks", label: "Blocking risks cleared", detail: "No row on the published DIM-ICE register is still flagged as blocking readiness.", blocking: true, owner: "Safety Officer", evidence: "Risk register rev 4.", blockedBy: [], kind: "blocking_risks", ownerAsserted: false, assertedBy: null, assertedAt: null },
  { id: "g-staffing-coverage", label: "Staffing coverage met", detail: "Every required role is covered for every hour of the published plan.", blocking: true, owner: "Crew Lead", evidence: "Coverage grid, this launch.", blockedBy: [], kind: "staffing_coverage", ownerAsserted: false, assertedBy: null, assertedAt: null },
  { id: "g-security-briefed", label: "Security briefed", detail: "Guards briefed on the access plan, the egress annex and the escalation chain.", blocking: true, owner: "Security Supervisor", evidence: "Brief sheet, signatures pending.", blockedBy: ["g-staffing-coverage", "g-blocking-risks"], kind: "manual", ownerAsserted: true, assertedBy: "R. Okonkwo", assertedAt: "2026-09-19T07:45-07:00" },
  { id: "g-radios-tested", label: "Radios tested", detail: "All channels tested from the street line, the floor and the stockroom.", blocking: true, owner: "Comms Lead", evidence: "Radio check log, 14 handsets.", blockedBy: [], kind: "manual", ownerAsserted: true, assertedBy: "T. Ibrahim", assertedAt: "2026-09-19T07:20-07:00" },
  { id: "g-signage-placed", label: "Signage placed", detail: "Public rules, queue markers and capacity notices in position.", blocking: false, owner: "Brand Lead", evidence: null, blockedBy: [], kind: "manual", ownerAsserted: false, assertedBy: null, assertedAt: null },
  { id: "g-deliveries", label: "Deliveries confirmed", detail: "Product, barrier hire and hospitality confirmed on the dock schedule.", blocking: true, owner: "Logistics", evidence: "Dock schedule 2026-09-18.", blockedBy: [], kind: "manual", ownerAsserted: true, assertedBy: "H. Vargas", assertedAt: "2026-09-18T18:05-07:00" },
  { id: "g-call-sheets", label: "Call sheets distributed", detail: "Every confirmed crew member has the call sheet and the run of show.", blocking: true, owner: "Crew Lead", evidence: null, blockedBy: ["g-staffing-coverage"], kind: "manual", ownerAsserted: false, assertedBy: null, assertedAt: null },
];

// ---------------------------------------------------------------------------
// Run of show
// ---------------------------------------------------------------------------

export const RUN_OF_SHOW: readonly RunOfShowItem[] = [
  { id: "ros-01", plannedAt: at("05:30"), durationMin: 60, label: "Barrier delivery and offload", detail: "Street-line barrier, 42 units. Dock bay 2.", owner: "H. Vargas", ownerRole: "venue", zoneId: "Z-STREET", dependsOn: [], phase: "build", actualAt: at("05:48"), actualRecordedBy: "H. Vargas", actualRecordedAtSeq: 12 },
  { id: "ros-02", plannedAt: at("06:30"), durationMin: 60, label: "Queue build and measure", detail: "Switchback set to layout rev C, clear width measured at every bay.", owner: "D. Ferreira", ownerRole: "line_captain", zoneId: "Z-QUEUE", dependsOn: ["ros-01"], phase: "build", actualAt: at("06:55"), actualRecordedBy: "D. Ferreira", actualRecordedAtSeq: 31 },
  { id: "ros-03", plannedAt: at("07:00"), durationMin: 15, label: "Security call time", detail: "Ten guards plus one standby. Licences sighted at sign-in.", owner: "R. Okonkwo", ownerRole: "security", zoneId: "Z-ENTRY", dependsOn: [], phase: "brief", actualAt: at("07:06"), actualRecordedBy: "R. Okonkwo", actualRecordedAtSeq: 38, },
  { id: "ros-04", plannedAt: at("07:30"), durationMin: 30, label: "All-crew brief", detail: "Escalation chain, egress annex, policy version and the public rules.", owner: "S. Marchetti", ownerRole: "event_lead", zoneId: "Z-FLOOR", dependsOn: ["ros-03"], phase: "brief", actualAt: at("07:34"), actualRecordedBy: "S. Marchetti", actualRecordedAtSeq: 44 },
  { id: "ros-05", plannedAt: at("08:00"), durationMin: 20, label: "Crowd manager positions and egress walk", detail: "Three crowd managers walk both egress routes with venue security.", owner: "A. Reyes", ownerRole: "crowd_manager", zoneId: "Z-FLOOR", dependsOn: ["ros-04"], phase: "brief", actualAt: at("08:12"), actualRecordedBy: "A. Reyes", actualRecordedAtSeq: 57 },
  { id: "ros-06", plannedAt: at("08:30"), durationMin: 20, label: "Radio check, all channels", detail: "Street, queue, floor, stock. Fourteen handsets.", owner: "T. Ibrahim", ownerRole: "runner", zoneId: null, dependsOn: ["ros-04"], phase: "brief", actualAt: at("08:31"), actualRecordedBy: "T. Ibrahim", actualRecordedAtSeq: 63 },
  { id: "ros-07", plannedAt: at("09:00"), durationMin: 30, label: "Check-in stations live", detail: "Four scan positions, offline token blocks loaded.", owner: "J. Ellis", ownerRole: "check_in", zoneId: "Z-ENTRY", dependsOn: ["ros-06"], phase: "build", actualAt: at("09:04"), actualRecordedBy: "J. Ellis", actualRecordedAtSeq: 78 },
  { id: "ros-08", plannedAt: at("09:30"), durationMin: 15, label: "Go / no-go", detail: "Readiness gates reviewed. Event lead decides. Not a system verdict.", owner: "S. Marchetti", ownerRole: "event_lead", zoneId: null, dependsOn: ["ros-05", "ros-07"], phase: "brief", actualAt: at("09:41"), actualRecordedBy: "S. Marchetti", actualRecordedAtSeq: 92 },
  { id: "ros-09", plannedAt: at("10:00"), durationMin: 5, label: "Doors", detail: "First party admitted. Counters start.", owner: "S. Marchetti", ownerRole: "event_lead", zoneId: "Z-ENTRY", dependsOn: ["ros-08"], phase: "doors", actualAt: at("10:07"), actualRecordedBy: "S. Marchetti", actualRecordedAtSeq: 104 },
  { id: "ros-10", plannedAt: at("10:30"), durationMin: 30, label: "Media capture window opens", detail: "Two capture crew, media pen only. Consent state recorded per item.", owner: "S. Vine", ownerRole: "media", zoneId: "Z-MEDIA", dependsOn: ["ros-09"], phase: "run", actualAt: at("10:33"), actualRecordedBy: "S. Vine", actualRecordedAtSeq: 118 },
  { id: "ros-11", plannedAt: at("11:00"), durationMin: 15, label: "First density read", detail: "Manual count at the queue head and the floor. Recorded, not estimated.", owner: "M. Bell", ownerRole: "crowd_manager", zoneId: "Z-FLOOR", dependsOn: ["ros-09"], phase: "run", actualAt: at("11:02"), actualRecordedBy: "M. Bell", actualRecordedAtSeq: 141 },
  { id: "ros-12", plannedAt: at("12:00"), durationMin: 60, label: "Break rotation, wave one", detail: "Line captain rotates check-in and greeters through breaks, one at a time.", owner: "J. Amari", ownerRole: "line_captain", zoneId: null, dependsOn: ["ros-09"], phase: "run", actualAt: null, actualRecordedBy: null, actualRecordedAtSeq: null },
  { id: "ros-13", plannedAt: at("14:00"), durationMin: 10, label: "Check-in handover", detail: "Jordan Ellis hands the scan position over at the top of the hour.", owner: "J. Ellis", ownerRole: "check_in", zoneId: "Z-ENTRY", dependsOn: ["ros-12"], phase: "run", actualAt: null, actualRecordedBy: null, actualRecordedAtSeq: null },
  { id: "ros-14", plannedAt: at("16:00"), durationMin: 10, label: "Media window closes", detail: "Capture crew released. Consent register reconciled.", owner: "S. Vine", ownerRole: "media", zoneId: "Z-MEDIA", dependsOn: ["ros-10"], phase: "run", actualAt: null, actualRecordedBy: null, actualRecordedAtSeq: null },
  { id: "ros-15", plannedAt: at("18:00"), durationMin: 30, label: "Cutoff review", detail: "Event lead reviews the contiguous firm frontier before the last hour.", owner: "S. Marchetti", ownerRole: "event_lead", zoneId: null, dependsOn: ["ros-09"], phase: "run", actualAt: null, actualRecordedBy: null, actualRecordedAtSeq: null },
  { id: "ros-16", plannedAt: at("19:00"), durationMin: 30, label: "Queue closed, floor drains", detail: "No further admissions. Remaining parties served.", owner: "J. Amari", ownerRole: "line_captain", zoneId: "Z-QUEUE", dependsOn: ["ros-15"], phase: "close", actualAt: null, actualRecordedBy: null, actualRecordedAtSeq: null },
  { id: "ros-17", plannedAt: at("19:30"), durationMin: 30, label: "Floor clear and crew debrief", detail: "Incident log reviewed with crowd managers before release.", owner: "S. Marchetti", ownerRole: "event_lead", zoneId: "Z-FLOOR", dependsOn: ["ros-16"], phase: "close", actualAt: null, actualRecordedBy: null, actualRecordedAtSeq: null },
  { id: "ros-18", plannedAt: at("20:00"), durationMin: 90, label: "Strike and barrier collection", detail: "Crew released as each area clears. Barrier collected from the street line.", owner: "H. Vargas", ownerRole: "venue", zoneId: "Z-STREET", dependsOn: ["ros-17"], phase: "strike", actualAt: null, actualRecordedBy: null, actualRecordedAtSeq: null },
];

// ---------------------------------------------------------------------------
// Composed view
// ---------------------------------------------------------------------------

export interface WorkforceView {
  readonly launchId: string;
  readonly launchName: string;
  readonly venue: string;
  readonly day: string;
  readonly offsetMinutes: number;
  readonly asOf: string;
  readonly requirements: readonly StaffingRequirement[];
  readonly roster: CrewRoster;
  readonly coverage: CoverageResult;
  readonly cost: CostRollUp;
  readonly occupantLoad: Metric<number>;
  readonly crowdManagers: Metric<number>;
  readonly securityRange: Metric<GuardRange>;
  readonly securitySignOff: SecuritySignOff;
  readonly riskRows: readonly RiskRow[];
  readonly readiness: ReadinessEvaluation;
  readonly runOfShow: readonly RunOfShowItem[];
}

/**
 * Pure. Same inputs, same output, every render. When the real projection reader
 * is available this is the one function that changes.
 */
export function buildWorkforceView(roster: CrewRoster = ROSTER): WorkforceView {
  const coverage = buildCoverage({
    requirements: REQUIREMENTS,
    shifts: roster.shifts,
    offsetMinutes: LAUNCH_OFFSET_MINUTES,
  });
  const readiness = evaluateReadiness({ gates: GATES, coverage, riskRows: RISK_ROWS });
  return {
    launchId: LAUNCH_ID,
    launchName: LAUNCH_NAME,
    venue: LAUNCH_VENUE,
    day: LAUNCH_DAY,
    offsetMinutes: LAUNCH_OFFSET_MINUTES,
    asOf: LAUNCH_AS_OF,
    requirements: REQUIREMENTS,
    roster,
    coverage,
    cost: buildCostRollUp(roster.shifts),
    occupantLoad: OCCUPANT_LOAD,
    crowdManagers: crowdManagerRequirement(OCCUPANT_LOAD),
    securityRange: securityGuidanceRange(SECURITY_RISK_BAND, SECURITY_BASIS_ATTENDEES),
    securitySignOff: SECURITY_SIGN_OFF,
    riskRows: RISK_ROWS,
    readiness,
    runOfShow: RUN_OF_SHOW,
  };
}
