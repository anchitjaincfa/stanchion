/**
 * The planning artefacts the fixture publishes.
 *
 * These are fixture inputs, not facts about the world. Where a number comes
 * from a reference document the source is named on the row, and the reference
 * documents carry their own provenance tags (see contracts/reference/**).
 * Nothing here certifies safety or compliance.
 */
import type { PolicySpec, RiskRow, ZoneSpec } from "../contracts/commands";

/**
 * Seven typed, dimensioned segments. Each declares exactly ONE capacity method
 * with one parameter; the product never averages two methods into a third
 * number that belongs to neither.
 *
 * Every `capacityParam` below is a band that exists verbatim in
 * contracts/reference/crowd-density.json. The zone graph does not conclude that
 * a segment is safe; it records which method the planner chose.
 */
export const ZONES: readonly ZoneSpec[] = [
  {
    id: "zone_entry",
    label: "Melrose entry funnel",
    type: "entry",
    areaSqFt: 1180,
    lengthFt: 84,
    capacityMethod: "fruin_sq_ft_per_person",
    capacityParam: 10,
    requiresAttendant: true,
    downstream: ["zone_sales"],
  },
  {
    id: "zone_switchback",
    label: "Barrier switchback, north lot",
    type: "switchback",
    areaSqFt: 3240,
    lengthFt: 420,
    capacityMethod: "fruin_sq_ft_per_person",
    capacityParam: 7,
    requiresAttendant: true,
    downstream: ["zone_entry"],
  },
  {
    id: "zone_overflow",
    label: "Overflow hold, Gemini deck level 2",
    type: "overflow",
    areaSqFt: 5400,
    capacityMethod: "still_persons_per_sq_m",
    capacityParam: 2,
    requiresAttendant: true,
    downstream: ["zone_switchback"],
  },
  {
    id: "zone_accessible",
    label: "Accessible lane and seated wait",
    type: "accessible",
    areaSqFt: 620,
    lengthFt: 70,
    capacityMethod: "nfpa_occupant_load",
    capacityParam: 15,
    requiresAttendant: true,
    downstream: ["zone_entry"],
  },
  {
    id: "zone_media",
    label: "Media pen, kerbside",
    type: "media_pen",
    areaSqFt: 480,
    capacityMethod: "fruin_sq_ft_per_person",
    capacityParam: 20,
    requiresAttendant: true,
    downstream: ["zone_exit"],
  },
  {
    id: "zone_sales",
    label: "Sales floor",
    type: "sales_floor",
    areaSqFt: 2100,
    capacityMethod: "nfpa_occupant_load",
    capacityParam: 30,
    requiresAttendant: false,
    downstream: ["zone_exit"],
  },
  {
    id: "zone_exit",
    label: "Rear egress to Vista Court",
    type: "exit",
    areaSqFt: 900,
    lengthFt: 120,
    capacityMethod: "nfpa_occupant_load",
    capacityParam: 7,
    requiresAttendant: true,
    downstream: [],
  },
];

/**
 * DIM-ICE: Design / Information / Management against Ingress / Circulation /
 * Egress, in both normal and emergency modes.
 *
 * No row carries a `high` residual, so nothing blocks the opening gate. That is
 * a property of this fixture, not a claim that the launch was safe.
 */
export const RISK_ROWS: readonly RiskRow[] = [
  {
    id: "R-01",
    mode: "normal",
    phase: "ingress",
    influence: "design",
    hazard: "Switchback narrows to 34in at the planter, under the 36in accessible clear-path default.",
    evidence: "contracts/reference/compliance.json accessibility.queueGuidance — INDUSTRY-PRACTICE, vendor guidance, not ADA Standards text.",
    severity: 3,
    likelihood: 3,
    mitigation: "Planter relocated at build; lane re-measured to 44in and photographed.",
    owner: "Dana Okafor",
    residual: "low",
    blocksReadiness: true,
  },
  {
    id: "R-02",
    mode: "normal",
    phase: "ingress",
    influence: "information",
    hazard: "The queue cannot learn the per-person limit until it reaches the door.",
    severity: 2,
    likelihood: 4,
    mitigation: "Policy v1 public rules on three A2 boards along the switchback; limit is line two of the staff script.",
    owner: "Sofia Marchetti",
    residual: "low",
    blocksReadiness: true,
  },
  {
    id: "R-03",
    mode: "normal",
    phase: "ingress",
    influence: "management",
    hazard: "The doors-open pulse exceeds the steady-state throughput assumption.",
    evidence: "contracts/reference/throughput.json — Little's Law is a steady-state approximation and breaks down during a pulse.",
    severity: 3,
    likelihood: 4,
    mitigation: "Entry metered in blocks of 25. Throughput evaluated in 5-minute buckets and always reported as a range.",
    owner: "Elena Ortiz",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "R-04",
    mode: "normal",
    phase: "circulation",
    influence: "design",
    hazard: "The kerbside media pen encroaches on the switchback return leg.",
    severity: 2,
    likelihood: 2,
    mitigation: "Pen moved 12ft north of the return leg; barrier line re-staked and signed off at build.",
    owner: "Dana Okafor",
    residual: "low",
    blocksReadiness: false,
  },
  {
    id: "R-05",
    mode: "normal",
    phase: "circulation",
    influence: "information",
    hazard: "Guests read a forecast as a promise and stay for a unit that was never reserved for them.",
    severity: 4,
    likelihood: 4,
    mitigation: "The pass shows forecast, eligibility and commitment separately, and never shows an exact wait or service time.",
    owner: "Maya Chen",
    residual: "medium",
    blocksReadiness: true,
  },
  {
    id: "R-06",
    mode: "normal",
    phase: "circulation",
    influence: "management",
    hazard: "Crowd manager coverage drops below the occupant-load trigger when one is pulled to an incident.",
    evidence: "contracts/reference/staffing.json crowdManagerRequirement — NFPA 101 §12.7.6 / §13.7.6, 1 per 250 occupants (STANDARD).",
    severity: 3,
    likelihood: 3,
    mitigation: "One standby crowd manager rostered. Backfill is a recorded command, not a WhatsApp message.",
    owner: "Dana Okafor",
    residual: "low",
    blocksReadiness: true,
  },
  {
    id: "R-07",
    mode: "normal",
    phase: "egress",
    influence: "design",
    hazard: "Rear egress to Vista Court shares its width with the delivery bay.",
    severity: 4,
    likelihood: 2,
    mitigation: "Bay closed to vehicles from 09:00 local; coned, with one steward posted for the full window.",
    owner: "Dana Okafor",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "R-08",
    mode: "normal",
    phase: "egress",
    influence: "information",
    hazard: "Purchasers rejoin the queue believing re-entry is permitted.",
    severity: 2,
    likelihood: 3,
    mitigation: "Re-entry policy printed on the pass, on the boards, and read aloud at the exit.",
    owner: "Sofia Marchetti",
    residual: "low",
    blocksReadiness: false,
  },
  {
    id: "R-09",
    mode: "normal",
    phase: "egress",
    influence: "management",
    hazard: "No published trigger exists for closing the tail of the queue.",
    severity: 4,
    likelihood: 3,
    mitigation: "A cutoff requires a named CUTOFF_APPROVER and publishes a guest-facing update in the same command.",
    owner: "Maya Chen",
    residual: "medium",
    blocksReadiness: true,
  },
  {
    id: "R-10",
    mode: "emergency",
    phase: "ingress",
    influence: "management",
    hazard: "An inbound emergency vehicle cannot reach the entry while the switchback is built out.",
    severity: 5,
    likelihood: 1,
    mitigation: "12ft emergency lane held open at the north stake. Two stewards briefed to break the barrier line on command.",
    owner: "Dana Okafor",
    residual: "medium",
    blocksReadiness: true,
  },
  {
    id: "R-11",
    mode: "emergency",
    phase: "circulation",
    influence: "design",
    hazard: "The overflow deck has a single stair core.",
    evidence: "contracts/reference/crowd-density.json still_persons_per_sq_m — 2.0 p/m² is the static-crowd guidance limit (STANDARD).",
    severity: 5,
    likelihood: 2,
    mitigation: "Deck planned at 2.0 persons/m² with a counted door and a hard stop, rather than filled to a calculated maximum.",
    owner: "Dana Okafor",
    residual: "medium",
    blocksReadiness: true,
  },
  {
    id: "R-12",
    mode: "emergency",
    phase: "egress",
    influence: "management",
    hazard: "An evacuation instruction reaches staff but not the queue when the dispatch provider fails.",
    severity: 5,
    likelihood: 2,
    mitigation: "A failed dispatch raises a manual-announcement required action, logged with the observing steward. The failure stays on the record afterwards.",
    owner: "Elena Ortiz",
    residual: "medium",
    blocksReadiness: true,
  },
];

export const POLICY_V1: PolicySpec = {
  version: 1,
  perPersonLimit: 1,
  idCheckRequired: false,
  wristbandRequired: true,
  minorsPolicy:
    "Under-18s must be accompanied by an adult. No identity document is recorded or retained; stewards check accompaniment only. This launch closes at 18:00 local, before any commonly cited municipal curfew window — confirm curfew hours with the authority having jurisdiction.",
  reentryPolicy:
    "One entry per credential. Leaving the line forfeits the position. After purchase, re-entry is not permitted.",
  resalePolicy:
    "One unit per person. Credentials are non-transferable and are void if presented by a party other than the one that checked in.",
  weatherPolicy:
    "Shade and drinking water from 80°F for crew, per the Cal/OSHA heat-illness standard. Weather protocol activation is a manual decision recorded with actor and time; no feed activates it automatically.",
  promiseGracePeriodMin: 20,
  publicRules: [
    "One pair per person. No exceptions, no held pairs.",
    "Your position is your wristband code. Losing the wristband loses the position.",
    "A firm promise means a pair is physically reserved for you. A forecast is not a promise.",
    "We will never give you an exact time. We will tell you your position and whether it is backed.",
    "If you leave the line you lose your position. If you buy, you may not rejoin.",
    "Accessible lane is at the north stake and is served in the same order as the main line.",
  ],
  signageLines: [
    "CINDER x ROOK — LA FLAGSHIP",
    "ONE PAIR PER PERSON",
    "FIRM PROMISE = A PAIR IS RESERVED FOR YOU",
    "FORECAST = LIKELY, NOT PROMISED",
    "ACCESSIBLE LANE — NORTH STAKE",
  ],
  staffScript: [
    "Check the wristband code, then read the state on the screen. Read it out; do not summarise it.",
    "One pair per person. If they ask for two, the answer is no, and it is a rule, not a decision you are making.",
    "If the screen says firm, say: a pair is reserved for you.",
    "If the screen says forecast, say: you are likely to be served, and we have not reserved a pair for you yet.",
    "Never give a time. Not a range, not an estimate, not 'about an hour'.",
    "If you do not know, say you do not know and call the line captain.",
  ],
};

export const POLICY_V2: PolicySpec = {
  ...POLICY_V1,
  version: 2,
  supersedes: 1,
  promiseGracePeriodMin: 10,
  publicRules: [
    "One pair per person. No exceptions, no held pairs.",
    "A quality hold was placed on part of today's stock by the brand. 76 pairs were withdrawn and cannot be sold.",
    "The line is served through position CR-0248. Positions after CR-0248 cannot be served today.",
    "If you are after CR-0248, your wristband stays valid for the next Cinder x Rook release. Keep it.",
    "We are not able to tell you which individual pairs were affected, because the withdrawn pairs were not tied to individual guests.",
    "We will never give you an exact time. Entry is on hold while the line is briefed.",
  ],
  signageLines: [
    "CINDER x ROOK — LA FLAGSHIP",
    "ENTRY ON HOLD — BRIEFING IN PROGRESS",
    "SERVED THROUGH CR-0248",
    "AFTER CR-0248: KEEP YOUR WRISTBAND",
    "ACCESSIBLE LANE — NORTH STAKE",
  ],
  staffScript: [
    "Read the cutoff from the screen. It is CR-0248 and it was approved by Maya Chen, Launch Director.",
    "If they are at or before CR-0248: a pair is reserved for you, we are holding entry for a few minutes only.",
    "If they are after CR-0248: we cannot serve you today. Do not say 'probably'. Do not say 'maybe later'.",
    "If asked why: the brand withdrew 76 pairs on a quality hold. We cannot say which guests those pairs would have gone to.",
    "Never give a time, and never say the hold will lift.",
    "Hand the wristband-retention card to everyone after CR-0248. Call the line captain for anyone who wants to escalate.",
  ],
};

export const STATION_SCRIPT_V2_LINES: readonly string[] = POLICY_V2.staffScript;

export const STATIONS: readonly string[] = [
  "entry_gate",
  "switchback_mid",
  "accessible_lane",
  "sales_floor",
];

export interface StaffingRequirement {
  readonly role: string;
  readonly fromHour: string;
  readonly toHour: string;
  readonly count: number;
}

/**
 * Role ids are the ones in contracts/reference/staffing.json. Hours are local
 * (America/Los_Angeles).
 *
 * Three crowd managers is the NFPA 1-per-250 ratio applied to the planned 700
 * on site. Fourteen security is the LOW end of the "high risk" industry band
 * (1 per 50) in the same reference, which explicitly requires a named human to
 * sign the number off. The fixture records that Dana Okafor did.
 */
export const STAFFING_REQUIREMENTS: readonly StaffingRequirement[] = [
  { role: "crowd_manager", fromHour: "06:00", toHour: "14:00", count: 3 },
  { role: "security", fromHour: "06:00", toHour: "14:00", count: 14 },
  { role: "line_captain", fromHour: "06:00", toHour: "14:00", count: 4 },
  { role: "check_in", fromHour: "08:00", toHour: "14:00", count: 6 },
  { role: "greeter", fromHour: "09:00", toHour: "14:00", count: 2 },
  { role: "brand_ambassador", fromHour: "09:00", toHour: "14:00", count: 3 },
  { role: "runner", fromHour: "06:00", toHour: "14:00", count: 2 },
  { role: "medic", fromHour: "06:00", toHour: "14:00", count: 2 },
  { role: "media", fromHour: "09:00", toHour: "13:00", count: 1 },
];

/** Standby pool, rostered but unassigned until a backfill command uses them. */
export const STANDBY_REQUIREMENTS: readonly StaffingRequirement[] = [
  { role: "crowd_manager", fromHour: "06:00", toHour: "14:00", count: 1 },
  { role: "security", fromHour: "06:00", toHour: "14:00", count: 2 },
  { role: "check_in", fromHour: "08:00", toHour: "14:00", count: 1 },
  { role: "medic", fromHour: "06:00", toHour: "14:00", count: 1 },
];

export const ROLE_ZONE: Readonly<Record<string, string>> = {
  crowd_manager: "zone_switchback",
  security: "zone_entry",
  line_captain: "zone_switchback",
  check_in: "zone_entry",
  greeter: "zone_switchback",
  brand_ambassador: "zone_switchback",
  runner: "zone_sales",
  medic: "zone_overflow",
  media: "zone_media",
};

/**
 * Crew names, generated by index from two fixed lists so the roster is large,
 * deterministic, and free of a random name generator. Position i is always the
 * same person.
 */
const GIVEN_NAMES: readonly string[] = [
  "Amara", "Bruno", "Cass", "Dev", "Esme", "Fola",
  "Gia", "Hugo", "Iris", "Jae", "Kit", "Luca",
];
const FAMILY_NAMES: readonly string[] = [
  "Alvarez", "Boyd", "Castellanos", "Diallo", "Eriksen", "Farrow", "Gomes", "Haddad",
];

export function crewName(index: number): string {
  const given = GIVEN_NAMES[index % GIVEN_NAMES.length];
  const family = FAMILY_NAMES[Math.floor(index / GIVEN_NAMES.length) % FAMILY_NAMES.length];
  return given + " " + family;
}

export interface CrewShift {
  readonly id: string;
  readonly role: string;
  readonly person: string;
  readonly callTime: string;
  readonly endTime: string;
  readonly zoneId?: string;
  readonly standby: boolean;
}

/**
 * One person per shift, so no person can be double-booked. That is what "no
 * overlap" means here: it is a property of how the roster is built, not a
 * check that happened to pass.
 */
export function buildCrewRoster(): readonly CrewShift[] {
  const shifts: CrewShift[] = [];
  let personIndex = 0;
  const add = (req: StaffingRequirement, standby: boolean): void => {
    for (let i = 1; i <= req.count; i += 1) {
      const zoneId = ROLE_ZONE[req.role];
      shifts.push({
        id: (standby ? "standby_" : "shift_") + req.role + "_" + String(i).padStart(2, "0"),
        role: req.role,
        person: crewName(personIndex),
        callTime: req.fromHour,
        endTime: req.toHour,
        ...(zoneId !== undefined && !standby ? { zoneId } : {}),
        standby,
      });
      personIndex += 1;
    }
  };
  for (const req of STAFFING_REQUIREMENTS) add(req, false);
  for (const req of STANDBY_REQUIREMENTS) add(req, true);
  return shifts;
}

export interface ReadinessGate {
  readonly id: string;
  readonly label: string;
  readonly blocking: boolean;
  readonly satisfied: boolean;
  readonly owner: string;
  readonly evidence: string | null;
  readonly blockedBy: readonly string[];
}

export const READINESS_GATES: readonly ReadinessGate[] = [
  {
    id: "gate_zone_graph",
    label: "Line map published with one capacity method per segment",
    blocking: true,
    satisfied: true,
    owner: "Dana Okafor",
    evidence: "ZoneGraphPublished at seq 3 — seven typed segments.",
    blockedBy: [],
  },
  {
    id: "gate_risk_register",
    label: "Risk register published with no unresolved high residual",
    blocking: true,
    satisfied: true,
    owner: "Dana Okafor",
    evidence: "RiskRegisterPublished at seq 4 — 12 DIM-ICE rows, none high residual.",
    blockedBy: [],
  },
  {
    id: "gate_policy",
    label: "Policy version published and mirrored to signage and script",
    blocking: true,
    satisfied: true,
    owner: "Sofia Marchetti",
    evidence: "PolicyVersionPublished v1 at seq 5.",
    blockedBy: [],
  },
  {
    id: "gate_staffing",
    label: "Every required role filled for its whole window",
    blocking: true,
    satisfied: true,
    owner: "Maya Chen",
    evidence: "CrewRosterPublished at seq 7 — 37 assigned shifts against 37 required.",
    blockedBy: [],
  },
  {
    id: "gate_standby",
    label: "Standby pool rostered and reachable",
    blocking: false,
    satisfied: true,
    owner: "Maya Chen",
    evidence: "5 standby shifts recorded at seq 7.",
    blockedBy: [],
  },
  {
    id: "gate_inventory",
    label: "Inventory received, inspected and released before any promise",
    blocking: true,
    satisfied: true,
    owner: "Ravi Patel",
    evidence: "386 of 420 received (seq 9), inspected (seq 10), released (seq 11). 34 expected units never arrived and back nothing.",
    blockedBy: [],
  },
  {
    id: "gate_accessible_lane",
    label: "Accessible lane built, signed, and served in queue order",
    blocking: true,
    satisfied: true,
    owner: "Dana Okafor",
    evidence: "zone_accessible in the seq 3 graph; R-01 mitigation re-measured at build.",
    blockedBy: [],
  },
  {
    id: "gate_permits",
    label: "Permit checklist confirmed with the authority having jurisdiction",
    blocking: true,
    satisfied: true,
    owner: "Sofia Marchetti",
    evidence: "Demo fixture: checklist walked against contracts/reference/permits.json (la). A checklist is not a legal determination.",
    blockedBy: [],
  },
  {
    id: "gate_comms_rehearsal",
    label: "Broadcast path rehearsed, including the manual fallback",
    blocking: false,
    satisfied: true,
    owner: "Elena Ortiz",
    evidence: "Manual announcement fallback briefed to all four stations.",
    blockedBy: [],
  },
];
