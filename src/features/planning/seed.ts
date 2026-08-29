/**
 * The planning seed for the deterministic demo launch: Cinder x Rook, LA
 * flagship drop.
 *
 * Nothing here is random and nothing here reads a clock. Every instant is a
 * literal, so the same page renders identically on every machine and every
 * replay. Where a figure is an assumption rather than an observation it is
 * tagged ESTIMATE and says who assumed it.
 *
 * CONTRACT NOTE: `CommandPayloads["PublishLaunchBrief"]` carries only
 * brand / product / summary / expectedUnits. The responsible parties and the
 * operational assumptions below have no home in that payload, so they are
 * planning-local until the contract gains a field for them. See the workstream
 * report.
 */
import type { PolicySpec, RiskRow, ZoneSpec } from "../../contracts/commands";
import type { Metric } from "../../kernel/ports/provenance";
import { measured } from "../../kernel/ports/provenance";
import type { LaneStage } from "./throughput";
import type { PublishedPolicy } from "./policy";
import { buildPolicySpec } from "./policy";
import { CROWD_DENSITY } from "./reference";
import { UNIT } from "./units";

export const DEMO_LAUNCH_ID = "cinder-rook-la";

export interface ResponsibleParty {
  readonly role: string;
  readonly person: string;
  readonly org: string;
  readonly authority: string | null;
  readonly reachOn: string;
}

export interface OperationalAssumption {
  readonly id: string;
  readonly label: string;
  readonly value: Metric<number>;
  readonly unit: string;
  readonly why: string;
}

export interface LaunchBrief {
  readonly launchId: string;
  readonly name: string;
  readonly brand: string;
  readonly product: string;
  readonly city: string;
  readonly cityId: string;
  readonly venue: string;
  readonly opensAt: string;
  readonly closesAt: string;
  readonly summary: string;
  readonly expectedUnits: Metric<number>;
  readonly expectedPeakArrivals: Metric<number>;
  readonly parties: readonly ResponsibleParty[];
  readonly assumptions: readonly OperationalAssumption[];
}

const BRAND_SOURCE = "Cinder allocation letter, 2026-08-14";
const AGENCY_SOURCE = "Northfield Field Co. pre-launch estimate, 2026-08-21";

export const DEMO_BRIEF: LaunchBrief = {
  launchId: DEMO_LAUNCH_ID,
  name: "Cinder x Rook — “Ashfall”, LA flagship drop",
  brand: "Cinder",
  product: "Cinder x Rook “Ashfall” — 420 numbered pairs",
  city: "Los Angeles",
  cityId: "la",
  venue: "Rook LA flagship, 8000 block N Fairfax Ave",
  opensAt: "2026-09-12T18:00:00Z",
  closesAt: "2026-09-13T02:00:00Z",
  summary:
    "A single-location, walk-up drop with no RSVP list. Demand is expected to arrive overnight and to " +
    "exceed allocation by roughly three to one. The operating question is not how to sell 420 pairs; it is " +
    "how to tell the other arrivals the truth early enough that they can decide whether to stay.",
  expectedUnits: measured(420, "ESTIMATE", {
    source: BRAND_SOURCE,
    caveat:
      "The brand's stated allocation. It is not stock on the floor: units become promisable only after " +
      "receipt, inspection and release, and the ledger tracks those states separately.",
  }),
  expectedPeakArrivals: measured(1250, "ESTIMATE", {
    source: AGENCY_SOURCE,
    caveat:
      "Agency estimate from three comparable LA drops, not a measurement of this launch. Treat as the " +
      "planning figure, and expect it to be wrong in one direction or the other.",
  }),
  parties: [
    {
      role: "Event Lead / Incident Commander",
      person: "M. Alvarez",
      org: "Northfield Field Co.",
      authority: "CUTOFF_APPROVER",
      reachOn: "Channel 1 · on site from 04:00 local",
    },
    {
      role: "Crowd Manager (NFPA role)",
      person: "R. Okonjo",
      org: "Northfield Field Co.",
      authority: null,
      reachOn: "Channel 1 · on site from 04:00 local",
    },
    {
      role: "Safety Officer",
      person: "D. Whitlock",
      org: "Northfield Field Co.",
      authority: "SAFETY_OFFICER",
      reachOn: "Channel 1 · zone state changes go through this person",
    },
    {
      role: "Inventory Controller",
      person: "S. Baptiste",
      org: "Rook LA",
      authority: "INVENTORY_CONTROLLER",
      reachOn: "Stockroom · receipt, inspection, release and withdrawal",
    },
    {
      role: "Policy Publisher",
      person: "M. Alvarez",
      org: "Northfield Field Co.",
      authority: "POLICY_PUBLISHER",
      reachOn: "Publishes the rules page, the signage and the staff script as one version",
    },
    {
      role: "Brand contact",
      person: "J. Ferreira",
      org: "Cinder",
      authority: null,
      reachOn: "Client view only · no operational authority on site",
    },
    {
      role: "Security vendor",
      person: "Halyard Protective Services",
      org: "Halyard (CA BSIS licensed)",
      authority: null,
      reachOn: "Guard cards verified against BSIS before call time",
    },
    {
      role: "Police liaison",
      person: "LAPD Wilshire Division",
      org: "LAPD",
      authority: null,
      reachOn: "Notified 14 days out · not a paid detail unless requested",
    },
  ],
  assumptions: [
    {
      id: "units",
      label: "Units the brand says it will send",
      value: measured(420, "ESTIMATE", { source: BRAND_SOURCE }),
      unit: "units",
      why: "Sets the honest upper bound on firm promises. Nothing is promised against it until stock is released.",
    },
    {
      id: "peak-arrivals",
      label: "Expected arrivals at peak",
      value: measured(1250, "ESTIMATE", { source: AGENCY_SOURCE }),
      unit: UNIT.people,
      why: "Drives the overflow assessment on the line designer. Roughly three arrivals per unit.",
    },
    {
      id: "queue-forms",
      label: "Hours the queue is expected to exist before doors",
      value: measured(30, "ESTIMATE", {
        source: AGENCY_SOURCE,
        caveat:
          "Comparable drops have seen overnight and multi-night queues. Reported multi-day queueing at the " +
          "Swatch x Audemars Piguet drop is directionally true but single-sourced.",
      }),
      unit: "hours",
      why: "An overnight queue changes the staffing, welfare, curfew and neighbour problem entirely.",
    },
    {
      id: "bag-check",
      label: "Bag-check lanes in the entry path",
      value: measured(2, "ESTIMATE", {
        source: AGENCY_SOURCE,
        caveat: "A bag check anywhere in the path is the binding throughput constraint. Two lanes is a decision, not a measurement.",
      }),
      unit: "lanes",
      why: "At 2.75–3.3 people/min per lane this sets the wait for the whole line.",
    },
    {
      id: "standing-space",
      label: "Standing queue planning figure",
      value: measured(CROWD_DENSITY.planningDefaults.standingQueueSqFtPerPerson.value, CROWD_DENSITY.planningDefaults.standingQueueSqFtPerPerson.provenance, {
        source: "contracts/reference/crowd-density.json",
        caveat: CROWD_DENSITY.planningDefaults.standingQueueSqFtPerPerson.note,
      }),
      unit: UNIT.perSqFt,
      why: "A common event-planning figure, shown for comparison. It is NOT the method used for any segment; each segment names its own.",
    },
    {
      id: "accessible-width",
      label: "Accessible lane clear width default",
      value: measured(CROWD_DENSITY.planningDefaults.accessibleLaneMinWidthInches.value, CROWD_DENSITY.planningDefaults.accessibleLaneMinWidthInches.provenance, {
        source: "contracts/reference/crowd-density.json",
        caveat: CROWD_DENSITY.planningDefaults.accessibleLaneMinWidthInches.caveat,
      }),
      unit: UNIT.inches,
      why: "Configurable default. Vendor guidance, not verified ADA Standards text, and never presented as statute.",
    },
  ],
};

/**
 * The zone graph.
 *
 * Each segment names ONE capacity method, chosen for what that segment is:
 * the holding lot is a density question (Still), the barricaded run is a
 * comfort-of-movement question (Fruin), and the spaces an inspector will look
 * at are an occupant-load question (NFPA).
 */
export const DEMO_ZONES: readonly ZoneSpec[] = [
  {
    id: "z-overflow",
    label: "Overflow holding lot (municipal lot 3)",
    type: "overflow",
    areaSqFt: 3600,
    lengthFt: 240,
    capacityMethod: "still_persons_per_sq_m",
    capacityParam: 2.0,
    requiresAttendant: true,
    downstream: ["z-switchback"],
  },
  {
    id: "z-switchback",
    label: "Barricaded switchback, 6 lanes",
    type: "switchback",
    areaSqFt: 2400,
    lengthFt: 420,
    capacityMethod: "fruin_sq_ft_per_person",
    capacityParam: 7,
    requiresAttendant: true,
    downstream: ["z-entry"],
  },
  {
    id: "z-accessible",
    label: "Accessible lane, kerb-side",
    type: "accessible",
    areaSqFt: 300,
    lengthFt: 60,
    capacityMethod: "fruin_sq_ft_per_person",
    capacityParam: 10,
    requiresAttendant: true,
    downstream: ["z-entry"],
  },
  {
    id: "z-entry",
    label: "Door apron — ID check and bag check",
    type: "entry",
    areaSqFt: 480,
    lengthFt: 40,
    capacityMethod: "nfpa_occupant_load",
    capacityParam: 7,
    requiresAttendant: true,
    downstream: ["z-sales-floor"],
  },
  {
    id: "z-media-pen",
    label: "Media pen, opposite kerb",
    type: "media_pen",
    areaSqFt: 400,
    capacityMethod: "fruin_sq_ft_per_person",
    capacityParam: 20,
    requiresAttendant: false,
    downstream: ["z-entry"],
  },
  {
    id: "z-sales-floor",
    label: "Rook LA sales floor",
    type: "sales_floor",
    areaSqFt: 1900,
    capacityMethod: "nfpa_occupant_load",
    capacityParam: 7,
    requiresAttendant: true,
    downstream: ["z-exit"],
  },
  {
    id: "z-exit",
    label: "Rear exit to Willoughby Ave",
    type: "exit",
    areaSqFt: 360,
    lengthFt: 45,
    capacityMethod: "fruin_sq_ft_per_person",
    capacityParam: 20,
    requiresAttendant: false,
    downstream: [],
  },
];

/** The check-in stages in the entry path, slowest binding. */
export const DEMO_THROUGHPUT_STAGES: readonly LaneStage[] = [
  { methodId: "bag_check_magnetometer", lanes: 2 },
  { methodId: "qr_handheld_scan", lanes: 4 },
  { methodId: "manual_visual_check", lanes: 2 },
];

/** The queue length the wait calculator is seeded with. */
export const DEMO_PEOPLE_AHEAD = 684;

export const DEMO_RISKS: readonly RiskRow[] = [
  {
    id: "risk-01",
    mode: "normal",
    phase: "ingress",
    influence: "management",
    hazard:
      "No named cut-off approver is rostered on site for the pre-open window, so the decision to stop " +
      "promising has no one who can make it.",
    evidence:
      "Swatch x Audemars Piguet, 2026-05-16: crowds formed from Wednesday for a Saturday drop; 15 US stores " +
      "did not open and King of Prussia closed the whole mall until noon. The decision that was missing was " +
      "when to tell the line it was over.",
    severity: 4,
    likelihood: 4,
    mitigation:
      "Roster the Event Lead as CUTOFF_APPROVER from 04:00 local with a named alternate, and rehearse the " +
      "cut-off announcement before doors.",
    owner: "M. Alvarez — Event Lead",
    residual: "high",
    blocksReadiness: true,
  },
  {
    id: "risk-02",
    mode: "normal",
    phase: "ingress",
    influence: "management",
    hazard:
      "No crowd manager is rostered for the 04:00–09:00 pre-open window, when the queue is largest and " +
      "least supervised.",
    evidence: "NFPA 101 §12.7.6 / §13.7.6 requires trained crowd managers once occupant load exceeds 250.",
    severity: 4,
    likelihood: 3,
    mitigation: "Extend R. Okonjo's shift to a 04:00 call and add a second trained crowd manager from 06:00.",
    owner: "R. Okonjo — Crowd Manager",
    residual: "medium",
    blocksReadiness: true,
  },
  {
    id: "risk-03",
    mode: "normal",
    phase: "ingress",
    influence: "design",
    hazard:
      "The switchback turns hard at the Fairfax corner, where the effective width narrows and the queue " +
      "compresses against the kerb.",
    evidence:
      "Between 2 and 3 persons/m² flow rate falls as density rises (Keith Still). A pinch point converts " +
      "arrivals into density rather than movement.",
    severity: 4,
    likelihood: 3,
    mitigation:
      "Take the corner with a wider radius, add two attendants at the turn, and hold the segment at " +
      "constrained rather than letting the corner meter itself.",
    owner: "D. Whitlock — Safety Officer",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "risk-04",
    mode: "normal",
    phase: "ingress",
    influence: "information",
    hazard:
      "Rules are not published before the queue forms, so overnight arrivals invent their own list order " +
      "and defend it.",
    evidence:
      "Pop Mart / Labubu, 2025: UK suspended all in-store sales after surges and fights; a US store stopped " +
      "selling the line permanently after an altercation involving pepper spray.",
    severity: 3,
    likelihood: 4,
    mitigation:
      "Publish policy version 3 to the public rules page 72 hours before doors and put the version number " +
      "on every sign, so the rule a guest read is the rule they are told.",
    owner: "M. Alvarez — Event Lead",
    residual: "low",
    blocksReadiness: false,
  },
  {
    id: "risk-05",
    mode: "normal",
    phase: "circulation",
    influence: "design",
    hazard:
      "The media pen shares the door apron with the entry lane, so cameras stand in the path of the people " +
      "being admitted.",
    evidence: "Door-apron NFPA occupant load is 68 people at 7 net ft²/person; the media pen adds uncounted bodies.",
    severity: 3,
    likelihood: 3,
    mitigation: "Move the media pen to the opposite kerb and admit media on a separate call, not with the queue.",
    owner: "R. Okonjo — Crowd Manager",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "risk-06",
    mode: "normal",
    phase: "circulation",
    influence: "information",
    hazard: "Crew give different answers about the per-person limit, and the line concludes the limit is negotiable.",
    evidence: "Every reported drop escalation involves a crowd that believes the rule changed for someone else.",
    severity: 3,
    likelihood: 4,
    mitigation:
      "One policy version renders the public page, the signage and the verbatim staff script. Crew acknowledge " +
      "the script version at their station before the shift starts.",
    owner: "M. Alvarez — Event Lead",
    residual: "low",
    blocksReadiness: false,
  },
  {
    id: "risk-07",
    mode: "normal",
    phase: "circulation",
    influence: "management",
    hazard: "Counters drift because corrections are made by overwriting the previous count.",
    evidence: "A count that cannot show its correction history cannot support a headcount claim after the event.",
    severity: 2,
    likelihood: 4,
    mitigation: "Corrections are append-only and retain the prior value, the actor and the reason.",
    owner: "R. Okonjo — Crowd Manager",
    residual: "low",
    blocksReadiness: false,
  },
  {
    id: "risk-08",
    mode: "normal",
    phase: "egress",
    influence: "design",
    hazard: "Departing buyers exit through the door apron, crossing the arriving queue at the pinch point.",
    evidence: "Counter-flow through an ingress pinch is the standard mechanism for a crush at a shop door.",
    severity: 4,
    likelihood: 2,
    mitigation: "Route egress to the rear exit on Willoughby and staff it, so ingress and egress never share a threshold.",
    owner: "D. Whitlock — Safety Officer",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "risk-09",
    mode: "normal",
    phase: "egress",
    influence: "management",
    hazard:
      "Departures are not confirmed, so the line's remaining length is inferred rather than observed and the " +
      "forecast drifts optimistic.",
    evidence: "Unconfirmed departures are the most common source of a queue model that flatters itself.",
    severity: 2,
    likelihood: 4,
    mitigation: "Confirm departures at the rear exit against the credential, and mark unlocated parties explicitly.",
    owner: "S. Baptiste — Inventory Controller",
    residual: "low",
    blocksReadiness: false,
  },
  {
    id: "risk-10",
    mode: "emergency",
    phase: "ingress",
    influence: "design",
    hazard: "The overflow holding lot spills into the fire lane once it passes its assessed density.",
    evidence:
      "The lot is planned at 2.0 persons/m², the UK static-crowd guidance limit. Above it the assessment no " +
      "longer describes the space.",
    severity: 5,
    likelihood: 2,
    mitigation:
      "Hold the lot at its assessed figure, place a hard stop line 12 ft clear of the fire lane, and escalate " +
      "to a hold on the whole line rather than absorbing the excess.",
    owner: "D. Whitlock — Safety Officer",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "risk-11",
    mode: "emergency",
    phase: "egress",
    influence: "information",
    hazard:
      "An emergency instruction cannot be heard across 420 ft of switchback, so half the line does not know " +
      "what has been decided.",
    evidence:
      "Vans NYC, 2026-04-30: crowd pushing at a Midtown store required about ten officers and two arrests. A " +
      "crowd that cannot hear an instruction improvises one.",
    severity: 5,
    likelihood: 3,
    mitigation:
      "Section marshals with a rehearsed relay, a physical bullhorn at both ends, and a logged manual " +
      "announcement per section — never a broadcast the system merely accepted.",
    owner: "R. Okonjo — Crowd Manager",
    residual: "medium",
    blocksReadiness: false,
  },
  {
    id: "risk-12",
    mode: "emergency",
    phase: "circulation",
    influence: "management",
    hazard: "More than one person believes they are the incident commander during an evacuation.",
    evidence: "NIMS ICS: line staff → line captain → event lead → external agencies. Ambiguity at the top stalls the decision.",
    severity: 5,
    likelihood: 2,
    mitigation:
      "One named incident commander with one named alternate, briefed at call time and recorded in the " +
      "ICS-214 log at the start of the operational period.",
    owner: "M. Alvarez — Event Lead",
    residual: "medium",
    blocksReadiness: false,
  },
];

export const DEMO_POLICY_SPEC: PolicySpec = buildPolicySpec({
  version: 3,
  supersedes: 2,
  perPersonLimit: 1,
  idCheckRequired: true,
  wristbandRequired: true,
  minorsPolicy:
    "Under-18s are welcome in the line until 21:30 local. After 21:30 an under-18 must be with a parent or " +
    "guardian — Los Angeles curfew rules make it an offence for us to admit an unaccompanied minor overnight.",
  reentryPolicy:
    "You may step out once and come back, if you tell the crew member on your section before you go. A second " +
    "departure releases your position to the person behind you.",
  resalePolicy:
    "No resale, trading or transfer on site, in the line, or in the surrounding blocks. A wristband we can see " +
    "has been transferred is void.",
  weatherPolicy:
    "The line runs in light rain. Heat, lightning or high wind can pause it, and a pause is announced on the " +
    "signs, on this page and by every crew member at the same time.",
  promiseGracePeriodMin: 20,
});

export const DEMO_PUBLISHED_POLICY: PublishedPolicy = {
  spec: DEMO_POLICY_SPEC,
  effectiveAt: "2026-09-09T18:00:00Z",
  approver: "M. Alvarez",
  approverRole: "Event Lead",
  authority: "POLICY_PUBLISHER",
  publishedAtSeq: 118,
};

export interface PlanningSnapshot {
  readonly launchId: string;
  readonly brief: LaunchBrief;
  readonly zones: readonly ZoneSpec[];
  readonly risks: readonly RiskRow[];
  readonly policy: PublishedPolicy;
  readonly throughputStages: readonly LaneStage[];
  readonly peopleAhead: number;
  /** True when this is the seeded planning fixture rather than a materialised projection. */
  readonly fromFixture: boolean;
}

/**
 * The single swap point.
 *
 * Today this returns the deterministic planning fixture. When the runtime-data
 * workstream's console projection is available, this is the one function that
 * changes: everything else in the feature reads a `PlanningSnapshot`.
 */
export function getPlanningSnapshot(launchId: string): PlanningSnapshot {
  return {
    launchId,
    brief: { ...DEMO_BRIEF, launchId },
    zones: DEMO_ZONES,
    risks: DEMO_RISKS,
    policy: DEMO_PUBLISHED_POLICY,
    throughputStages: DEMO_THROUGHPUT_STAGES,
    peopleAhead: DEMO_PEOPLE_AHEAD,
    fromFixture: true,
  };
}
