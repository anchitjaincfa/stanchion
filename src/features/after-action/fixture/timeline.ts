/**
 * The golden fixture, expressed as a fold over recorded sequences.
 *
 * Why this exists inside the after-action feature at all: the report, the
 * replay scrubber and the tests all need to ask "what was true at sequence N?"
 * and get the same answer every time. The runtime projection service answers
 * that question in production. This module answers it when the service is not
 * reachable — on a branch preview before the runtime workstream lands, and in
 * the unit tests, which must not depend on a database.
 *
 * Three properties are load-bearing:
 *
 *  - It is a pure function of the sequence. No clock read, no randomness, no
 *    memo that could make a second call differ from the first. The two banned
 *    non-deterministic calls named in OWNERSHIP.yml do not appear anywhere in
 *    this workstream.
 *  - It is monotone in the fold, not in the wall clock. One incident activity
 *    is deliberately recorded at sequence 466 carrying an `occurredAt` from
 *    around sequence 441, because a handheld went offline and reconnected. Any
 *    consumer that sorts on `occurredAt` will visibly tell the story in an
 *    order that never happened; the report and the chronology sort on `seq`.
 *  - It never invents a number it has no basis for. There is no admitted
 *    count, no concurrent queue depth and no clocked staff time in this
 *    fixture, because the frozen `ConsoleProjection` has nowhere to put them.
 *    Those sections of the report render as unavailable, which is the truth.
 */
import type {
  ClientProjection,
  ConsoleProjection,
  IncidentProjection,
  InventoryProjection,
  PromiseLedgerProjection,
  ReadinessProjection,
  StationProjection,
  ZoneProjection,
} from "../../../contracts/projections";
import { PROJECTOR_VERSION } from "../../../contracts/projections";
import type {
  DispatchStatus,
  IncidentSeverity,
  InventoryState,
  LaunchPhase,
  ZoneState,
} from "../../../contracts/events";
import type { Metric } from "../../../kernel/ports/provenance";
import { measured, unavailable } from "../../../kernel/ports/provenance";
import { waitDistributionMetric } from "../wait-stats";

export const FIXTURE_LAUNCH_ID = "cinder-rook-la";
export const FIXTURE_LAUNCH_NAME = "Cinder x Rook — LA flagship drop";
export const FIXTURE_GENERATION = 1;

/**
 * Sequence-to-instant mapping.
 *
 * Recorded instants are evidence, never an ordering key, so the mapping is a
 * flat 20 seconds per sequence: it exists so the document can print a time
 * beside a row, not so anything can sort by it.
 */
export const SEQ_EPOCH_MS = Date.parse("2026-08-29T12:00:00.000Z");
export const SEQ_STEP_MS = 20000;

export function seqInstant(seq: number): string {
  return new Date(SEQ_EPOCH_MS + seq * SEQ_STEP_MS).toISOString();
}

export const HEAD_SEQ = 514;
export const FIRST_SEQ = 1;

// ---------------------------------------------------------------------------
// The stream
// ---------------------------------------------------------------------------

export interface CheckInBatch {
  readonly seq: number;
  readonly count: number;
  readonly zoneId: string;
}

/** Ten anonymous check-in batches. No personal data is recorded at the gate. */
export const CHECK_IN_BATCHES: readonly CheckInBatch[] = [
  { seq: 40, count: 48, zoneId: "Z-ENTRY" },
  { seq: 78, count: 96, zoneId: "Z-ENTRY" },
  { seq: 112, count: 102, zoneId: "Z-ENTRY" },
  { seq: 150, count: 88, zoneId: "Z-ENTRY" },
  { seq: 186, count: 76, zoneId: "Z-ENTRY" },
  { seq: 221, count: 64, zoneId: "Z-ENTRY" },
  { seq: 258, count: 58, zoneId: "Z-ENTRY" },
  { seq: 294, count: 52, zoneId: "Z-ENTRY" },
  { seq: 330, count: 58, zoneId: "Z-ENTRY" },
  { seq: 354, count: 42, zoneId: "Z-ENTRY" },
];

/** One `CounterCorrected` well after the version 1 basis. This is what makes
 *  version 2 of the report necessary, and what version 1 must not absorb. */
export const CHECK_IN_CORRECTION = {
  seq: 508,
  correctsSeq: 354,
  priorCount: 42,
  correctedCount: 37,
  actor: "R. Ellis",
  reason: "Duplicate scan batch submitted by the gate 3 handheld after it reconnected.",
} as const;

export const WAIT_SAMPLES_SEQ = 355;
/** Twelve staff-taken point samples, in minutes, as recorded. */
export const WAIT_SAMPLES_MIN: readonly number[] = [21, 19, 17, 26, 14, 23, 16, 29, 18, 25, 15, 20];

export interface PromiseBlock {
  readonly seq: number;
  readonly throughIndex: number;
  readonly unitsReserved: number;
}

export const PROMISE_BLOCKS: readonly PromiseBlock[] = [
  { seq: 130, throughIndex: 120, unitsReserved: 100 },
  { seq: 210, throughIndex: 240, unitsReserved: 100 },
  { seq: 300, throughIndex: 340, unitsReserved: 80 },
];

export const CREDENTIAL_PREFIX = "CR-";
export function credentialCode(index: number): string {
  return CREDENTIAL_PREFIX + String(index).padStart(4, "0");
}

export const SEQ = {
  expectedInventorySet: 12,
  zoneGraphPublished: 24,
  policyV1: 60,
  inventoryReceived: 96,
  inventoryInspected: 104,
  inventoryReleased: 118,
  riskRegister: 150,
  staffingPlan: 180,
  crewRoster: 190,
  policyV2: 220,
  scriptV1: 240,
  readinessPassed: 340,
  scriptV2: 344,
  doorsOpen: 348,
  doorsOpenBroadcastApproved: 349,
  doorsOpenBroadcastAttempted: 350,
  incidentOpened: 440,
  overflowOpened: 441,
  incidentActivity2: 448,
  inventoryWithdrawn: 452,
  uncertaintyRaised: 453,
  backingImpaired: 454,
  cutoffActionRaised: 455,
  entryHeld: 456,
  crisisBroadcastApproved: 457,
  crisisDispatchAttempted: 458,
  crisisDispatchFailed: 459,
  manualAnnouncementRequired: 460,
  manualAnnouncementLogged: 462,
  scriptV3: 463,
  scriptAcknowledged: 464,
  policyV3: 465,
  /** Recorded late by a handheld that had been offline. See `occurredAt` below. */
  incidentActivityOffline: 466,
  incidentClosed: 467,
  cutoffApproved: 468,
  entryConstrained: 469,
  uncertaintyCleared: 470,
  responseCompleted: 471,
  v1FreezeRequested: 472,
  v1Frozen: 473,
  launchClosed: 472,
  correction: 508,
  v2FreezeRequested: 513,
  v2Frozen: 514,
} as const;

/** The sequence the offline handheld's activity actually happened at. */
export const OFFLINE_ACTIVITY_OCCURRED_AT_SEQ = 441;

export const INVENTORY_EXPECTED_UNITS = 420;
export const INVENTORY_RECEIVED_UNITS = 386;
export const INVENTORY_WITHDRAWN_UNITS = 76;
export const RESERVED_UNITS_TOTAL = 280;
export const FIRM_CONTIGUOUS_INDEX_AFTER_WITHDRAWAL = 248;

export const APPROVERS = {
  cutoff: "Maya Chen",
  inventory: "Dev Raman",
  safety: "Priya Nadar",
  reportSignatory: "Maya Chen",
} as const;

// ---------------------------------------------------------------------------
// Fold
// ---------------------------------------------------------------------------

function checkedInThrough(seq: number): { total: number; lastBatchSeq: number | null } {
  let total = 0;
  let lastBatchSeq: number | null = null;
  for (const batch of CHECK_IN_BATCHES) {
    if (batch.seq > seq) break;
    let count = batch.count;
    if (
      batch.seq === CHECK_IN_CORRECTION.correctsSeq &&
      seq >= CHECK_IN_CORRECTION.seq
    ) {
      count = CHECK_IN_CORRECTION.correctedCount;
    }
    total += count;
    lastBatchSeq = batch.seq;
  }
  return { total, lastBatchSeq };
}

export function checkedInMetric(seq: number): Metric<number> {
  const { total, lastBatchSeq } = checkedInThrough(seq);
  if (lastBatchSeq === null) {
    return unavailable(
      "not_measured",
      "No check-in batch has been recorded at or before this sequence. This is not a headcount of zero.",
    );
  }
  const corrected = seq >= CHECK_IN_CORRECTION.seq;
  return measured(total, "OBSERVED", {
    inputSeqs: corrected ? [lastBatchSeq, CHECK_IN_CORRECTION.seq] : [lastBatchSeq],
    caveat: corrected
      ? "Corrected at sequence " +
        String(CHECK_IN_CORRECTION.seq) +
        " by " +
        CHECK_IN_CORRECTION.actor +
        ". Prior recorded value was " +
        String(total + (CHECK_IN_CORRECTION.priorCount - CHECK_IN_CORRECTION.correctedCount)) +
        ". Reason: " +
        CHECK_IN_CORRECTION.reason
      : undefined,
  });
}

export function waitMetric(seq: number): Metric<{
  min: number;
  median: number;
  p90: number;
  max: number;
  samples: number;
}> {
  if (seq < WAIT_SAMPLES_SEQ) {
    return unavailable("not_measured", "No wait samples had been recorded at this sequence.");
  }
  return waitDistributionMetric(WAIT_SAMPLES_MIN, [WAIT_SAMPLES_SEQ]);
}

function reservedUnits(seq: number): number {
  let units = 0;
  for (const block of PROMISE_BLOCKS) {
    if (block.seq <= seq) units += block.unitsReserved;
  }
  return units;
}

function issuedThroughIndex(seq: number): number {
  let index = 0;
  for (const block of PROMISE_BLOCKS) {
    if (block.seq <= seq) index = block.throughIndex;
  }
  return index;
}

function inventoryByState(seq: number): Record<InventoryState, number> {
  const received = seq >= SEQ.inventoryReceived ? INVENTORY_RECEIVED_UNITS : 0;
  const inspectedPhase = seq >= SEQ.inventoryInspected && seq < SEQ.inventoryReleased;
  const releasedPhase = seq >= SEQ.inventoryReleased;
  const reserved = releasedPhase ? reservedUnits(seq) : 0;
  const withdrawn = seq >= SEQ.inventoryWithdrawn ? INVENTORY_WITHDRAWN_UNITS : 0;
  const saleable = releasedPhase ? received - reserved - withdrawn : 0;
  return {
    expected: seq >= SEQ.expectedInventorySet ? INVENTORY_EXPECTED_UNITS : 0,
    received: seq >= SEQ.inventoryReceived && seq < SEQ.inventoryInspected ? received : 0,
    inspected: inspectedPhase ? received : 0,
    saleable,
    reserved,
    redeemed: 0,
    held: 0,
    damaged: 0,
    staff_allocated: 0,
    withdrawn,
  };
}

function inventoryLots(seq: number): InventoryProjection["lots"] {
  const byState = inventoryByState(seq);
  const variantId = "CINDER-ROOK-BLK";
  const rows: { lotId: string; variantId: string; state: InventoryState; units: number }[] = [];
  const push = (lotId: string, state: InventoryState, units: number): void => {
    if (units > 0) rows.push({ lotId, variantId, state, units });
  };
  // Nothing is on the floor before the receiving event. An empty lot list is
  // the correct answer here, not a list of zero-unit rows.
  if (seq < SEQ.inventoryReceived) return rows;
  if (byState.received > 0) {
    push("L-1", "received", 200);
    push("L-2", "received", 186);
    return rows;
  }
  if (byState.inspected > 0) {
    push("L-1", "inspected", 200);
    push("L-2", "inspected", 186);
    return rows;
  }
  // Reservations draw from L-1 first, then L-2. Withdrawal took lot L-2 stock.
  const reserved = byState.reserved;
  const reservedFromL1 = Math.min(200, reserved);
  const reservedFromL2 = reserved - reservedFromL1;
  push("L-1", "reserved", reservedFromL1);
  push("L-1", "saleable", 200 - reservedFromL1);
  push("L-2", "reserved", reservedFromL2);
  push("L-2", "withdrawn", byState.withdrawn);
  push("L-2", "saleable", 186 - reservedFromL2 - byState.withdrawn);
  return rows;
}

function inventoryProjection(seq: number): InventoryProjection {
  const uncertain = seq >= SEQ.uncertaintyRaised && seq < SEQ.uncertaintyCleared;
  const lastCountSeq =
    seq >= SEQ.inventoryWithdrawn
      ? SEQ.inventoryWithdrawn
      : seq >= SEQ.inventoryInspected
        ? SEQ.inventoryInspected
        : null;
  return {
    byState: inventoryByState(seq),
    lots: inventoryLots(seq),
    countAgeSec: lastCountSeq === null ? null : (seq - lastCountSeq) * (SEQ_STEP_MS / 1000),
    uncertain,
    uncertaintyReasons: uncertain
      ? [
          "76 units withdrawn from lot L-2 for a brand quality hold at sequence 452; the floor count has not been re-reconciled.",
        ]
      : [],
  };
}

function ledgerProjection(seq: number): PromiseLedgerProjection {
  const issued = issuedThroughIndex(seq);
  const withdrawn = seq >= SEQ.inventoryWithdrawn;
  const firmIndex = withdrawn ? Math.min(issued, FIRM_CONTIGUOUS_INDEX_AFTER_WITHDRAWAL) : issued;
  const atRisk: string[] = [];
  if (withdrawn) {
    for (let i = firmIndex + 1; i <= issued; i += 1) atRisk.push(credentialCode(i));
  }
  const reserved = reservedUnits(seq);
  const open = seq >= SEQ.doorsOpen;
  const cutoff = seq >= SEQ.cutoffApproved;
  return {
    forecast: {
      lowThrough: !open ? null : withdrawn ? credentialCode(240) : credentialCode(300),
      centralThrough: !open ? null : withdrawn ? credentialCode(262) : credentialCode(340),
      highThrough: !open ? null : withdrawn ? credentialCode(288) : credentialCode(340),
      basisSeq: seq,
      throughputMethod:
        "qr_handheld_scan, p20 of the trailing six valid five-minute observed buckets",
      observationAgeSec: seq >= WAIT_SAMPLES_SEQ ? (seq - WAIT_SAMPLES_SEQ) * (SEQ_STEP_MS / 1000) : null,
    },
    contiguousFirmThrough: firmIndex > 0 ? credentialCode(firmIndex) : null,
    firmExceptions: [],
    atRisk,
    atRiskCount: atRisk.length,
    inventoryUncertain: seq >= SEQ.uncertaintyRaised && seq < SEQ.uncertaintyCleared,
    unresolvedOrder: false,
    safetyBuffer: measured(Math.ceil(reserved * 0.085), "DERIVED", {
      formula: "ceil(0.085 x reserved units), the buffer tier for a floor count under 30 minutes old",
      inputSeqs: seq >= SEQ.inventoryWithdrawn ? [SEQ.inventoryReleased, SEQ.inventoryWithdrawn] : [SEQ.inventoryReleased],
      observationAgeSec:
        seq >= SEQ.inventoryInspected
          ? (seq - (seq >= SEQ.inventoryWithdrawn ? SEQ.inventoryWithdrawn : SEQ.inventoryInspected)) *
            (SEQ_STEP_MS / 1000)
          : undefined,
      caveat: "A buffer is withheld from promising. It is not stock that has gone missing.",
    }),
    cutoffThrough: cutoff ? credentialCode(FIRM_CONTIGUOUS_INDEX_AFTER_WITHDRAWAL) : null,
    cutoffApprovedBy: cutoff ? APPROVERS.cutoff : null,
    cutoffAuthority: cutoff ? "CUTOFF_APPROVER" : null,
  };
}

interface ZoneSpecRow {
  readonly id: string;
  readonly label: string;
  readonly type: ZoneProjection["type"];
  readonly areaSqFt: number;
  readonly requiresAttendant: boolean;
  readonly capacity: Metric<number>;
}

const ZONE_SPECS: readonly ZoneSpecRow[] = [
  {
    id: "Z-ENTRY",
    label: "Entry pen",
    type: "entry",
    areaSqFt: 1200,
    requiresAttendant: true,
    capacity: measured(150, "DERIVED", {
      formula: "floor(1200 usable ft² / 8 ft² per person)",
      inputSeqs: [SEQ.zoneGraphPublished],
      source: "contracts/reference/crowd-density.json, standing queue planning default",
      caveat: "A planning capacity. Stanchion does not measure density and does not certify occupancy.",
    }),
  },
  {
    id: "Z-SWITCH",
    label: "Switchback",
    type: "switchback",
    areaSqFt: 3400,
    requiresAttendant: true,
    capacity: measured(425, "DERIVED", {
      formula: "floor(3400 usable ft² / 8 ft² per person)",
      inputSeqs: [SEQ.zoneGraphPublished],
      source: "contracts/reference/crowd-density.json, standing queue planning default",
      caveat: "A planning capacity. Stanchion does not measure density and does not certify occupancy.",
    }),
  },
  {
    id: "Z-OVERFLOW",
    label: "Overflow holding",
    type: "overflow",
    areaSqFt: 2200,
    requiresAttendant: true,
    capacity: measured(275, "DERIVED", {
      formula: "floor(2200 usable ft² / 8 ft² per person)",
      inputSeqs: [SEQ.zoneGraphPublished],
      source: "contracts/reference/crowd-density.json, standing queue planning default",
      caveat: "A planning capacity. Stanchion does not measure density and does not certify occupancy.",
    }),
  },
  {
    id: "Z-ACCESS",
    label: "Accessible lane",
    type: "accessible",
    areaSqFt: 600,
    requiresAttendant: true,
    capacity: measured(75, "DERIVED", {
      formula: "floor(600 usable ft² / 8 ft² per person)",
      inputSeqs: [SEQ.zoneGraphPublished],
      source: "contracts/reference/crowd-density.json, standing queue planning default",
      caveat: "A planning capacity. Stanchion does not measure density and does not certify occupancy.",
    }),
  },
  {
    id: "Z-FLOOR",
    label: "Sales floor",
    type: "sales_floor",
    areaSqFt: 2800,
    requiresAttendant: false,
    capacity: measured(93, "DERIVED", {
      formula: "floor(2800 gross ft² / 30 ft² per person, NFPA 101 mercantile street floor)",
      inputSeqs: [SEQ.zoneGraphPublished],
      source: "contracts/reference/crowd-density.json, nfpa_occupant_load",
      caveat:
        "The 30 ft² gross factor is tagged INDUSTRY-PRACTICE in the reference contract and was not re-verified against the primary table. Confirm with the authority having jurisdiction.",
    }),
  },
  {
    id: "Z-EXIT",
    label: "Exit route",
    type: "exit",
    areaSqFt: 900,
    requiresAttendant: true,
    capacity: unavailable(
      "not_applicable",
      "Egress capacity is governed by exit width and travel distance, not floor area. Stanchion does not compute it.",
    ),
  },
];

function zoneState(id: string, seq: number): { state: ZoneState; by?: string; reason?: string } {
  if (id === "Z-ENTRY") {
    if (seq >= SEQ.entryConstrained) {
      return {
        state: "constrained",
        by: APPROVERS.safety,
        reason: "Metering entry after the cutoff so the remaining line clears in an orderly way.",
      };
    }
    if (seq >= SEQ.entryHeld) {
      return {
        state: "hold",
        by: APPROVERS.safety,
        reason: "Stock withdrawn mid-drop; entry held while the promise position is re-established.",
      };
    }
    if (seq >= SEQ.doorsOpen) {
      return { state: "open", by: APPROVERS.safety, reason: "Doors open." };
    }
    return { state: "hold", by: APPROVERS.safety, reason: "Not yet open." };
  }
  if (id === "Z-OVERFLOW") {
    if (seq >= SEQ.overflowOpened) {
      return {
        state: "open",
        by: APPROVERS.safety,
        reason: "Overflow opened to relieve the switchback after the queue overflow incident.",
      };
    }
    return { state: "hold", by: APPROVERS.safety, reason: "Held in reserve." };
  }
  if (seq >= SEQ.doorsOpen) return { state: "open", by: APPROVERS.safety, reason: "Doors open." };
  return { state: "hold", by: APPROVERS.safety, reason: "Not yet open." };
}

function zonesProjection(seq: number): readonly ZoneProjection[] {
  if (seq < SEQ.zoneGraphPublished) return [];
  return ZONE_SPECS.map((spec) => {
    const s = zoneState(spec.id, seq);
    return {
      id: spec.id,
      label: spec.label,
      type: spec.type,
      state: s.state,
      capacity: spec.capacity,
      areaSqFt: spec.areaSqFt,
      requiresAttendant: spec.requiresAttendant,
      stateChangedBy: s.by,
      stateReason: s.reason,
    };
  });
}

interface ActivityRow {
  readonly seq: number;
  readonly occurredAtSeq: number;
  readonly actor: string;
  readonly role: string;
  readonly narrative: string;
}

const INCIDENT_ACTIVITIES: readonly ActivityRow[] = [
  {
    seq: SEQ.incidentOpened,
    occurredAtSeq: SEQ.incidentOpened,
    actor: "J. Okafor",
    role: "line_captain",
    narrative:
      "Queue overflowed the switchback into the loading bay approach. Barrier 4 pushed out of line by roughly two metres. No injuries observed.",
  },
  {
    seq: SEQ.overflowOpened,
    occurredAtSeq: SEQ.overflowOpened,
    actor: APPROVERS.safety,
    role: "crowd_manager",
    narrative: "Overflow holding zone opened. Two crowd managers redeployed to the bay approach.",
  },
  {
    seq: SEQ.incidentActivity2,
    occurredAtSeq: SEQ.incidentActivity2,
    actor: "J. Okafor",
    role: "line_captain",
    narrative: "Barrier 4 reset and staked. Line re-formed behind it. Flow restored.",
  },
  {
    // Recorded 25 sequences after it happened: the handheld had no signal in the
    // bay approach and submitted on reconnect. Ordering follows `seq`, and the
    // gap between the two is shown rather than smoothed away.
    seq: SEQ.incidentActivityOffline,
    occurredAtSeq: OFFLINE_ACTIVITY_OCCURRED_AT_SEQ,
    actor: "M. Rivera",
    role: "medic",
    narrative:
      "Attended one guest for a grazed hand at barrier 4. Dressing applied, guest declined further care and returned to the line. Submitted late: handheld had no signal in the bay approach.",
  },
];

function incidentsProjection(seq: number): readonly IncidentProjection[] {
  if (seq < SEQ.incidentOpened) return [];
  const activities = INCIDENT_ACTIVITIES.filter((a) => a.seq <= seq).map((a) => ({
    seq: a.seq,
    occurredAt: seqInstant(a.occurredAtSeq),
    actor: a.actor,
    role: a.role,
    narrative: a.narrative,
  }));
  const closed = seq >= SEQ.incidentClosed;
  return [
    {
      id: "INC-001",
      severity: "S3" as IncidentSeverity,
      zoneId: "Z-SWITCH",
      kind: "queue_overflow",
      open: !closed,
      openedAtSeq: SEQ.incidentOpened,
      closedAtSeq: closed ? SEQ.incidentClosed : null,
      activities,
    },
  ];
}

function dispatchStatusFor(seq: number, broadcastId: string): DispatchStatus {
  if (broadcastId === "B-DOORS") {
    if (seq >= SEQ.doorsOpenBroadcastAttempted) return "accepted_delivery_unverified";
    return "approved";
  }
  if (seq >= SEQ.manualAnnouncementLogged) return "announced_manually";
  if (seq >= SEQ.crisisDispatchFailed) return "failed";
  if (seq >= SEQ.crisisDispatchAttempted) return "attempted";
  return "approved";
}

function commsProjection(seq: number): ConsoleProjection["comms"] {
  const broadcasts: ConsoleProjection["comms"]["broadcasts"][number][] = [];

  if (seq >= SEQ.doorsOpenBroadcastApproved) {
    const attempts: { seq: number; status: DispatchStatus; detail: string }[] = [];
    if (seq >= SEQ.doorsOpenBroadcastAttempted) {
      attempts.push({
        seq: SEQ.doorsOpenBroadcastAttempted,
        status: "accepted_delivery_unverified",
        detail:
          "The simulated adapter accepted the payload. Acceptance is not receipt: no delivery receipt exists for this send.",
      });
    }
    broadcasts.push({
      id: "B-DOORS",
      audience: "queue_public",
      body: "Doors are open. Have your code ready. Staff will call positions in blocks; please stay in your place in line.",
      approvedBy: APPROVERS.cutoff,
      status: dispatchStatusFor(seq, "B-DOORS"),
      adapter: seq >= SEQ.doorsOpenBroadcastAttempted ? "SIMULATED" : null,
      attempts,
    });
  }

  if (seq >= SEQ.crisisBroadcastApproved) {
    const attempts: { seq: number; status: DispatchStatus; detail: string }[] = [];
    if (seq >= SEQ.crisisDispatchAttempted) {
      attempts.push({
        seq: SEQ.crisisDispatchAttempted,
        status: "attempted",
        detail: "Queue-wide send submitted to the simulated adapter.",
      });
    }
    if (seq >= SEQ.crisisDispatchFailed) {
      attempts.push({
        seq: SEQ.crisisDispatchFailed,
        status: "failed",
        detail:
          "Adapter returned a permanent failure for the queue-wide segment. This attempt stays on the record even though the message was later announced by hand.",
      });
    }
    if (seq >= SEQ.manualAnnouncementLogged) {
      attempts.push({
        seq: SEQ.manualAnnouncementLogged,
        status: "announced_manually",
        detail:
          "Announced by hand through the PA and repeated down the line by four staff. Observed by J. Okafor in Z-SWITCH.",
      });
    }
    broadcasts.push({
      id: "B-CUTOFF",
      audience: "queue_public",
      body: "Stock has been withdrawn by the brand. Positions through CR-0248 are still firmly held. Everyone behind that position is no longer promised a unit today. Staff are coming down the line now.",
      approvedBy: APPROVERS.cutoff,
      status: dispatchStatusFor(seq, "B-CUTOFF"),
      adapter: seq >= SEQ.crisisDispatchAttempted ? "SIMULATED" : null,
      attempts,
    });
  }

  return {
    broadcasts,
    deliveryConfirmed: unavailable(
      "not_measured",
      "No adapter in this launch can confirm receipt. Acceptance by a gateway is not delivery, and the report will not report it as such.",
    ),
    failed: seq >= SEQ.crisisDispatchFailed ? 1 : 0,
    manualAnnouncementsObserved: seq >= SEQ.manualAnnouncementLogged ? 1 : 0,
    staffAcknowledgements: seq >= SEQ.scriptAcknowledged ? 1 : 0,
  };
}

export interface StaffingBucket {
  readonly role: string;
  readonly fromHour: string;
  readonly toHour: string;
  readonly required: number;
  readonly assigned: number;
  readonly standby: number;
}

export const STAFFING_BUCKETS: readonly StaffingBucket[] = [
  { role: "line_captain", fromHour: "05:00", toHour: "13:00", required: 4, assigned: 4, standby: 1 },
  { role: "crowd_manager", fromHour: "05:00", toHour: "13:00", required: 3, assigned: 3, standby: 1 },
  { role: "security", fromHour: "05:00", toHour: "13:00", required: 8, assigned: 8, standby: 2 },
  { role: "check_in", fromHour: "06:00", toHour: "12:00", required: 6, assigned: 5, standby: 1 },
  { role: "medic", fromHour: "06:00", toHour: "14:00", required: 1, assigned: 1, standby: 0 },
];

function staffingProjection(seq: number): ConsoleProjection["staffing"] {
  const published = seq >= SEQ.staffingPlan;
  return {
    buckets: published ? STAFFING_BUCKETS : [],
    crowdManagerRequirement: published
      ? measured(3, "STANDARD", {
          formula: "ceil(planned indoor occupant load 620 / 250)",
          inputSeqs: [SEQ.zoneGraphPublished, SEQ.staffingPlan],
          source: "NFPA 101 §12.7.6 / §13.7.6 via contracts/reference/staffing.json",
          caveat:
            "A fire and life-safety requirement against the indoor occupant load, legally distinct from private security staffing. It is not a headcount for the outdoor queue.",
        })
      : unavailable("not_measured", "No staffing plan had been published at this sequence."),
    securityGuidance: published
      ? measured({ low: 7, high: 14 }, "INDUSTRY-PRACTICE", {
          formula: "attendance / 100 to attendance / 50, moderate activation band",
          inputSeqs: [SEQ.staffingPlan],
          source: "contracts/reference/staffing.json securityRatioGuidance",
          caveat:
            "A starting range from security-industry sources. Not law, not a risk assessment, and requires a named person's sign-off on the actual number.",
        })
      : unavailable("not_measured", "No staffing plan had been published at this sequence."),
    conflicts: published
      ? [
          "check_in 06:00-12:00 is assigned 5 against a plan of 6. The gap was covered by a standby line captain; no staff override was recorded.",
        ]
      : [],
  };
}

interface GateSpec {
  readonly id: string;
  readonly label: string;
  readonly blocking: boolean;
  readonly satisfiedFrom: number;
  readonly owner: string;
  readonly evidence: string;
  readonly blockedBy: readonly string[];
}

const GATES: readonly GateSpec[] = [
  {
    id: "zone_graph",
    label: "Zone graph published, one capacity method per zone",
    blocking: true,
    satisfiedFrom: SEQ.zoneGraphPublished,
    owner: APPROVERS.safety,
    evidence: "ZoneGraphPublished at sequence 24",
    blockedBy: ["No zone graph has been published."],
  },
  {
    id: "risk",
    label: "Risk register signed off with no high residual blocking a gate",
    blocking: true,
    satisfiedFrom: SEQ.riskRegister,
    owner: APPROVERS.safety,
    evidence: "RiskRegisterPublished at sequence 150",
    blockedBy: ["Risk register not published."],
  },
  {
    id: "inventory",
    label: "Expected inventory received, inspected and released",
    blocking: true,
    satisfiedFrom: SEQ.inventoryReleased,
    owner: APPROVERS.inventory,
    evidence: "InventoryReleasedToSaleable at sequence 118",
    blockedBy: ["Stock not yet released to saleable."],
  },
  {
    id: "crew",
    label: "Crew roster complete against the staffing plan",
    blocking: true,
    satisfiedFrom: SEQ.crewRoster,
    owner: "J. Okafor",
    evidence: "CrewRosterPublished at sequence 190",
    blockedBy: ["Roster not published."],
  },
  {
    id: "policy",
    label: "Public rules, signage lines and staff script published",
    blocking: true,
    satisfiedFrom: SEQ.policyV2,
    owner: APPROVERS.cutoff,
    evidence: "PolicyVersionPublished v2 at sequence 220",
    blockedBy: ["No policy version in force."],
  },
  {
    id: "comms",
    label: "Broadcast templates approved for each audience",
    blocking: false,
    satisfiedFrom: SEQ.scriptV1,
    owner: APPROVERS.cutoff,
    evidence: "StationScriptVersionPublished v1 at sequence 240",
    blockedBy: ["Templates not approved."],
  },
];

function readinessProjection(seq: number): ReadinessProjection {
  const gates = GATES.map((g) => {
    const satisfied = seq >= g.satisfiedFrom;
    return {
      id: g.id,
      label: g.label,
      blocking: g.blocking,
      satisfied,
      owner: g.owner,
      evidence: satisfied ? g.evidence : null,
      blockedBy: satisfied ? [] : g.blockedBy,
    };
  });
  return { ready: gates.every((g) => !g.blocking || g.satisfied), gates };
}

function requiredActions(seq: number): ConsoleProjection["requiredActions"] {
  const rows = [
    {
      kind: "APPROVE_CUTOFF" as const,
      raisedAtSeq: SEQ.cutoffActionRaised,
      resolvedAt: SEQ.cutoffApproved,
      label: "Approve a cutoff position",
      detail:
        "Backing for 92 issued credentials was destroyed by the withdrawal. A named approver must set the cutoff; the system will not choose one.",
    },
    {
      kind: "PUBLISH_UPDATE" as const,
      raisedAtSeq: SEQ.entryHeld,
      resolvedAt: SEQ.crisisBroadcastApproved,
      label: "Publish an update to the queue",
      detail: "Entry is held. Everyone in the line needs to be told what changed and what it means for them.",
    },
    {
      kind: "MANUAL_ANNOUNCEMENT" as const,
      raisedAtSeq: SEQ.manualAnnouncementRequired,
      resolvedAt: SEQ.manualAnnouncementLogged,
      label: "Announce by hand",
      detail: "The queue-wide dispatch failed. The message must be carried down the line by staff and logged.",
    },
  ];
  return rows
    .filter((r) => r.raisedAtSeq <= seq)
    .map((r) => ({
      kind: r.kind,
      raisedAtSeq: r.raisedAtSeq,
      resolvedAtSeq: r.resolvedAt <= seq ? r.resolvedAt : null,
      label: r.label,
      detail: r.detail,
    }));
}

export function phaseAt(seq: number): LaunchPhase {
  if (seq >= SEQ.v1Frozen) return "reported";
  if (seq >= SEQ.launchClosed) return "closed";
  if (seq >= SEQ.doorsOpen) return "open";
  if (seq >= SEQ.staffingPlan) return "ready";
  return "planning";
}

export function policyVersionAt(seq: number): number {
  if (seq >= SEQ.policyV3) return 3;
  if (seq >= SEQ.policyV2) return 2;
  if (seq >= SEQ.policyV1) return 1;
  return 0;
}

export function scriptVersionAt(seq: number): number {
  if (seq >= SEQ.scriptV3) return 3;
  if (seq >= SEQ.scriptV2) return 2;
  if (seq >= SEQ.scriptV1) return 1;
  return 0;
}

/** The operator/auditor console projection as of a recorded sequence. */
export function goldenConsoleAsOf(seq: number): ConsoleProjection {
  const bounded = Math.max(0, Math.min(HEAD_SEQ, Math.floor(seq)));
  return {
    launchId: FIXTURE_LAUNCH_ID,
    name: FIXTURE_LAUNCH_NAME,
    phase: phaseAt(bounded),
    throughSeq: bounded,
    projectorVersion: PROJECTOR_VERSION,
    fixtureGeneration: FIXTURE_GENERATION,
    checkedIn: checkedInMetric(bounded),
    waitMinutes: waitMetric(bounded),
    zones: zonesProjection(bounded),
    inventory: inventoryProjection(bounded),
    ledger: ledgerProjection(bounded),
    requiredActions: requiredActions(bounded),
    incidents: incidentsProjection(bounded),
    comms: commsProjection(bounded),
    staffing: staffingProjection(bounded),
    readiness: readinessProjection(bounded),
    policyVersion: policyVersionAt(bounded),
    stationScriptVersion: scriptVersionAt(bounded),
  };
}

/** What the brand is allowed to see. Derived from the same fold, not filtered in a view. */
export function goldenClientAsOf(seq: number): ClientProjection {
  const c = goldenConsoleAsOf(seq);
  const counts: Record<IncidentSeverity, number> = { S1: 0, S2: 0, S3: 0, S4: 0 };
  let open = 0;
  for (const inc of c.incidents) {
    counts[inc.severity] += 1;
    if (inc.open) open += 1;
  }
  const lastBroadcast = c.comms.broadcasts.length > 0 ? c.comms.broadcasts[c.comms.broadcasts.length - 1] : null;
  return {
    launchId: c.launchId,
    name: c.name,
    throughSeq: c.throughSeq,
    projectorVersion: c.projectorVersion,
    phase: c.phase,
    checkedIn: c.checkedIn,
    cutoffThrough: c.ledger.cutoffThrough,
    cutoffApprovedBy: c.ledger.cutoffApprovedBy,
    unitsReserved: c.inventory.byState.reserved,
    unitsWithdrawn: c.inventory.byState.withdrawn,
    incidentCounts: counts,
    openIncidents: open,
    policyVersion: c.policyVersion,
    lastUpdateHeadline: lastBroadcast ? lastBroadcast.body : null,
  };
}

/** What a station handset sees. No commercial data and no unit counts. */
export function goldenStationAsOf(seq: number, station = "gate-2"): StationProjection {
  const c = goldenConsoleAsOf(seq);
  const entry = c.zones.find((z) => z.id === "Z-ENTRY");
  return {
    launchId: c.launchId,
    throughSeq: c.throughSeq,
    projectorVersion: c.projectorVersion,
    station,
    zoneState: entry ? entry.state : "hold",
    script:
      c.stationScriptVersion >= 3
        ? [
            "Codes through CR-0248 are still firmly held. Admit them in order.",
            "Behind CR-0248: say the brand withdrew stock, and that we are not promising a unit today.",
            "Do not give an ETA. Do not guess. Point to the posted rules.",
          ]
        : [
            "Scan the code. Admit in order.",
            "If a code is not found, take the guest to the supervisor. Do not turn them away yourself.",
          ],
    scriptVersion: c.stationScriptVersion,
    acknowledged: seq >= SEQ.scriptAcknowledged,
    cutoffThrough: c.ledger.cutoffThrough,
    unitsRemainingLabel: c.ledger.cutoffThrough === null ? "Units available" : "Cutoff in force",
    openActions: c.requiredActions.filter((a) => a.resolvedAtSeq === null),
  };
}

/** Frozen report versions recorded by the fixture stream. */
export const FIXTURE_REPORT_VERSIONS = [
  {
    version: 1,
    basisSeq: 471,
    projectorVersion: PROJECTOR_VERSION,
    frozenAtSeq: SEQ.v1Frozen,
    frozenAt: seqInstant(SEQ.v1Frozen),
    signatory: APPROVERS.reportSignatory,
    authority: "REPORT_SIGNATORY",
    reason: null,
    supersedes: null,
    contentDigest: null,
  },
  {
    version: 2,
    basisSeq: 512,
    projectorVersion: PROJECTOR_VERSION,
    frozenAtSeq: SEQ.v2Frozen,
    frozenAt: seqInstant(SEQ.v2Frozen),
    signatory: APPROVERS.reportSignatory,
    authority: "REPORT_SIGNATORY",
    reason:
      "The gate 3 handheld resubmitted a check-in batch on reconnect, double counting 5 arrivals. Corrected at sequence 508. Version 1 is unchanged and remains the document that was issued.",
    supersedes: 1,
    contentDigest: null,
  },
] as const;
