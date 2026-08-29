/**
 * The claims register.
 *
 * THIS IS NOT INSURANCE CLAIMS PROCESSING. Nothing here adjudicates liability,
 * calculates a settlement, or forms a view on whether a claim should succeed.
 * Stanchion is not an insurer, not a broker and not a loss adjuster, and the
 * surface says so in as many words.
 *
 * What it does is narrower and duller and much more useful: when somebody says
 * "I queued for four hours and was turned away", it puts in one place the
 * credential they held, the policy version that governed them at the time, what
 * the ledger said about their position, which incident if any they were caught
 * in, what staff did, and what the party was actually told. Six months later
 * that bundle is the difference between a defensible position and a memory.
 */
import type { ConsoleProjection } from "../../contracts/projections";
import type { Metric } from "../../kernel/ports/provenance";
import { measured, unavailable } from "../../kernel/ports/provenance";

export type ClaimKind =
  | "complaint"
  | "injury"
  | "denied_purchase"
  | "lost_position"
  | "refund_request"
  | "property_damage"
  | "other";

export const CLAIM_KIND_LABEL: Record<ClaimKind, string> = {
  complaint: "Complaint",
  injury: "Injury",
  denied_purchase: "Denied purchase",
  lost_position: "Lost position",
  refund_request: "Refund request",
  property_damage: "Property damage",
  other: "Other",
};

/**
 * Durable status. `referred_*` is where a claim leaves Stanchion: the register
 * tracks that a bundle was handed over and to whom, not what happened to it.
 */
export type ClaimStatus =
  | "open"
  | "evidence_gathering"
  | "referred_to_brand"
  | "referred_to_insurer"
  | "resolved_remedy_offered"
  | "resolved_no_action"
  | "withdrawn";

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  open: "Open",
  evidence_gathering: "Gathering evidence",
  referred_to_brand: "Referred to brand",
  referred_to_insurer: "Referred to insurer",
  resolved_remedy_offered: "Closed, remedy offered",
  resolved_no_action: "Closed, no action",
  withdrawn: "Withdrawn by claimant",
};

export const TERMINAL_STATUSES: readonly ClaimStatus[] = [
  "resolved_remedy_offered",
  "resolved_no_action",
  "withdrawn",
];

export interface ClaimHistoryEntry {
  /** Recorded sequence of the ClaimOpened or ClaimUpdated event. */
  readonly seq: number;
  readonly status: ClaimStatus;
  readonly actor: string;
  readonly note: string;
}

export interface ClaimEvidenceRef {
  readonly id: string;
  readonly label: string;
  /** What kind of thing this points at, so a reader knows where to go for it. */
  readonly kind: "event" | "incident" | "broadcast" | "media" | "external";
  /** Recorded sequence, where the evidence is a recorded event. */
  readonly seq: number | null;
  readonly detail: string;
}

export interface ClaimRecord {
  readonly id: string;
  readonly kind: ClaimKind;
  readonly credentialCode: string | null;
  readonly narrative: string;
  /** Sequence the claim was opened at. The claim is assessed against this point. */
  readonly openedAtSeq: number;
  /** Sequence the party says the underlying thing happened at, where known. */
  readonly incidentSeq: number | null;
  readonly status: ClaimStatus;
  readonly history: readonly ClaimHistoryEntry[];
  readonly evidence: readonly ClaimEvidenceRef[];
  readonly assignedTo: string;
}

// ---------------------------------------------------------------------------
// Context resolution
// ---------------------------------------------------------------------------

export type LedgerPosition =
  | "inside_contiguous_firm"
  | "at_risk"
  | "beyond_cutoff"
  | "forecast_only"
  | "unknown";

export const LEDGER_POSITION_LABEL: Record<LedgerPosition, string> = {
  inside_contiguous_firm: "Inside the contiguous firm frontier",
  at_risk: "Promise impaired, recorded as at risk",
  beyond_cutoff: "Beyond the approved cutoff",
  forecast_only: "Forecast only, never a commitment",
  unknown: "Not determinable from the projection",
};

export interface ClaimContext {
  readonly claimId: string;
  /** The recorded sequence this context was resolved at. */
  readonly basisSeq: number;
  readonly credentialCode: string | null;
  readonly ledgerPosition: LedgerPosition;
  readonly policyVersion: Metric<number>;
  readonly cutoffThrough: string | null;
  readonly cutoffApprovedBy: string | null;
  readonly relatedIncidentIds: readonly string[];
  readonly staffActions: readonly { readonly seq: number; readonly actor: string; readonly role: string; readonly narrative: string }[];
  readonly toldTheParty: readonly { readonly seq: number; readonly broadcastId: string; readonly status: string; readonly body: string }[];
  readonly reachabilityCaveat: string;
}

function ordinalOf(code: string | null): number | null {
  if (code === null || code === "") return null;
  const match = /(\d+)\s*$/.exec(code);
  if (match === null) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) ? n : null;
}

export function resolveLedgerPosition(
  credentialCode: string | null,
  state: ConsoleProjection,
): LedgerPosition {
  if (credentialCode === null) return "unknown";
  const ledger = state.ledger;
  const mine = ordinalOf(credentialCode);
  if (mine === null) {
    return ledger.atRisk.includes(credentialCode) ? "at_risk" : "unknown";
  }
  const cutoff = ordinalOf(ledger.cutoffThrough);
  const firm = ordinalOf(ledger.contiguousFirmThrough);

  // Order matters. "Beyond an approved cutoff" is a stronger and more specific
  // statement than "at risk": one is a decision a named person took, the other
  // is a condition the ledger observed. A party who is both should be told the
  // first, because that is the thing that was actually decided about them.
  if (cutoff !== null && mine > cutoff) return "beyond_cutoff";
  if (ledger.atRisk.includes(credentialCode)) return "at_risk";
  if (firm !== null && mine <= firm) return "inside_contiguous_firm";
  return "forecast_only";
}

/**
 * Resolve everything the register can say about one claim, from the projection
 * as of the sequence the claim was opened at. Nothing is read from the current
 * projection: a claim is assessed against the state that governed the party,
 * not against the state after the fact.
 */
export function resolveClaimContext(claim: ClaimRecord, state: ConsoleProjection): ClaimContext {
  const basisSeq = state.throughSeq;
  const relatedIncidentIds: string[] = [];
  const staffActions: { seq: number; actor: string; role: string; narrative: string }[] = [];

  for (const incident of state.incidents) {
    const coversTheSequence =
      claim.incidentSeq !== null &&
      claim.incidentSeq >= incident.openedAtSeq &&
      (incident.closedAtSeq === null || claim.incidentSeq <= incident.closedAtSeq);
    if (coversTheSequence) {
      relatedIncidentIds.push(incident.id);
      for (const activity of incident.activities) {
        staffActions.push({
          seq: activity.seq,
          actor: activity.actor,
          role: activity.role,
          narrative: activity.narrative,
        });
      }
    }
  }
  staffActions.sort((a, b) => a.seq - b.seq);

  const toldTheParty: { seq: number; broadcastId: string; status: string; body: string }[] = [];
  for (const broadcast of state.comms.broadcasts) {
    for (const attempt of broadcast.attempts) {
      toldTheParty.push({
        seq: attempt.seq,
        broadcastId: broadcast.id,
        status: attempt.status,
        body: broadcast.body,
      });
    }
  }
  toldTheParty.sort((a, b) => a.seq - b.seq);

  return {
    claimId: claim.id,
    basisSeq,
    credentialCode: claim.credentialCode,
    ledgerPosition: resolveLedgerPosition(claim.credentialCode, state),
    policyVersion:
      state.policyVersion > 0
        ? measured(state.policyVersion, "OBSERVED", {
            inputSeqs: [basisSeq],
            caveat: "The version in force at the sequence this claim was opened at, not the latest version.",
          })
        : unavailable("not_measured", "No policy version was in force at this sequence."),
    cutoffThrough: state.ledger.cutoffThrough,
    cutoffApprovedBy: state.ledger.cutoffApprovedBy,
    relatedIncidentIds,
    staffActions,
    toldTheParty,
    reachabilityCaveat:
      state.comms.deliveryConfirmed.kind === "measured"
        ? "Delivery confirmation exists for this launch; check the communications section for whether it covers this party."
        : "No adapter in this launch can confirm receipt. A broadcast listed here was sent or announced; it is not evidence that this particular party received it.",
  };
}

export function currentStatus(claim: ClaimRecord): ClaimStatus {
  return claim.history.length > 0 ? claim.history[claim.history.length - 1].status : claim.status;
}

export function isTerminal(status: ClaimStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/** Status transitions the register allows. A closed claim reopens only by a new entry. */
export const ALLOWED_TRANSITIONS: Record<ClaimStatus, readonly ClaimStatus[]> = {
  open: ["evidence_gathering", "referred_to_brand", "referred_to_insurer", "resolved_no_action", "withdrawn"],
  evidence_gathering: [
    "referred_to_brand",
    "referred_to_insurer",
    "resolved_remedy_offered",
    "resolved_no_action",
    "withdrawn",
  ],
  referred_to_brand: ["referred_to_insurer", "resolved_remedy_offered", "resolved_no_action", "withdrawn"],
  referred_to_insurer: ["resolved_remedy_offered", "resolved_no_action", "withdrawn"],
  resolved_remedy_offered: ["open"],
  resolved_no_action: ["open"],
  withdrawn: ["open"],
};

export function canTransition(from: ClaimStatus, to: ClaimStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

// ---------------------------------------------------------------------------
// Demo register
// ---------------------------------------------------------------------------

/**
 * Four claims for the demo launch. Each one is opened at a recorded sequence,
 * so the register resolves it against the state that actually governed the
 * party rather than against the end of the stream.
 */
export const DEMO_CLAIMS: readonly ClaimRecord[] = [
  {
    id: "CLM-001",
    kind: "lost_position",
    credentialCode: "CR-0291",
    narrative:
      "Party queued from 05:40 holding CR-0291 and was told at the barrier that no unit would be available. Asks why a position was issued at all if it could be taken away.",
    openedAtSeq: 469,
    incidentSeq: 452,
    status: "referred_to_brand",
    assignedTo: "Maya Chen",
    history: [
      { seq: 469, status: "open", actor: "J. Okafor", note: "Taken at the barrier, party calm, contact details left with the supervisor." },
      { seq: 474, status: "evidence_gathering", actor: "Maya Chen", note: "Pulled the ledger position and the cutoff approval." },
      {
        seq: 486,
        status: "referred_to_brand",
        actor: "Maya Chen",
        note: "The position was lost because the brand withdrew released stock, not because of a queue error. Bundle sent to Rook with the withdrawal record.",
      },
    ],
    evidence: [
      { id: "E-1", label: "Inventory withdrawal", kind: "event", seq: 452, detail: "76 units withdrawn from lot L-2 after release to saleable." },
      { id: "E-2", label: "Cutoff approval", kind: "event", seq: 468, detail: "Cutoff through CR-0248 approved by a named authority with a reason." },
      { id: "E-3", label: "Queue broadcast", kind: "broadcast", seq: 462, detail: "Manual announcement logged, observed by J. Okafor in Z-SWITCH." },
    ],
  },
  {
    id: "CLM-002",
    kind: "injury",
    credentialCode: "CR-0117",
    narrative:
      "Grazed hand at barrier 4 during the switchback overflow. Treated on site, declined further care, returned to the line and was served.",
    openedAtSeq: 466,
    incidentSeq: 441,
    status: "referred_to_insurer",
    assignedTo: "Priya Nadar",
    history: [
      { seq: 466, status: "open", actor: "M. Rivera", note: "Logged on the medic handheld after it regained signal. Party declined further care." },
      { seq: 470, status: "evidence_gathering", actor: "Priya Nadar", note: "Attached the incident chronology and the barrier reset entry." },
      {
        seq: 495,
        status: "referred_to_insurer",
        actor: "Priya Nadar",
        note: "Referred as a matter of course because it is a personal injury. No liability position is taken by this register.",
      },
    ],
    evidence: [
      { id: "E-4", label: "Incident INC-001 chronology", kind: "incident", seq: 440, detail: "Queue overflow, S3, four activity entries with actor and role." },
      { id: "E-5", label: "Medic activity entry", kind: "event", seq: 466, detail: "Recorded 25 sequences after it occurred: the handheld had no signal in the bay approach." },
      { id: "E-6", label: "Barrier reset", kind: "event", seq: 448, detail: "Barrier 4 reset and staked; line re-formed." },
    ],
  },
  {
    id: "CLM-003",
    kind: "denied_purchase",
    credentialCode: "CR-0249",
    narrative:
      "First position behind the approved cutoff. Party asks to be served on the grounds that they were inside the forecast all morning.",
    openedAtSeq: 471,
    incidentSeq: 468,
    status: "resolved_no_action",
    assignedTo: "Maya Chen",
    history: [
      { seq: 471, status: "open", actor: "J. Okafor", note: "Raised at the barrier immediately after the cutoff was announced." },
      {
        seq: 480,
        status: "resolved_no_action",
        actor: "Maya Chen",
        note: "The party was inside the forecast, never inside the contiguous firm frontier. The distinction was on the published rules and on the pass. No override granted, so the frontier is unchanged for everybody behind them.",
      },
    ],
    evidence: [
      { id: "E-7", label: "Ledger position at open", kind: "event", seq: 471, detail: "CR-0249 recorded as at risk, one position beyond the contiguous firm frontier." },
      { id: "E-8", label: "Policy version in force", kind: "event", seq: 465, detail: "Policy v3, including the forecast-is-not-a-promise rule." },
    ],
  },
  {
    id: "CLM-004",
    kind: "complaint",
    credentialCode: null,
    narrative:
      "Anonymous complaint received through the brand: says no announcement was heard about the withdrawal at the rear of the line.",
    openedAtSeq: 490,
    incidentSeq: 459,
    status: "evidence_gathering",
    assignedTo: "Maya Chen",
    history: [
      { seq: 490, status: "open", actor: "Rook brand team", note: "Forwarded by the client with no credential attached." },
      {
        seq: 498,
        status: "evidence_gathering",
        actor: "Maya Chen",
        note: "The queue-wide dispatch failed at sequence 459 and stays on the record. A hand announcement was logged at 462 with an observer, but nothing in this system can show it reached the rear of the line. That is the honest answer and it is in the report.",
      },
    ],
    evidence: [
      { id: "E-9", label: "Failed dispatch", kind: "event", seq: 459, detail: "Permanent adapter failure on the queue-wide segment. Never removed by the later announcement." },
      { id: "E-10", label: "Manual announcement", kind: "event", seq: 462, detail: "Announced by hand, observed by J. Okafor in Z-SWITCH." },
      { id: "E-11", label: "Delivery confirmation", kind: "external", seq: null, detail: "Unavailable. No adapter in this launch can confirm receipt." },
    ],
  },
];
