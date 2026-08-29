/**
 * What the demo claims, written out as literals.
 *
 * These are transcribed from the brief, not computed from the fixture. That is
 * the point: if someone edits an event payload and the marker state moves, the
 * conformance test fails rather than the demo quietly starting to say something
 * else. Two independent statements of the same facts, and they have to agree.
 */
import type { GuestPassState, RequiredActionKind, ZoneState } from "../contracts/events";
import { GUEST_NO_PROMISE_CODE, MARKER_SEQS, type MarkerName } from "./constants";

export interface GoldenMarker {
  readonly name: MarkerName;
  readonly seq: number;
  readonly headline: string;
  readonly narrative: string;
  readonly zoneState: ZoneState;
  readonly checkedIn: number;
  readonly inventory: {
    readonly expected: number;
    readonly expectedUnreceived: number;
    readonly saleable: number;
    readonly reserved: number;
    readonly withdrawn: number;
  };
  readonly contiguousFirmThrough: string | null;
  readonly firmExceptions: readonly string[];
  readonly atRiskFirst: string | null;
  readonly atRiskLast: string | null;
  readonly atRiskCount: number;
  readonly inventoryUncertain: boolean;
  readonly policyVersion: number;
  readonly stationScriptVersion: number;
  readonly openRequiredActions: readonly RequiredActionKind[];
  readonly incidentsS3: number;
  readonly openIncidents: number;
  readonly cutoffThrough: string | null;
  readonly cutoffApprovedBy: string | null;
  readonly cutoffAuthority: string | null;
  readonly comms: {
    readonly deliveryConfirmed: "unavailable";
    readonly failed: number;
    readonly manualAnnouncementsObserved: number;
    readonly staffAcknowledgements: number;
  };
  readonly noPromisePassState: GuestPassState;
  readonly frozenReportVersions: number;
}

const BASELINE: GoldenMarker = {
  name: "baseline",
  seq: MARKER_SEQS.baseline,
  headline: "Open baseline",
  narrative:
    "Doors are open, 684 people are in the line, and 340 of them hold a promise backed by a unit that is physically on the floor. 34 units the brand said it would send never arrived and back nothing. One S3 incident opened and closed.",
  zoneState: "open",
  checkedIn: 684,
  inventory: { expected: 420, expectedUnreceived: 34, saleable: 46, reserved: 340, withdrawn: 0 },
  contiguousFirmThrough: "CR-0340",
  firmExceptions: [],
  atRiskFirst: null,
  atRiskLast: null,
  atRiskCount: 0,
  inventoryUncertain: false,
  policyVersion: 1,
  stationScriptVersion: 1,
  openRequiredActions: [],
  incidentsS3: 1,
  openIncidents: 0,
  cutoffThrough: null,
  cutoffApprovedBy: null,
  cutoffAuthority: null,
  comms: {
    deliveryConfirmed: "unavailable",
    failed: 0,
    manualAnnouncementsObserved: 0,
    staffAcknowledgements: 0,
  },
  noPromisePassState: "waiting_no_promise",
  frozenReportVersions: 0,
};

const CRISIS: GoldenMarker = {
  name: "crisis",
  seq: MARKER_SEQS.crisis,
  headline: "Inventory crisis",
  narrative:
    "At 10:17 local the brand withdrew 76 units from lot_q on a quality hold. Free stock went first, so the arithmetic shortfall is 60 — and all 92 promises against that lot are at risk anyway, because 32 units remain and nothing records whose they are. Three required actions are open and no new promise may be issued.",
  zoneState: "open",
  checkedIn: 684,
  inventory: { expected: 420, expectedUnreceived: 34, saleable: 30, reserved: 280, withdrawn: 76 },
  contiguousFirmThrough: "CR-0248",
  firmExceptions: [],
  atRiskFirst: "CR-0249",
  atRiskLast: "CR-0340",
  atRiskCount: 92,
  inventoryUncertain: true,
  policyVersion: 1,
  stationScriptVersion: 1,
  // Sorted, because a set has no order and a test needs one.
  openRequiredActions: ["APPROVE_CUTOFF", "HOLD_ENTRY", "PUBLISH_UPDATE"],
  incidentsS3: 1,
  openIncidents: 0,
  cutoffThrough: null,
  cutoffApprovedBy: null,
  cutoffAuthority: null,
  comms: {
    deliveryConfirmed: "unavailable",
    failed: 0,
    manualAnnouncementsObserved: 0,
    staffAcknowledgements: 0,
  },
  noPromisePassState: "waiting_no_promise",
  frozenReportVersions: 0,
};

const RESPONSE: GoldenMarker = {
  name: "response",
  seq: MARKER_SEQS.response,
  headline: "Response executed",
  narrative:
    "One command, sixteen separately sequenced consequences. Entry held, cutoff approved at CR-0248 by Maya Chen under CUTOFF_APPROVER, policy and station script superseded, the dispatch provider timed out, and a manual announcement was logged. Delivery is unavailable, not zero.",
  zoneState: "hold",
  checkedIn: 684,
  inventory: { expected: 420, expectedUnreceived: 34, saleable: 30, reserved: 280, withdrawn: 76 },
  contiguousFirmThrough: "CR-0248",
  firmExceptions: [],
  atRiskFirst: "CR-0249",
  atRiskLast: "CR-0340",
  atRiskCount: 92,
  inventoryUncertain: true,
  policyVersion: 2,
  stationScriptVersion: 2,
  openRequiredActions: [],
  incidentsS3: 1,
  openIncidents: 0,
  cutoffThrough: "CR-0248",
  cutoffApprovedBy: "Maya Chen",
  cutoffAuthority: "CUTOFF_APPROVER",
  comms: {
    deliveryConfirmed: "unavailable",
    failed: 1,
    manualAnnouncementsObserved: 1,
    staffAcknowledgements: 1,
  },
  noPromisePassState: "cutoff_ineligible",
  frozenReportVersions: 0,
};

const FROZEN: GoldenMarker = {
  ...RESPONSE,
  name: "frozen",
  seq: MARKER_SEQS.frozen,
  headline: "Frozen proof",
  narrative:
    "Report version 1 frozen at basis sequence 471. Refreshing it later cannot move a number in it; a correction would be version 2, carrying the prior value, the actor and the reason.",
  frozenReportVersions: 1,
};

export const GOLDEN_MARKERS: Readonly<Record<MarkerName, GoldenMarker>> = {
  baseline: BASELINE,
  crisis: CRISIS,
  response: RESPONSE,
  frozen: FROZEN,
};

export const GOLDEN_MARKER_ORDER: readonly MarkerName[] = [
  "baseline",
  "crisis",
  "response",
  "frozen",
];

/** The pass the whole crisis is easiest to see through. */
export const GOLDEN_NO_PROMISE_CODE = GUEST_NO_PROMISE_CODE;
