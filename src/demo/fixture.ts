/**
 * The golden fixture: Cinder x Rook, LA flagship drop.
 *
 * `generateFixture()` returns the ordered event timeline, sequences 1..473.
 * It is a pure function of nothing. Two calls produce arrays that are equal
 * field for field, including every identifier and every instant, because time
 * comes from `fixedClock` and identity from `sequentialIdFactory`. There is no
 * wall-clock read, no random source and no environment read anywhere below —
 * the forbidden patterns in OWNERSHIP.yml do not appear in this file at all,
 * not even as prose, so a text scan of it stays clean.
 *
 * The timeline has four named marker states:
 *
 *   358  open baseline      — everything is boring and correct
 *   455  inventory crisis   — the brand withdraws 76 units and the ledger copes
 *   471  response executed  — one command, sixteen individually sequenced events
 *   473  frozen proof       — a report frozen at a basis sequence
 *
 * Ordering is by `seq`. One event (355) is deliberately recorded with an
 * `occurredAt` EARLIER than the event before it, because a supervisor's phone
 * was offline. Anything that sorts this stream by `occurredAt` will render a
 * launch that never happened; that event exists to catch it.
 */
import type { EventType, OperationalEvent } from "../contracts/events";
import { fixedClock, type Clock } from "../kernel/ports/clock";
import { sequentialIdFactory, type IdFactory } from "../kernel/ports/id-factory";
import {
  ACTORS,
  BRAND_QUALITY_LEAD,
  CHECKED_IN,
  DEMO_CLOSES_AT,
  DEMO_LAUNCH_CITY,
  DEMO_LAUNCH_ID,
  DEMO_LAUNCH_NAME,
  DEMO_LAUNCH_VENUE,
  DEMO_OPENS_AT,
  DEMO_TENANT_ID,
  DEMO_TIMEZONE,
  EXPECTED_UNITS,
  EXPECTED_UNRECEIVED_UNITS,
  GUEST_NO_PROMISE_CODE,
  HEADLINE_ZONE_ID,
  LOT_A,
  LOT_A_PROMISES,
  LOT_A_UNITS,
  LOT_Q,
  LOT_Q_PROMISES,
  LOT_Q_UNITS,
  PROMISE_COUNT,
  RECEIVED_UNITS,
  VARIANT_ID,
  WAIT_SAMPLES_MIN,
  WITHDRAWN_UNITS,
  credentialCode,
  type DemoActor,
} from "./constants";
import {
  POLICY_V1,
  POLICY_V2,
  READINESS_GATES,
  RISK_ROWS,
  STAFFING_REQUIREMENTS,
  STANDBY_REQUIREMENTS,
  STATIONS,
  STATION_SCRIPT_V2_LINES,
  ZONES,
  buildCrewRoster,
} from "./plan-data";

export type FixtureEvent = OperationalEvent<Record<string, unknown>>;

/** Free units in lot_q before the withdrawal: 108 received, 92 promised. */
const LOT_Q_FREE_BEFORE_WITHDRAWAL = LOT_Q_UNITS - LOT_Q_PROMISES; // 16
/** Free-first. 16 unpromised units go before a single promised unit is touched. */
const WITHDRAWN_FROM_FREE = Math.min(WITHDRAWN_UNITS, LOT_Q_FREE_BEFORE_WITHDRAWAL); // 16
const WITHDRAWN_FROM_RESERVED = WITHDRAWN_UNITS - WITHDRAWN_FROM_FREE; // 60
/** lot_q units still on the floor after the hold. */
const LOT_Q_REMAINING = LOT_Q_UNITS - WITHDRAWN_UNITS; // 32
/** Of those 32, the floor team physically re-counted 14 before the recompute ran. */
const LOT_Q_REVERIFIED = 14;
const LOT_Q_UNVERIFIED = LOT_Q_REMAINING - LOT_Q_REVERIFIED; // 18

/**
 * THE POINT OF THE WHOLE PRODUCT, so it is written out rather than implied.
 *
 * The arithmetic shortfall is 60 units: 76 were withdrawn from lot_q, 16 of
 * which were free, so exactly 60 promised units lost their physical backing.
 * Sixty. Not ninety-two.
 *
 * And yet all 92 promises against lot_q are marked at risk, because the 76
 * units came out of a 108-unit pool that backed 92 promises, and units were
 * never serial-bound to guests. Nothing in the record says which 32 of those 92
 * guests are still covered, so the system cannot say it either.
 *
 * The tempting alternative is to mark the last 60 promises at risk and leave
 * the first 32 firm. That would be a fabrication: it would assert an allocation
 * order between guest and unit that no event ever recorded, and it would tell
 * 32 people their pair is reserved when the truth is that some 32 of 92 pairs
 * exist and nobody knows whose.
 *
 * A firm promise means a specific unit is reserved for a specific party. Once
 * that correspondence is destroyed, the honest move is to widen the at-risk set
 * to the whole pool and let a named approver draw the cutoff. That is what
 * sequences 361..452 do, and it is why there are 92 of them and not 60.
 */
export const IMPAIRMENT_REASONING = {
  poolUnits: LOT_Q_UNITS,
  poolPromises: LOT_Q_PROMISES,
  withdrawnUnits: WITHDRAWN_UNITS,
  withdrawnFromFree: WITHDRAWN_FROM_FREE,
  withdrawnFromReserved: WITHDRAWN_FROM_RESERVED,
  arithmeticShortfall: WITHDRAWN_FROM_RESERVED,
  promisesMarkedAtRisk: LOT_Q_PROMISES,
  reason:
    "Units in lot_q were never serial-bound to guests. 76 units left a 108-unit pool that backed 92 promises, so 32 units remain and no record says whose they are. Marking only 60 at risk would assert an allocation the system never recorded.",
} as const;

/**
 * The forecast band published at sequence 455, and every input behind it.
 *
 * A forecast is an ESTIMATE and never a commitment, so it is allowed to model
 * things a promise may not — notably that some of the 34 expected-but-unreceived
 * units might still arrive. `contiguous_firm_through` may never do that.
 *
 *   low     278 (lot_a) + 14 (lot_q units physically re-counted)      = CR-0292
 *   central 278 (lot_a) + 32 (all lot_q units believed on the floor)  = CR-0310
 *   high    310 + floor(0.25 * 34 outstanding expected units)         = CR-0318
 */
export const FORECAST_BASIS_455 = {
  basisSeq: 455,
  provenance: "ESTIMATE",
  unitsOnFloorCentral: LOT_A_UNITS + LOT_Q_REMAINING, // 310
  lotAUnits: LOT_A_UNITS,
  lotQRemaining: LOT_Q_REMAINING,
  lotQReverified: LOT_Q_REVERIFIED,
  lotQUnverified: LOT_Q_UNVERIFIED,
  expectedUnreceived: EXPECTED_UNRECEIVED_UNITS,
  expectedUnreceivedArrivalAssumption: 0.25,
  lowThrough: credentialCode(LOT_A_UNITS + LOT_Q_REVERIFIED), // CR-0292
  centralThrough: credentialCode(LOT_A_UNITS + LOT_Q_REMAINING), // CR-0310
  highThrough: credentialCode(
    LOT_A_UNITS + LOT_Q_REMAINING + Math.floor(0.25 * EXPECTED_UNRECEIVED_UNITS),
  ), // CR-0318
  throughputMethod: "qr_handheld_scan, bounded below by the configured lower rate",
  caveat:
    "An estimate under stated assumptions. It is not a promise, it does not extend the firm frontier, and the high figure depends on stock that has not arrived and may never arrive.",
} as const;

/** The cutoff a named approver drew once the pool became unattributable. */
export const CUTOFF_CODE = credentialCode(LOT_A_PROMISES); // CR-0248

interface EmitInput {
  readonly type: EventType;
  readonly clock: Clock;
  readonly actor: DemoActor;
  readonly payload: Record<string, unknown>;
  readonly approvedBy?: string;
  readonly authority?: string;
  readonly reason?: string;
  /** Set only where the device clock genuinely differs from the recording time. */
  readonly occurredAt?: string;
}

/**
 * Generates the fixture. Pure, deterministic, and safe to call as often as you
 * like: every call builds its own clocks and its own id factories.
 */
export function generateFixture(): readonly FixtureEvent[] {
  const clockPlanning = fixedClock("2026-08-26T16:00:00.000Z", 900_000);
  // Stock lands, is inspected and is released in the hour before doors, not the
  // early afternoon. This is how a drop actually runs, and it matters mechanically:
  // the ledger freezes new promises when the last physical count is over an hour
  // old, so a fixture that counted at 13:30 for a 17:00 door would open in a
  // freeze state and never demonstrate a firm frontier.
  const clockInventory = fixedClock("2026-08-29T16:00:00.000Z", 300_000);
  const clockPromises = fixedClock("2026-08-29T16:20:00.000Z", 2_000);
  const clockReadiness = fixedClock("2026-08-29T16:50:00.000Z", 60_000);
  const clockOpen = fixedClock("2026-08-29T17:00:00.000Z", 60_000);
  const clockCrisis = fixedClock("2026-08-29T17:17:00.000Z", 1_000);
  const clockResponse = fixedClock("2026-08-29T17:20:00.000Z", 15_000);
  const clockFreeze = fixedClock("2026-08-30T02:30:00.000Z", 60_000);

  const promiseIds: IdFactory = sequentialIdFactory();
  const incidentIds: IdFactory = sequentialIdFactory();
  const actionIds: IdFactory = sequentialIdFactory();
  const broadcastIds: IdFactory = sequentialIdFactory();
  const reportIds: IdFactory = sequentialIdFactory();

  const events: FixtureEvent[] = [];
  let seq = 0;

  const emit = (input: EmitInput): FixtureEvent => {
    seq += 1;
    const recordedAt = input.clock.now();
    const event: FixtureEvent = {
      seq,
      tenantId: DEMO_TENANT_ID,
      launchId: DEMO_LAUNCH_ID,
      type: input.type,
      schemaVersion: 1,
      occurredAt: input.occurredAt ?? recordedAt,
      recordedAt,
      actorId: input.actor.id,
      actorRole: input.actor.role,
      ...(input.approvedBy !== undefined ? { approvedBy: input.approvedBy } : {}),
      ...(input.authority !== undefined ? { authority: input.authority } : {}),
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
      payload: input.payload,
    };
    events.push(event);
    return event;
  };

  // ---------------------------------------------------------------- planning

  // 1
  emit({
    type: "LaunchCreated",
    clock: clockPlanning,
    actor: ACTORS.director,
    payload: {
      name: DEMO_LAUNCH_NAME,
      city: DEMO_LAUNCH_CITY,
      venue: DEMO_LAUNCH_VENUE,
      opensAt: DEMO_OPENS_AT,
      closesAt: DEMO_CLOSES_AT,
      // `CommandPayloads.CreateLaunch` has no timezone field. Every instant in
      // the stream is UTC; this is the zone a surface renders them in.
      timezone: DEMO_TIMEZONE,
    },
  });

  // 2
  emit({
    type: "LaunchBriefPublished",
    clock: clockPlanning,
    actor: ACTORS.director,
    payload: {
      brand: "Cinder",
      product: "Rook Low 'Ashfall'",
      summary:
        "Single-day flagship drop of a limited colourway. One pair per person, wristband-coded queue, no online allocation. The brand ships the stock and retains the right to hold it.",
      expectedUnits: EXPECTED_UNITS,
      expectedAttendance: 700,
      variantId: VARIANT_ID,
      // The ledger needs a configured service rate before it will call anything
      // firm. Without one it reports remaining capacity as unavailable and
      // refuses every promise - correct behaviour, but it makes the fixture
      // look empty. These are planning inputs tagged ESTIMATE, not measurements.
      throughput: {
        closeCushionMin: 15,
        stations: [
          {
            id: "entry",
            label: "Melrose entry, two scan lanes",
            mandatory: true,
            lowerBoundPerMin: 5,
          },
        ],
      },
    },
  });

  // 3
  emit({
    type: "ZoneGraphPublished",
    clock: clockPlanning,
    actor: ACTORS.safety,
    payload: {
      zones: ZONES,
      methodSource: "contracts/reference/crowd-density.json",
      basisNote:
        "Each segment declares exactly one capacity method and one parameter, chosen by the planner. These are planning inputs, not a determination that any segment is safe or code-compliant.",
    },
  });

  // 4
  emit({
    type: "RiskRegisterPublished",
    clock: clockPlanning,
    actor: ACTORS.safety,
    payload: {
      rows: RISK_ROWS,
      framework: "DIM-ICE",
      modes: ["normal", "emergency"],
      openingBlockers: [],
      basisNote:
        "No row carries a high residual, so nothing blocks the opening gate. A register that does not block is not a safety certificate.",
    },
  });

  // 5
  emit({
    type: "PolicyVersionPublished",
    clock: clockPlanning,
    actor: ACTORS.planner,
    approvedBy: ACTORS.planner.name,
    authority: "POLICY_PUBLISHER",
    payload: {
      ...POLICY_V1,
      // Policy v1's staff script IS station script v1. There is no separate
      // StationScriptVersionPublished until sequence 460.
      stationScriptVersion: 1,
      stations: STATIONS,
    },
  });

  // 6
  emit({
    type: "StaffingPlanPublished",
    clock: clockPlanning,
    actor: ACTORS.director,
    payload: {
      requirements: STAFFING_REQUIREMENTS,
      standbyRequirements: STANDBY_REQUIREMENTS,
      hoursTimezone: DEMO_TIMEZONE,
      crowdManagerBasis:
        "NFPA 101 §12.7.6 / §13.7.6, one crowd manager per 250 occupants, applied to a planned 700 on site (STANDARD).",
      securityBasis:
        "Low end of the 'high risk' industry band, one guard per 50 attendees (INDUSTRY-PRACTICE, not law). Signed off by Dana Okafor, Safety Officer.",
      securitySignedOffBy: ACTORS.safety.name,
    },
  });

  // 7
  emit({
    type: "CrewRosterPublished",
    clock: clockPlanning,
    actor: ACTORS.director,
    payload: {
      shifts: buildCrewRoster(),
      note: "One person per shift, so no crew member can be double-booked. Standby shifts are rostered and unassigned until a BackfillStandby command uses them.",
    },
  });

  // --------------------------------------------------------------- inventory

  // 8
  emit({
    type: "InventoryExpectedSet",
    clock: clockInventory,
    actor: ACTORS.inventory,
    payload: {
      variantId: VARIANT_ID,
      units: EXPECTED_UNITS,
      note: "What the brand said it would send. It backs nothing.",
    },
  });

  // 9
  emit({
    type: "InventoryReceived",
    clock: clockInventory,
    actor: ACTORS.inventory,
    payload: {
      lots: [
        { lotId: LOT_A, variantId: VARIANT_ID, units: LOT_A_UNITS },
        { lotId: LOT_Q, variantId: VARIANT_ID, units: LOT_Q_UNITS },
      ],
      unitsReceived: RECEIVED_UNITS,
      unitsExpectedUnreceived: EXPECTED_UNRECEIVED_UNITS,
      note: "34 of the 420 expected units did not arrive. They stay 'expected' and back nothing.",
    },
  });

  // 10 — the fixture inspects both lots at one recorded sequence, so the event
  // carries a `lots` array. `CommandPayloads.InspectInventory` is single-lot.
  emit({
    type: "InventoryInspected",
    clock: clockInventory,
    actor: ACTORS.inventory,
    payload: {
      lots: [
        { lotId: LOT_A, units: LOT_A_UNITS },
        { lotId: LOT_Q, units: LOT_Q_UNITS },
      ],
      units: RECEIVED_UNITS,
      inspector: ACTORS.inventory.name,
      damaged: 0,
    },
  });

  // 11
  emit({
    type: "InventoryReleasedToSaleable",
    clock: clockInventory,
    actor: ACTORS.inventory,
    payload: {
      lots: [
        { lotId: LOT_A, units: LOT_A_UNITS },
        { lotId: LOT_Q, units: LOT_Q_UNITS },
      ],
      units: RECEIVED_UNITS,
    },
  });

  // ------------------------------------------------- 12..351  promise ledger

  const releaseSeq = seq;
  for (let position = 1; position <= PROMISE_COUNT; position += 1) {
    const code = credentialCode(position);
    const lotId = position <= LOT_A_PROMISES ? LOT_A : LOT_Q;
    emit({
      type: "PromiseIssued",
      clock: clockPromises,
      actor: ACTORS.entryLead,
      payload: {
        promiseId: promiseIds.next("promise"),
        credentialCode: code,
        queueAnchor: position,
        siblingOrder: 0,
        entitlementPoolId: "pool_" + code,
        partySize: 1,
        variantId: VARIANT_ID,
        lotId,
        units: 1,
        policyVersion: POLICY_V1.version,
        basisSeq: releaseSeq,
        gracePeriodMin: POLICY_V1.promiseGracePeriodMin,
        conditions: [
          "One pair, this colourway, reserved for this wristband.",
          "Position is forfeited if the wristband leaves the line.",
          "Void if presented by a different party.",
        ],
        guestMessage: "A pair is reserved for you. Your position is " + code + ".",
        staffScript: "Firm. Say: a pair is reserved for you. Do not give a time.",
      },
    });
  }

  // --------------------------------------------------- 352..358  doors, live

  // 352
  emit({
    type: "ReadinessEvaluated",
    clock: clockReadiness,
    actor: ACTORS.director,
    payload: {
      ready: true,
      gates: READINESS_GATES,
      note: "Readiness is a checklist state, not a safety or compliance determination.",
    },
  });

  // 353
  emit({
    type: "ZoneStateChanged",
    clock: clockOpen,
    actor: ACTORS.safety,
    approvedBy: ACTORS.safety.name,
    authority: "SAFETY_OFFICER",
    reason: "Doors. Barrier line walked, emergency lane confirmed clear, crew on station.",
    payload: {
      zoneId: HEADLINE_ZONE_ID,
      from: "hold",
      to: "open",
      headline: true,
    },
  });

  // 354
  emit({
    type: "AnonymousCheckInBatchRecorded",
    clock: clockOpen,
    actor: ACTORS.entryLead,
    payload: {
      count: CHECKED_IN,
      zoneId: "zone_switchback",
      note: "Cumulative count of people checked into the queue, sealed at doors. A count, not a list: no identity is recorded.",
    },
  });

  // 355 — DELIBERATE OUT-OF-ORDER DEVICE CLOCK. Elena's handset was offline in
  // the north lot and submitted at 17:02 samples she took at 16:58, which is
  // before sequence 354 occurred. Ordering by `occurredAt` reorders the launch.
  emit({
    type: "WaitSampleBatchRecorded",
    clock: clockOpen,
    actor: ACTORS.lineCaptain,
    occurredAt: "2026-08-29T16:58:00.000Z",
    payload: {
      samplesMin: WAIT_SAMPLES_MIN,
      sampleCount: WAIT_SAMPLES_MIN.length,
      zoneId: "zone_switchback",
      offlineSubmission: true,
      note: "Recorded offline and submitted after sequence 354. occurredAt is evidence; seq is the order.",
    },
  });

  // 356
  const incidentId = incidentIds.next("incident");
  emit({
    type: "IncidentOpened",
    clock: clockOpen,
    actor: ACTORS.lineCaptain,
    payload: {
      incidentId,
      severity: "S3",
      zoneId: "zone_switchback",
      kind: "barrier_displacement",
      narrative:
        "Barrier section 14 displaced roughly 3ft into the return leg by crowd pressure at the head of the switchback. No injury reported.",
    },
  });

  // 357
  emit({
    type: "IncidentActivityAdded",
    clock: clockOpen,
    actor: ACTORS.lineCaptain,
    payload: {
      incidentId,
      narrative:
        "Barrier reset and pinned by two stewards. Return leg walked end to end and confirmed clear at full width.",
    },
  });

  // 358
  emit({
    type: "IncidentClosed",
    clock: clockOpen,
    actor: ACTORS.director,
    payload: {
      incidentId,
      resolution:
        "Barrier reset and pinned, lane re-walked and clear. No injury, no medical involvement, no escalation.",
    },
  });

  // -------------------------------------------- 359..455  the inventory crisis

  // 359 — 17:17:00Z exactly. Free units go first: 16 unpromised, then 60 that
  // were backing promises.
  const withdrawalEvent = emit({
    type: "InventoryWithdrawn",
    clock: clockCrisis,
    actor: ACTORS.inventory,
    approvedBy: BRAND_QUALITY_LEAD,
    authority: "INVENTORY_CONTROLLER",
    reason: "QUALITY_HOLD",
    payload: {
      lotId: LOT_Q,
      units: WITHDRAWN_UNITS,
      reason: "QUALITY_HOLD",
      fromFree: WITHDRAWN_FROM_FREE,
      fromReserved: WITHDRAWN_FROM_RESERVED,
      requestedBy: BRAND_QUALITY_LEAD,
      narrative:
        "Cinder quality flagged a midsole bonding defect on the lot_q run and withdrew 76 units. The units are pulled to a quarantine pallet and are not saleable.",
      allocationNote:
        "Free stock is taken before reserved stock, so 16 unpromised units go first and only 60 promised units lose their backing.",
    },
  });

  // 360
  emit({
    type: "InventoryUncertaintyRaised",
    clock: clockCrisis,
    actor: ACTORS.inventory,
    payload: {
      lotId: LOT_Q,
      basisSeq: withdrawalEvent.seq,
      reasons: [
        "Reserved inventory in lot_q can no longer be matched to physical stock.",
        "Units in lot_q were not serial-bound to guests, so the 32 remaining units cannot be attributed to particular promises.",
      ],
      lotQRemaining: LOT_Q_REMAINING,
      lotQReverified: LOT_Q_REVERIFIED,
      lotQUnverified: LOT_Q_UNVERIFIED,
      effect: "No new firm promise may be issued while this is raised.",
    },
  });

  // 361..452 — 92 impairments, CR-0249..CR-0340, in queue order.
  for (let position = LOT_A_PROMISES + 1; position <= PROMISE_COUNT; position += 1) {
    const code = credentialCode(position);
    emit({
      type: "PromiseBackingImpaired",
      clock: clockCrisis,
      actor: ACTORS.inventory,
      payload: {
        credentialCode: code,
        queueAnchor: position,
        lotId: LOT_Q,
        basisSeq: withdrawalEvent.seq,
        impairment: "BACKING_UNATTRIBUTABLE",
        note:
          "The pool backing this promise lost 76 of 108 units. 32 units remain against 92 promises and no record says which. The original PromiseIssued event is unchanged.",
      },
    });
  }

  // 453..455 — raised as a consequence of the withdrawal, not as a user
  // command. `CommandPayloads` carries a RaiseRequiredAction payload with no
  // matching entry in `CommandType`, which is consistent with that.
  const holdRaised = emit({
    type: "RequiredActionRaised",
    clock: clockCrisis,
    actor: ACTORS.inventory,
    payload: {
      actionId: actionIds.next("action"),
      kind: "HOLD_ENTRY",
      label: "Hold entry",
      detail: "Stop admitting while the promise frontier is unattributable. Entry may not resume until a cutoff is approved.",
      basisSeq: withdrawalEvent.seq,
    },
  });

  const cutoffRaised = emit({
    type: "RequiredActionRaised",
    clock: clockCrisis,
    actor: ACTORS.inventory,
    payload: {
      actionId: actionIds.next("action"),
      kind: "APPROVE_CUTOFF",
      label: "Approve a cutoff",
      detail: "92 promises are at risk and the contiguous firm frontier has fallen to " + CUTOFF_CODE + ". A named CUTOFF_APPROVER must decide where the line closes.",
      basisSeq: withdrawalEvent.seq,
    },
  });

  const updateRaised = emit({
    type: "RequiredActionRaised",
    clock: clockCrisis,
    actor: ACTORS.inventory,
    payload: {
      actionId: actionIds.next("action"),
      kind: "PUBLISH_UPDATE",
      label: "Publish an update",
      detail: "The queue has been told something that is no longer true. Publish a superseding policy version and a guest-facing update.",
      basisSeq: withdrawalEvent.seq,
    },
  });

  // ------------------------------------ 456..471  one command, sixteen events

  // 456
  const responseStarted = emit({
    type: "ResponseExecutionStarted",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      command: "ExecuteCrisisResponse",
      cutoffThrough: CUTOFF_CODE,
      holdZoneId: HEADLINE_ZONE_ID,
      policyVersion: POLICY_V2.version,
      note: "One operator action. Every consequence below is separately sequenced so the report can explain each one.",
    },
  });

  // 457
  const zoneHeldEvent = emit({
    type: "ZoneStateChanged",
    clock: clockResponse,
    actor: ACTORS.director,
    approvedBy: ACTORS.safety.name + ", Safety Officer",
    authority: "SAFETY_OFFICER",
    reason: "Hold entry while the cutoff is briefed to the line.",
    payload: {
      zoneId: HEADLINE_ZONE_ID,
      from: "open",
      to: "hold",
      headline: true,
      causedBySeq: responseStarted.seq,
    },
  });

  // 458
  emit({
    type: "CutoffApproved",
    clock: clockResponse,
    actor: ACTORS.director,
    approvedBy: ACTORS.director.name,
    authority: "CUTOFF_APPROVER",
    reason:
      "Only lot_a backing survives attribution. The line closes at the last position backed by a lot the withdrawal did not touch.",
    payload: {
      throughCredentialCode: CUTOFF_CODE,
      approverName: ACTORS.director.name,
      approverTitle: ACTORS.director.title,
      atRiskCount: LOT_Q_PROMISES,
      causedBySeq: responseStarted.seq,
    },
  });

  // 459
  emit({
    type: "PolicyVersionPublished",
    clock: clockResponse,
    actor: ACTORS.director,
    approvedBy: ACTORS.planner.name + ", Operations Planner",
    authority: "POLICY_PUBLISHER",
    payload: {
      ...POLICY_V2,
      causedBySeq: responseStarted.seq,
      note: "v2 supersedes v1. v1 is not edited and stays readable exactly as the queue was shown it.",
    },
  });

  // 460
  emit({
    type: "StationScriptVersionPublished",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      version: 2,
      supersedes: 1,
      stations: STATIONS,
      lines: STATION_SCRIPT_V2_LINES,
      causedBySeq: responseStarted.seq,
    },
  });

  // 461
  emit({
    type: "GuestPassStateChanged",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      credentialCode: GUEST_NO_PROMISE_CODE,
      from: "waiting_no_promise",
      to: "cutoff_ineligible",
      reason: "Checked in after the promise pool was exhausted, and now past the approved cutoff.",
      causedBySeq: responseStarted.seq,
    },
  });

  // 462
  const broadcastId = broadcastIds.next("broadcast");
  emit({
    type: "BroadcastDraftApproved",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      broadcastId,
      audience: "queue_all",
      body:
        "Cinder has withdrawn 76 pairs from today's stock on a quality hold. We are serving the line through position CR-0248. If you are after CR-0248 we cannot serve you today; keep your wristband and it will be honoured at the next Cinder x Rook release. We cannot tell you which individual pairs were affected, because they were not tied to individual guests. Entry is briefly on hold while we brief every station.",
      approvedBy: ACTORS.director.name,
      causedBySeq: responseStarted.seq,
    },
  });

  // 463
  emit({
    type: "DispatchAttempted",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      broadcastId,
      adapter: "SIMULATED",
      status: "attempted",
      note: "A simulated adapter. Acceptance by an adapter is not evidence that anyone received anything.",
      causedBySeq: responseStarted.seq,
    },
  });

  // 464
  emit({
    type: "DispatchAttemptFailed",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      broadcastId,
      adapter: "SIMULATED",
      errorCode: "PROVIDER_TIMEOUT",
      detail: "No response from the provider within the attempt window.",
      permanentRecord:
        "This failure stays on the record permanently, including after the manual announcement succeeded.",
      causedBySeq: responseStarted.seq,
    },
  });

  // 465
  emit({
    type: "ManualAnnouncementRequired",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      broadcastId,
      reason: "PROVIDER_TIMEOUT",
      zoneIds: ["zone_entry", "zone_switchback", "zone_accessible", "zone_overflow"],
      causedBySeq: responseStarted.seq,
    },
  });

  // 466
  emit({
    type: "ManualAnnouncementLogged",
    clock: clockResponse,
    actor: ACTORS.lineCaptain,
    payload: {
      broadcastId,
      observedBy: ACTORS.lineCaptain.name,
      zoneId: "zone_switchback",
      method: "Handheld PA, walked from the head of the switchback to the tail, repeated twice.",
      note: "An observation that an announcement was made. Not a claim that every person heard it.",
      causedBySeq: responseStarted.seq,
    },
  });

  // 467
  emit({
    type: "StaffScriptAcknowledged",
    clock: clockResponse,
    actor: ACTORS.entryLead,
    payload: {
      scriptVersion: 2,
      station: "entry_gate",
      acknowledgedBy: ACTORS.entryLead.name,
      causedBySeq: responseStarted.seq,
    },
  });

  // 468..470
  emit({
    type: "RequiredActionResolved",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      kind: "HOLD_ENTRY",
      raisedAtSeq: holdRaised.seq,
      resolution: "Entry held at sequence " + String(zoneHeldEvent.seq) + ".",
      causedBySeq: responseStarted.seq,
    },
  });
  emit({
    type: "RequiredActionResolved",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      kind: "APPROVE_CUTOFF",
      raisedAtSeq: cutoffRaised.seq,
      resolution: "Cutoff approved at " + CUTOFF_CODE + " by " + ACTORS.director.name + " under CUTOFF_APPROVER.",
      causedBySeq: responseStarted.seq,
    },
  });
  emit({
    type: "RequiredActionResolved",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      kind: "PUBLISH_UPDATE",
      raisedAtSeq: updateRaised.seq,
      resolution:
        "Policy v2 published, station script v2 published, broadcast approved. Dispatch failed and was covered by a logged manual announcement.",
      causedBySeq: responseStarted.seq,
    },
  });

  // 471
  emit({
    type: "ResponseExecutionCompleted",
    clock: clockResponse,
    actor: ACTORS.director,
    payload: {
      command: "ExecuteCrisisResponse",
      startedAtSeq: responseStarted.seq,
      emittedFromSeq: responseStarted.seq,
      emittedThroughSeq: seq,
      deliveryConfirmed: null,
      deliveryNote:
        "Delivery is unavailable, not zero. One dispatch failed and one manual announcement was observed.",
    },
  });

  // ------------------------------------------------- 472..473  the frozen proof

  const basisSeq = seq;
  // 472
  emit({
    type: "ReportFreezeRequested",
    clock: clockFreeze,
    actor: ACTORS.director,
    payload: {
      basisSeq,
      note: "Freezes the report at a recorded sequence. Anything recorded afterwards belongs to a later version.",
    },
  });

  // 473
  emit({
    type: "LaunchReportVersionFrozen",
    clock: clockFreeze,
    actor: ACTORS.director,
    approvedBy: ACTORS.director.name,
    authority: "REPORT_SIGNATORY",
    payload: {
      reportId: reportIds.next("report"),
      version: 1,
      basisSeq,
      frozenBy: ACTORS.director.name,
      note: "Regenerating this report later cannot change its totals. A correction is a new version, never an edit.",
    },
  });

  return events;
}

/** Convenience: the fixture truncated at a marker sequence. */
export function fixtureThrough(seqInclusive: number): readonly FixtureEvent[] {
  return generateFixture().filter((event) => event.seq <= seqInclusive);
}
