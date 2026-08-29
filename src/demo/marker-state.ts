/**
 * An independent restatement of the fixture's marker states.
 *
 * THIS IS NOT THE PRODUCTION PROJECTOR. It exists so the fixture can be proved
 * against its own promises without importing another workstream's projector,
 * and so a conformance test fails loudly if someone edits an event payload and
 * quietly changes what the demo claims. Feature code must never read from here;
 * it reads a `ConsoleProjection` like everything else.
 *
 * It folds the event stream in RECORDED SEQUENCE ORDER and never looks at
 * `occurredAt`, which is exactly the rule the production projector follows.
 */
import type {
  GuestPassState,
  IncidentSeverity,
  RequiredActionKind,
  ZoneState,
} from "../contracts/events";
import {
  HEADLINE_ZONE_ID,
  PROMISE_COUNT,
  credentialCode,
  credentialPosition,
} from "./constants";
import type { FixtureEvent } from "./fixture";

export interface MarkerInventory {
  readonly expected: number;
  readonly received: number;
  readonly expectedUnreceived: number;
  readonly inspected: number;
  /** Free saleable stock: released, not reserved, not withdrawn. */
  readonly saleable: number;
  readonly reserved: number;
  readonly withdrawn: number;
}

export interface MarkerComms {
  /** Never a number. A mock adapter accepting a message is not a delivery. */
  readonly deliveryConfirmed: "unavailable";
  readonly failed: number;
  readonly manualAnnouncementsObserved: number;
  readonly staffAcknowledgements: number;
}

export interface MarkerState {
  readonly throughSeq: number;
  readonly zoneState: ZoneState;
  readonly checkedIn: number;
  readonly inventory: MarkerInventory;
  readonly contiguousFirmThrough: string | null;
  readonly firmExceptions: readonly string[];
  readonly atRisk: readonly string[];
  readonly atRiskCount: number;
  readonly inventoryUncertain: boolean;
  readonly policyVersion: number;
  readonly stationScriptVersion: number;
  readonly openRequiredActions: readonly RequiredActionKind[];
  readonly incidentsBySeverity: Readonly<Record<IncidentSeverity, number>>;
  readonly openIncidents: number;
  readonly cutoffThrough: string | null;
  readonly cutoffApprovedBy: string | null;
  readonly cutoffAuthority: string | null;
  readonly comms: MarkerComms;
  /** Only codes an explicit GuestPassStateChanged event touched. */
  readonly explicitGuestPassStates: Readonly<Record<string, GuestPassState>>;
  readonly reportVersions: readonly { readonly version: number; readonly basisSeq: number }[];
}

interface LotTally {
  received: number;
  inspected: number;
  free: number;
  reserved: number;
  withdrawn: number;
}

interface PromiseTally {
  position: number;
  lotId: string;
  impaired: boolean;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

const num = (source: Record<string, unknown>, key: string): number => {
  const value = source[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

const str = (source: Record<string, unknown>, key: string): string => {
  const value = source[key];
  return typeof value === "string" ? value : "";
};

const lotRows = (payload: Record<string, unknown>): readonly Record<string, unknown>[] => {
  const lots = payload["lots"];
  return Array.isArray(lots) ? lots.map(asRecord) : [];
};

const lotOf = (lots: Map<string, LotTally>, lotId: string): LotTally => {
  const existing = lots.get(lotId);
  if (existing) return existing;
  const created: LotTally = { received: 0, inspected: 0, free: 0, reserved: 0, withdrawn: 0 };
  lots.set(lotId, created);
  return created;
};

/**
 * Folds the stream up to and including `throughSeq`.
 *
 * Zone state starts at `hold`: a gate nobody has opened is not open, and
 * defaulting to `open` would be the same class of lie as defaulting a missing
 * measurement to zero.
 */
export function markerState(
  events: readonly FixtureEvent[],
  throughSeq: number,
): MarkerState {
  const lots = new Map<string, LotTally>();
  const promises = new Map<string, PromiseTally>();
  const openActions = new Set<RequiredActionKind>();
  const explicitGuestPassStates: Record<string, GuestPassState> = {};
  const incidentsBySeverity: Record<IncidentSeverity, number> = { S1: 0, S2: 0, S3: 0, S4: 0 };
  const openIncidentIds = new Set<string>();
  const reportVersions: { version: number; basisSeq: number }[] = [];

  let expected = 0;
  let zoneState: ZoneState = "hold";
  let checkedIn = 0;
  let inventoryUncertain = false;
  let policyVersion = 0;
  let explicitStationScriptVersion: number | null = null;
  let cutoffThrough: string | null = null;
  let cutoffApprovedBy: string | null = null;
  let cutoffAuthority: string | null = null;
  let failedDispatches = 0;
  let manualAnnouncements = 0;
  let staffAcknowledgements = 0;

  const ordered = [...events]
    .filter((event) => event.seq <= throughSeq)
    .sort((a, b) => a.seq - b.seq);

  for (const event of ordered) {
    const p = event.payload;
    switch (event.type) {
      case "InventoryExpectedSet": {
        expected += num(p, "units");
        break;
      }
      case "InventoryReceived": {
        for (const row of lotRows(p)) lotOf(lots, str(row, "lotId")).received += num(row, "units");
        break;
      }
      case "InventoryInspected": {
        for (const row of lotRows(p)) lotOf(lots, str(row, "lotId")).inspected += num(row, "units");
        break;
      }
      case "InventoryReleasedToSaleable": {
        for (const row of lotRows(p)) lotOf(lots, str(row, "lotId")).free += num(row, "units");
        break;
      }
      case "PromiseIssued": {
        const lotId = str(p, "lotId");
        const units = num(p, "units");
        const lot = lotOf(lots, lotId);
        lot.free -= units;
        lot.reserved += units;
        const code = str(p, "credentialCode");
        promises.set(code, { position: num(p, "queueAnchor"), lotId, impaired: false });
        break;
      }
      case "PromiseBackingImpaired": {
        const held = promises.get(str(p, "credentialCode"));
        if (held) held.impaired = true;
        break;
      }
      case "PromiseBackingRestored": {
        const held = promises.get(str(p, "credentialCode"));
        if (held) held.impaired = false;
        break;
      }
      case "InventoryWithdrawn": {
        // Free stock goes before reserved stock, always. Derived here rather
        // than trusted from the payload so the fixture cannot claim an
        // allocation the rule would not produce.
        const lot = lotOf(lots, str(p, "lotId"));
        const units = num(p, "units");
        const fromFree = Math.min(units, lot.free);
        lot.free -= fromFree;
        lot.reserved -= units - fromFree;
        lot.withdrawn += units;
        break;
      }
      case "InventoryUncertaintyRaised": {
        inventoryUncertain = true;
        break;
      }
      case "InventoryUncertaintyCleared": {
        inventoryUncertain = false;
        break;
      }
      case "ZoneStateChanged": {
        if (str(p, "zoneId") === HEADLINE_ZONE_ID) zoneState = str(p, "to") as ZoneState;
        break;
      }
      case "AnonymousCheckInBatchRecorded": {
        checkedIn += num(p, "count");
        break;
      }
      case "PolicyVersionPublished": {
        policyVersion = num(p, "version");
        break;
      }
      case "StationScriptVersionPublished": {
        explicitStationScriptVersion = num(p, "version");
        break;
      }
      case "IncidentOpened": {
        const severity = str(p, "severity") as IncidentSeverity;
        if (severity in incidentsBySeverity) incidentsBySeverity[severity] += 1;
        openIncidentIds.add(str(p, "incidentId"));
        break;
      }
      case "IncidentClosed": {
        openIncidentIds.delete(str(p, "incidentId"));
        break;
      }
      case "RequiredActionRaised": {
        openActions.add(str(p, "kind") as RequiredActionKind);
        break;
      }
      case "RequiredActionResolved": {
        openActions.delete(str(p, "kind") as RequiredActionKind);
        break;
      }
      case "CutoffApproved": {
        cutoffThrough = str(p, "throughCredentialCode");
        cutoffApprovedBy = event.approvedBy ?? null;
        cutoffAuthority = event.authority ?? null;
        break;
      }
      case "DispatchAttemptFailed": {
        failedDispatches += 1;
        break;
      }
      case "ManualAnnouncementLogged": {
        manualAnnouncements += 1;
        break;
      }
      case "StaffScriptAcknowledged": {
        staffAcknowledgements += 1;
        break;
      }
      case "GuestPassStateChanged": {
        explicitGuestPassStates[str(p, "credentialCode")] = str(p, "to") as GuestPassState;
        break;
      }
      case "LaunchReportVersionFrozen": {
        reportVersions.push({ version: num(p, "version"), basisSeq: num(p, "basisSeq") });
        break;
      }
      default:
        break;
    }
  }

  let received = 0;
  let inspected = 0;
  let saleable = 0;
  let reserved = 0;
  let withdrawn = 0;
  for (const lot of lots.values()) {
    received += lot.received;
    inspected += lot.inspected;
    saleable += lot.free;
    reserved += lot.reserved;
    withdrawn += lot.withdrawn;
  }

  const atRisk: string[] = [];
  for (let position = 1; position <= PROMISE_COUNT; position += 1) {
    const held = promises.get(credentialCode(position));
    if (held && held.impaired) atRisk.push(credentialCode(position));
  }

  // The greatest position where EVERY preceding promise is still backed. An
  // approved cutoff can only lower it; it can never raise it.
  let frontier = 0;
  for (let position = 1; position <= PROMISE_COUNT; position += 1) {
    const held = promises.get(credentialCode(position));
    if (!held || held.impaired) break;
    frontier = position;
  }
  const cutoffPosition = cutoffThrough === null ? null : credentialPosition(cutoffThrough);
  if (cutoffPosition !== null) frontier = Math.min(frontier, cutoffPosition);

  return {
    throughSeq,
    zoneState,
    checkedIn,
    inventory: {
      expected,
      received,
      expectedUnreceived: Math.max(0, expected - received),
      inspected,
      saleable,
      reserved,
      withdrawn,
    },
    contiguousFirmThrough: frontier === 0 ? null : credentialCode(frontier),
    firmExceptions: [],
    atRisk,
    atRiskCount: atRisk.length,
    inventoryUncertain,
    policyVersion,
    stationScriptVersion: explicitStationScriptVersion ?? policyVersion,
    openRequiredActions: [...openActions].sort(),
    incidentsBySeverity,
    openIncidents: openIncidentIds.size,
    cutoffThrough,
    cutoffApprovedBy,
    cutoffAuthority,
    comms: {
      deliveryConfirmed: "unavailable",
      failed: failedDispatches,
      manualAnnouncementsObserved: manualAnnouncements,
      staffAcknowledgements,
    },
    explicitGuestPassStates,
    reportVersions,
  };
}

/**
 * The state a single pass is in, derived rather than stored.
 *
 * An explicit `GuestPassStateChanged` wins where one exists; otherwise the
 * state follows from the cutoff, the impairment set and whether a promise was
 * ever issued at all. Both paths must agree — a conformance test checks that
 * they do for CR-0341.
 */
export function guestPassState(state: MarkerState, code: string): GuestPassState {
  const explicit = state.explicitGuestPassStates[code];
  if (explicit !== undefined) return explicit;

  const position = credentialPosition(code);
  const cutoffPosition =
    state.cutoffThrough === null ? null : credentialPosition(state.cutoffThrough);
  if (position !== null && cutoffPosition !== null && position > cutoffPosition) {
    return "cutoff_ineligible";
  }
  if (state.atRisk.includes(code)) return "at_risk";
  if (position !== null && position <= PROMISE_COUNT) return "waiting_firm_promise";
  return "waiting_no_promise";
}
