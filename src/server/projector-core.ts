/**
 * The projector: a pure reduction from recorded events to console state.
 *
 * Three rules shape every line of this file.
 *
 * 1. Order is by recorded `seq`. `occurredAt` is carried through as evidence
 *    and is never used to sort, compare or decide anything.
 * 2. Missing is never zero. Anything the console renders as a figure is a
 *    `Metric<T>`, and a figure we did not observe is `unavailable(...)`, not 0.
 * 3. This module is pure. No clock, no randomness, no database, no imports from
 *    a feature. The promise ledger is passed IN, computed by the promise
 *    engine, so this file stays testable on its own.
 *
 * Imports are relative rather than aliased so the reducer can be exercised by
 * vitest, which does not resolve the `@/` path mapping.
 */
import type {
  CredentialState,
  EventType,
  GuestPassState,
  IncidentSeverity,
  InventoryState,
  LaunchPhase,
  OperationalEvent,
  QueueEntryState,
  RequiredActionKind,
  ZoneState,
  ZoneType,
} from "../contracts/events";
import type {
  ClaimProjection,
  CommsProjection,
  ConsoleProjection,
  IncidentProjection,
  InventoryProjection,
  MediaProjection,
  PromiseLedgerProjection,
  ReadinessProjection,
  RequiredActionProjection,
  StaffingProjection,
  ZoneProjection,
} from "../contracts/projections";
import { PROJECTOR_VERSION } from "../contracts/projections";
import type { DispatchStatus, ConsentState } from "../contracts/events";
import type { Metric } from "../kernel/ports/provenance";
import { measured, unavailable } from "../kernel/ports/provenance";

// ---------------------------------------------------------------------------
// Payload access. Event payloads arrive as jsonb, so every read is guarded.
// ---------------------------------------------------------------------------

export function asRecord(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    // Safe narrowing: a non-null, non-array object.
    return value as Record<string, unknown>;
  }
  return {};
}

function str(p: Record<string, unknown>, key: string, fallback = ""): string {
  const v = p[key];
  return typeof v === "string" ? v : fallback;
}

function optStr(p: Record<string, unknown>, key: string): string | undefined {
  const v = p[key];
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function num(p: Record<string, unknown>, key: string, fallback = 0): number {
  const v = p[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const parsed = Number(v);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function bool(p: Record<string, unknown>, key: string, fallback = false): boolean {
  const v = p[key];
  return typeof v === "boolean" ? v : fallback;
}

function strList(p: Record<string, unknown>, key: string): readonly string[] {
  const v = p[key];
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) if (typeof item === "string") out.push(item);
  return out;
}

function numList(p: Record<string, unknown>, key: string): readonly number[] {
  const v = p[key];
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const item of v) if (typeof item === "number" && Number.isFinite(item)) out.push(item);
  return out;
}

function recList(p: Record<string, unknown>, key: string): readonly Record<string, unknown>[] {
  const v = p[key];
  if (!Array.isArray(v)) return [];
  return v.map((item) => asRecord(item));
}

// ---------------------------------------------------------------------------
// Vocabulary guards
// ---------------------------------------------------------------------------

const ZONE_STATES: readonly ZoneState[] = ["open", "constrained", "hold", "evacuate"];
const ZONE_TYPES: readonly ZoneType[] = [
  "entry",
  "switchback",
  "overflow",
  "accessible",
  "media_pen",
  "sales_floor",
  "exit",
];
const SEVERITIES: readonly IncidentSeverity[] = ["S1", "S2", "S3", "S4"];
const REQUIRED_ACTION_KINDS: readonly RequiredActionKind[] = [
  "HOLD_ENTRY",
  "APPROVE_CUTOFF",
  "PUBLISH_UPDATE",
  "MANUAL_ANNOUNCEMENT",
  "RECONCILE_OFFLINE",
];
const QUEUE_ENTRY_STATES: readonly QueueEntryState[] = [
  "issued",
  "present",
  "unlocated",
  "admitted",
  "redeemed",
  "confirmed_left",
  "void",
  "expired",
];
const GUEST_PASS_STATES: readonly GuestPassState[] = [
  "waiting_forecast_only",
  "waiting_firm_promise",
  "waiting_no_promise",
  "at_risk",
  "cutoff_ineligible",
  "admitted",
  "redeemed",
];
const CONSENT_STATES: readonly ConsentState[] = ["unknown", "restricted", "cleared", "rejected"];

export const INVENTORY_STATES: readonly InventoryState[] = [
  "expected",
  "received",
  "inspected",
  "saleable",
  "reserved",
  "redeemed",
  "held",
  "damaged",
  "staff_allocated",
  "withdrawn",
];

function oneOf<T extends string>(allowed: readonly T[], value: string, fallback: T): T {
  for (const candidate of allowed) if (candidate === value) return candidate;
  return fallback;
}

// ---------------------------------------------------------------------------
// State records
// ---------------------------------------------------------------------------

export interface ZoneRecord {
  readonly id: string;
  readonly label: string;
  readonly type: ZoneType;
  readonly areaSqFt: number;
  readonly capacityMethod: string;
  readonly capacityParam: number;
  readonly requiresAttendant: boolean;
  readonly state: ZoneState;
  readonly stateChangedBy: string | null;
  readonly stateReason: string | null;
  readonly definedAtSeq: number;
}

export interface LotRecord {
  readonly lotId: string;
  readonly variantId: string;
  readonly state: InventoryState;
  readonly units: number;
}

export interface CredentialRecord {
  readonly code: string;
  readonly partySize: number;
  readonly state: QueueEntryState;
  readonly credentialState: CredentialState | null;
  readonly guestPass: GuestPassState | null;
  readonly issuedAtSeq: number;
}

export interface PromiseRecord {
  readonly credentialCode: string;
  readonly lotId: string;
  readonly variantId: string | null;
  readonly units: number;
  readonly policyVersion: number;
  readonly issuedAtSeq: number;
}

export interface CounterRecord {
  readonly seq: number;
  readonly zoneId: string;
  readonly direction: "in" | "out";
  readonly count: number;
  readonly correctedFrom: number | null;
  readonly correctionReason: string | null;
}

export interface IncidentRecord {
  readonly id: string;
  readonly severity: IncidentSeverity;
  readonly zoneId: string;
  readonly kind: string;
  readonly open: boolean;
  readonly openedAtSeq: number;
  readonly closedAtSeq: number | null;
  readonly activities: readonly {
    readonly seq: number;
    readonly occurredAt: string;
    readonly actor: string;
    readonly role: string;
    readonly narrative: string;
  }[];
}

export interface AttemptRecord {
  readonly seq: number;
  readonly status: DispatchStatus;
  readonly detail: string;
}

export interface BroadcastRecord {
  readonly id: string;
  readonly audience: string;
  readonly body: string;
  /**
   * A short, structured sentence the approver explicitly wrote FOR the client
   * audience -- never derived from `body`. `null` when the approval carried
   * none, which is the common case for an internal/staff/queue broadcast.
   * Only this field, and only on a broadcast approved for the "client"
   * audience, may ever become the client projection's headline. See SUSPECTED
   * #1: the internal `body`'s first line is not safe to show a brand.
   */
  readonly clientHeadline: string | null;
  readonly approvedBy: string | null;
  readonly adapter: string | null;
  readonly approvedAtSeq: number;
  readonly attempts: readonly AttemptRecord[];
  readonly manualRequired: boolean;
  readonly manualLogged: boolean;
}

export interface MediaRecord {
  readonly id: string;
  readonly url: string;
  readonly capturer: string;
  readonly zoneId: string;
  readonly mediaType: string;
  readonly consent: ConsentState;
}

export interface ClaimUpdateRecord {
  readonly seq: number;
  readonly status: string;
  readonly note: string;
}

/**
 * CONFIRMED #14: `ClaimOpened`/`ClaimUpdated` were written to the stream and
 * then ignored by every reducer case -- a claim command answered "ok" and the
 * console never changed. `status` and `kind` are free-text in the frozen
 * command contract (`src/contracts/commands.ts`), so this stays free-text too
 * rather than inventing an enum the contract does not have.
 */
export interface ClaimRecord {
  readonly id: string;
  readonly credentialCode: string;
  readonly kind: string;
  readonly narrative: string;
  readonly status: string;
  readonly openedAtSeq: number;
  /** Append-only, in recorded order -- the same rule as everything else here. */
  readonly updates: readonly ClaimUpdateRecord[];
}

export interface RequiredActionRecord {
  readonly kind: RequiredActionKind;
  readonly raisedAtSeq: number;
  readonly resolvedAtSeq: number | null;
  readonly detail: string;
}

export interface StaffingRequirementRecord {
  readonly role: string;
  readonly fromHour: string;
  readonly toHour: string;
  readonly count: number;
}

export interface ShiftRecord {
  readonly id: string;
  readonly role: string;
  readonly person: string;
  readonly callTime: string;
  readonly endTime: string;
  readonly zoneId: string | null;
  readonly standby: boolean;
  readonly replaced: boolean;
}

export interface ProjectorState {
  readonly tenantId: string;
  readonly launchId: string;
  readonly name: string;
  readonly city: string;
  readonly venue: string;
  readonly opensAt: string | null;
  readonly closesAt: string | null;
  readonly phase: LaunchPhase;
  readonly throughSeq: number;
  readonly eventCount: number;

  readonly zones: readonly ZoneRecord[];
  readonly zoneGraphSeq: number | null;

  readonly expectedUnits: number;
  readonly lots: readonly LotRecord[];
  readonly lastCountAt: string | null;
  readonly lastCountSeq: number | null;
  readonly inventoryUncertain: boolean;
  readonly inventoryUncertaintyReasons: readonly string[];

  readonly promises: readonly PromiseRecord[];
  readonly credentials: readonly CredentialRecord[];
  readonly anonymousCheckedIn: number;
  readonly checkInSeqs: readonly number[];

  readonly waitSamples: readonly number[];
  readonly waitSampleSeqs: readonly number[];
  readonly counters: readonly CounterRecord[];

  readonly incidents: readonly IncidentRecord[];
  readonly requiredActions: readonly RequiredActionRecord[];
  readonly broadcasts: readonly BroadcastRecord[];
  readonly manualAnnouncements: number;
  readonly staffAcknowledgements: number;
  readonly acknowledgedStations: readonly string[];
  readonly media: readonly MediaRecord[];
  readonly claims: readonly ClaimRecord[];

  readonly staffingRequirements: readonly StaffingRequirementRecord[];
  readonly staffingPlanSeq: number | null;
  readonly shifts: readonly ShiftRecord[];
  readonly readinessEvaluatedAtSeq: number | null;
  readonly riskRowCount: number;
  readonly blockingRisks: readonly string[];
  readonly riskRegisterSeq: number | null;

  readonly policyVersion: number;
  readonly policySeq: number | null;
  readonly promiseGracePeriodMin: number;
  readonly staffScript: readonly string[];
  readonly stationScriptVersion: number;
  readonly stationScript: readonly string[];

  readonly cutoffThrough: string | null;
  readonly cutoffApprovedBy: string | null;
  readonly cutoffAuthority: string | null;

  readonly reportVersions: readonly number[];
  readonly lastRecordedAt: string | null;
}

export function initialState(tenantId = "", launchId = ""): ProjectorState {
  return {
    tenantId,
    launchId,
    name: "",
    city: "",
    venue: "",
    opensAt: null,
    closesAt: null,
    phase: "planning",
    throughSeq: 0,
    eventCount: 0,
    zones: [],
    zoneGraphSeq: null,
    expectedUnits: 0,
    lots: [],
    lastCountAt: null,
    lastCountSeq: null,
    inventoryUncertain: false,
    inventoryUncertaintyReasons: [],
    promises: [],
    credentials: [],
    anonymousCheckedIn: 0,
    checkInSeqs: [],
    waitSamples: [],
    waitSampleSeqs: [],
    counters: [],
    incidents: [],
    requiredActions: [],
    broadcasts: [],
    manualAnnouncements: 0,
    staffAcknowledgements: 0,
    acknowledgedStations: [],
    media: [],
    claims: [],
    staffingRequirements: [],
    staffingPlanSeq: null,
    shifts: [],
    readinessEvaluatedAtSeq: null,
    riskRowCount: 0,
    blockingRisks: [],
    riskRegisterSeq: null,
    policyVersion: 0,
    policySeq: null,
    promiseGracePeriodMin: 0,
    staffScript: [],
    stationScriptVersion: 0,
    stationScript: [],
    cutoffThrough: null,
    cutoffApprovedBy: null,
    cutoffAuthority: null,
    reportVersions: [],
    lastRecordedAt: null,
  };
}

// ---------------------------------------------------------------------------
// Inventory movement
// ---------------------------------------------------------------------------

function mergeLots(lots: readonly LotRecord[]): readonly LotRecord[] {
  const order: string[] = [];
  const byKey = new Map<string, LotRecord>();
  for (const lot of lots) {
    if (lot.units <= 0) continue;
    const key = lot.lotId + "|" + lot.variantId + "|" + lot.state;
    const found = byKey.get(key);
    if (found === undefined) {
      order.push(key);
      byKey.set(key, lot);
    } else {
      byKey.set(key, { ...found, units: found.units + lot.units });
    }
  }
  const out: LotRecord[] = [];
  for (const key of order) {
    const lot = byKey.get(key);
    if (lot !== undefined) out.push(lot);
  }
  return out;
}

/**
 * Move up to `units` of a lot from `from` into `to`, splitting the lot when the
 * movement is partial. Nothing is ever invented: if the requested units are not
 * present in `from`, only what is present moves.
 */
function moveUnits(
  lots: readonly LotRecord[],
  lotId: string,
  units: number,
  from: InventoryState | null,
  to: InventoryState,
): readonly LotRecord[] {
  let remaining = Math.max(0, Math.floor(units));
  const out: LotRecord[] = [];
  for (const lot of lots) {
    const eligible =
      remaining > 0 &&
      lot.lotId === lotId &&
      lot.state !== to &&
      (from === null || lot.state === from);
    if (!eligible) {
      out.push(lot);
      continue;
    }
    const take = Math.min(remaining, lot.units);
    remaining -= take;
    if (take < lot.units) out.push({ ...lot, units: lot.units - take });
    out.push({ ...lot, units: take, state: to });
  }
  return mergeLots(out);
}

/**
 * Inventory events come in two shapes. `CommandPayloads` declares them
 * single-lot (`lotId` + `units`), but a real receipt inspects or releases every
 * lot at one recorded sequence, so those events carry a `lots` array instead.
 * Reading only `lotId` silently moved nothing and left the whole board at zero.
 */
function lotMoves(p: Record<string, unknown>): readonly { lotId: string; units: number }[] {
  const many = recList(p, "lots");
  if (many.length > 0) {
    const out: { lotId: string; units: number }[] = [];
    for (const raw of many) {
      const lotId = str(raw, "lotId");
      const units = num(raw, "units");
      if (lotId !== "" && units > 0) out.push({ lotId, units });
    }
    if (out.length > 0) return out;
  }
  const lotId = str(p, "lotId");
  const units = num(p, "units");
  return lotId !== "" && units > 0 ? [{ lotId, units }] : [];
}

function moveAll(
  lots: readonly LotRecord[],
  moves: readonly { lotId: string; units: number }[],
  from: InventoryState,
  to: InventoryState,
): readonly LotRecord[] {
  let next = lots;
  for (const m of moves) next = moveUnits(next, m.lotId, m.units, from, to);
  return next;
}

function unitsInState(lots: readonly LotRecord[], state: InventoryState): number {
  let total = 0;
  for (const lot of lots) if (lot.state === state) total += lot.units;
  return total;
}

// ---------------------------------------------------------------------------
// The reducer
// ---------------------------------------------------------------------------

function withCredential(
  credentials: readonly CredentialRecord[],
  code: string,
  patch: (existing: CredentialRecord) => CredentialRecord,
  create: () => CredentialRecord,
): readonly CredentialRecord[] {
  let seen = false;
  const out = credentials.map((c) => {
    if (c.code !== code) return c;
    seen = true;
    return patch(c);
  });
  if (!seen) out.push(create());
  return out;
}

function withBroadcast(
  broadcasts: readonly BroadcastRecord[],
  id: string,
  patch: (existing: BroadcastRecord) => BroadcastRecord,
): readonly BroadcastRecord[] {
  return broadcasts.map((b) => (b.id === id ? patch(b) : b));
}

/**
 * `(state, event) => state`. Pure, total, and order-sensitive only through the
 * sequence in which it is called - which is always ascending recorded `seq`.
 */
export function reduce(state: ProjectorState, event: OperationalEvent): ProjectorState {
  const p = asRecord(event.payload);
  const seq = event.seq;
  const base: ProjectorState = {
    ...state,
    tenantId: state.tenantId === "" ? event.tenantId : state.tenantId,
    launchId: state.launchId === "" ? event.launchId : state.launchId,
    throughSeq: seq,
    eventCount: state.eventCount + 1,
    lastRecordedAt: event.recordedAt,
  };
  const type: EventType = event.type;

  switch (type) {
    case "LaunchCreated":
      return {
        ...base,
        name: str(p, "name", base.name),
        city: str(p, "city", base.city),
        venue: str(p, "venue", base.venue),
        opensAt: optStr(p, "opensAt") ?? base.opensAt,
        closesAt: optStr(p, "closesAt") ?? base.closesAt,
        phase: "planning",
      };

    case "LaunchBriefPublished":
      return { ...base, expectedUnits: num(p, "expectedUnits", base.expectedUnits) };

    case "ZoneGraphPublished": {
      const prior = new Map(base.zones.map((z) => [z.id, z]));
      const zones = recList(p, "zones").map((raw): ZoneRecord => {
        const id = str(raw, "id");
        const before = prior.get(id);
        return {
          id,
          label: str(raw, "label", id),
          type: oneOf(ZONE_TYPES, str(raw, "type"), "entry"),
          areaSqFt: num(raw, "areaSqFt"),
          capacityMethod: str(raw, "capacityMethod", "fruin_sq_ft_per_person"),
          capacityParam: num(raw, "capacityParam"),
          requiresAttendant: bool(raw, "requiresAttendant"),
          state: before === undefined ? "open" : before.state,
          stateChangedBy: before === undefined ? null : before.stateChangedBy,
          stateReason: before === undefined ? null : before.stateReason,
          definedAtSeq: seq,
        };
      });
      return { ...base, zones, zoneGraphSeq: seq };
    }

    case "RiskRegisterPublished": {
      const rows = recList(p, "rows");
      const blocking = rows
        .filter((r) => bool(r, "blocksReadiness") && str(r, "residual") === "high")
        .map((r) => str(r, "id"));
      return { ...base, riskRowCount: rows.length, blockingRisks: blocking, riskRegisterSeq: seq };
    }

    case "PolicyVersionPublished":
      return {
        ...base,
        policyVersion: num(p, "version", base.policyVersion),
        policySeq: seq,
        promiseGracePeriodMin: num(p, "promiseGracePeriodMin", base.promiseGracePeriodMin),
        staffScript: strList(p, "staffScript"),
      };

    case "StaffingPlanPublished": {
      const requirements = recList(p, "requirements").map(
        (raw): StaffingRequirementRecord => ({
          role: str(raw, "role"),
          fromHour: str(raw, "fromHour"),
          toHour: str(raw, "toHour"),
          count: num(raw, "count"),
        }),
      );
      return { ...base, staffingRequirements: requirements, staffingPlanSeq: seq };
    }

    case "CrewRosterPublished": {
      const shifts = recList(p, "shifts").map(
        (raw): ShiftRecord => ({
          id: str(raw, "id"),
          role: str(raw, "role"),
          person: str(raw, "person"),
          callTime: str(raw, "callTime"),
          endTime: str(raw, "endTime"),
          zoneId: optStr(raw, "zoneId") ?? null,
          standby: bool(raw, "standby"),
          replaced: false,
        }),
      );
      return { ...base, shifts };
    }

    case "ReadinessEvaluated":
      return {
        ...base,
        readinessEvaluatedAtSeq: seq,
        phase: base.phase === "planning" ? "ready" : base.phase,
      };

    case "InventoryExpectedSet":
      return { ...base, expectedUnits: num(p, "units", base.expectedUnits) };

    case "InventoryReceived": {
      const incoming = recList(p, "lots").map(
        (raw): LotRecord => ({
          lotId: str(raw, "lotId"),
          variantId: str(raw, "variantId"),
          state: "received",
          units: num(raw, "units"),
        }),
      );
      return {
        ...base,
        lots: mergeLots([...base.lots, ...incoming]),
        lastCountAt: event.occurredAt,
        lastCountSeq: seq,
      };
    }

    case "InventoryInspected":
      return {
        ...base,
        lots: moveAll(base.lots, lotMoves(p), "received", "inspected"),
        lastCountAt: event.occurredAt,
        lastCountSeq: seq,
      };

    case "InventoryReleasedToSaleable":
      return {
        ...base,
        lots: moveAll(base.lots, lotMoves(p), "inspected", "saleable"),
      };

    case "InventoryWithdrawn": {
      // Withdrawal is never a reversal: the units change state, the event stands.
      //
      // Free stock is consumed first and reserved stock last, because taking a
      // unit that is already promised is what turns a withdrawal into a broken
      // promise. Reserved is still reachable - a large enough hold has to reach
      // it - and that is precisely what puts the affected promises at risk.
      const lotId = str(p, "lotId");
      const units = num(p, "units");
      const order: InventoryState[] = [
        "saleable",
        "inspected",
        "received",
        "held",
        "staff_allocated",
        "reserved",
      ];
      let lots = base.lots;
      let remaining = units;
      for (const from of order) {
        if (remaining <= 0) break;
        const available = unitsInState(lots.filter((l) => l.lotId === lotId), from);
        const take = Math.min(remaining, available);
        if (take <= 0) continue;
        lots = moveUnits(lots, lotId, take, from, "withdrawn");
        remaining -= take;
      }
      return { ...base, lots };
    }

    case "InventoryReturnedToInspection":
      return {
        ...base,
        lots: moveAll(base.lots, lotMoves(p), "withdrawn", "inspected"),
      };

    case "InventoryUncertaintyRaised": {
      const reason = str(p, "reason", "unspecified");
      return {
        ...base,
        inventoryUncertain: true,
        inventoryUncertaintyReasons: base.inventoryUncertaintyReasons.includes(reason)
          ? base.inventoryUncertaintyReasons
          : [...base.inventoryUncertaintyReasons, reason],
      };
    }

    case "InventoryUncertaintyCleared":
      return { ...base, inventoryUncertain: false, inventoryUncertaintyReasons: [] };

    case "PromiseIssued": {
      const record: PromiseRecord = {
        credentialCode: str(p, "credentialCode"),
        lotId: str(p, "lotId"),
        variantId: optStr(p, "variantId") ?? null,
        units: num(p, "units"),
        policyVersion: num(p, "policyVersion", base.policyVersion),
        issuedAtSeq: seq,
      };
      return {
        ...base,
        promises: [...base.promises, record],
        lots: moveUnits(base.lots, record.lotId, record.units, "saleable", "reserved"),
      };
    }

    case "CutoffApproved":
      return {
        ...base,
        cutoffThrough: str(p, "throughCredentialCode", base.cutoffThrough ?? ""),
        cutoffApprovedBy: event.approvedBy ?? event.actorId,
        cutoffAuthority: event.authority ?? null,
      };

    case "AnonymousCheckInBatchRecorded":
      return {
        ...base,
        anonymousCheckedIn: base.anonymousCheckedIn + num(p, "count"),
        checkInSeqs: [...base.checkInSeqs, seq],
        phase: base.phase === "planning" || base.phase === "ready" ? "open" : base.phase,
      };

    case "CredentialIssued": {
      const code = str(p, "credentialCode", str(p, "blockId") + "-" + String(num(p, "counter")));
      return {
        ...base,
        credentials: withCredential(
          base.credentials,
          code,
          (c) => c,
          () => ({
            code,
            partySize: num(p, "partySize", 1),
            state: "issued",
            credentialState: "issued",
            guestPass: null,
            issuedAtSeq: seq,
          }),
        ),
        checkInSeqs: [...base.checkInSeqs, seq],
        phase: base.phase === "planning" || base.phase === "ready" ? "open" : base.phase,
      };
    }

    case "CredentialStateChanged": {
      const code = str(p, "credentialCode");
      const to = str(p, "to");
      const queueState = oneOf(QUEUE_ENTRY_STATES, to, "issued");
      const promise = base.promises.find((r) => r.credentialCode === code);
      const lots =
        to === "redeemed" && promise !== undefined
          ? moveUnits(base.lots, promise.lotId, promise.units, "reserved", "redeemed")
          : base.lots;
      return {
        ...base,
        lots,
        credentials: withCredential(
          base.credentials,
          code,
          (c) => ({ ...c, state: queueState }),
          () => ({
            code,
            partySize: 1,
            state: queueState,
            credentialState: null,
            guestPass: null,
            issuedAtSeq: seq,
          }),
        ),
      };
    }

    case "PartySplit": {
      // Splitting cannot create entitlement: the children divide the parent's
      // party size and nothing else changes.
      const code = str(p, "credentialCode");
      const childSizes = numList(p, "childSizes");
      if (childSizes.length === 0) return base;
      const parent = base.credentials.find((c) => c.code === code);
      const children = childSizes.map(
        (size, index): CredentialRecord => ({
          code: code + "-" + String(index + 1),
          partySize: size,
          state: parent === undefined ? "issued" : parent.state,
          credentialState: null,
          guestPass: parent === undefined ? null : parent.guestPass,
          issuedAtSeq: seq,
        }),
      );
      return {
        ...base,
        credentials: [
          ...base.credentials.filter((c) => c.code !== code),
          ...children,
        ],
      };
    }

    case "PartyUnlocated": {
      // Inactivity is not departure. `unlocated` is an explicitly non-terminal
      // state and the party stays in the active queue.
      const code = str(p, "credentialCode");
      return {
        ...base,
        credentials: base.credentials.map((c) =>
          c.code === code ? { ...c, state: "unlocated" } : c,
        ),
      };
    }

    case "PartyDepartureConfirmed": {
      const code = str(p, "credentialCode");
      return {
        ...base,
        credentials: base.credentials.map((c) =>
          c.code === code ? { ...c, state: "confirmed_left" } : c,
        ),
      };
    }

    case "GuestPassStateChanged": {
      const code = str(p, "credentialCode");
      const to = oneOf(GUEST_PASS_STATES, str(p, "to"), "waiting_no_promise");
      return {
        ...base,
        credentials: withCredential(
          base.credentials,
          code,
          (c) => ({ ...c, guestPass: to }),
          () => ({
            code,
            partySize: 1,
            state: "issued",
            credentialState: null,
            guestPass: to,
            issuedAtSeq: seq,
          }),
        ),
      };
    }

    case "ZoneStateChanged": {
      const zoneId = str(p, "zoneId");
      const to = oneOf(ZONE_STATES, str(p, "to"), "open");
      return {
        ...base,
        zones: base.zones.map((z) =>
          z.id === zoneId
            ? {
                ...z,
                state: to,
                stateChangedBy: event.approvedBy ?? event.actorId,
                stateReason: event.reason ?? optStr(p, "reason") ?? null,
              }
            : z,
        ),
      };
    }

    case "CounterRecorded": {
      const direction = str(p, "direction") === "out" ? "out" : "in";
      const record: CounterRecord = {
        seq,
        zoneId: str(p, "zoneId"),
        direction,
        count: num(p, "count"),
        correctedFrom: null,
        correctionReason: null,
      };
      return { ...base, counters: [...base.counters, record] };
    }

    case "CounterCorrected": {
      // Append-only: the prior value, the actor and the reason are retained.
      const target = num(p, "counterEventSeq", -1);
      const corrected = num(p, "correctedCount");
      return {
        ...base,
        counters: base.counters.map((c) =>
          c.seq === target
            ? {
                ...c,
                count: corrected,
                correctedFrom: c.correctedFrom === null ? c.count : c.correctedFrom,
                correctionReason: event.reason ?? str(p, "reason", "corrected"),
              }
            : c,
        ),
      };
    }

    case "WaitSampleBatchRecorded": {
      const samples = numList(p, "samplesMin");
      if (samples.length === 0) return base;
      return {
        ...base,
        waitSamples: [...base.waitSamples, ...samples],
        waitSampleSeqs: [...base.waitSampleSeqs, seq],
      };
    }

    case "StaffOverrideRecorded":
      return base;

    case "StandbyBackfilled": {
      const replacedId = str(p, "replacedShiftId");
      const standbyId = str(p, "standbyShiftId");
      return {
        ...base,
        shifts: base.shifts.map((s) => {
          if (s.id === replacedId) return { ...s, replaced: true };
          if (s.id === standbyId) return { ...s, standby: false };
          return s;
        }),
      };
    }

    case "IncidentOpened": {
      const record: IncidentRecord = {
        id: str(p, "incidentId", "incident-" + String(seq)),
        severity: oneOf(SEVERITIES, str(p, "severity"), "S4"),
        zoneId: str(p, "zoneId"),
        kind: str(p, "kind"),
        open: true,
        openedAtSeq: seq,
        closedAtSeq: null,
        activities: [
          {
            seq,
            occurredAt: event.occurredAt,
            actor: event.actorId,
            role: event.actorRole,
            narrative: str(p, "narrative"),
          },
        ],
      };
      return { ...base, incidents: [...base.incidents, record] };
    }

    case "IncidentActivityAdded": {
      const id = str(p, "incidentId");
      return {
        ...base,
        incidents: base.incidents.map((i) =>
          i.id === id
            ? {
                ...i,
                activities: [
                  ...i.activities,
                  {
                    seq,
                    occurredAt: event.occurredAt,
                    actor: event.actorId,
                    role: event.actorRole,
                    narrative: str(p, "narrative"),
                  },
                ],
              }
            : i,
        ),
      };
    }

    case "IncidentClosed": {
      const id = str(p, "incidentId");
      return {
        ...base,
        incidents: base.incidents.map((i) =>
          i.id === id
            ? {
                ...i,
                open: false,
                closedAtSeq: seq,
                activities: [
                  ...i.activities,
                  {
                    seq,
                    occurredAt: event.occurredAt,
                    actor: event.actorId,
                    role: event.actorRole,
                    narrative: str(p, "resolution", "closed"),
                  },
                ],
              }
            : i,
        ),
      };
    }

    case "RequiredActionRaised": {
      const kind = oneOf(REQUIRED_ACTION_KINDS, str(p, "kind"), "PUBLISH_UPDATE");
      const already = base.requiredActions.some(
        (a) => a.kind === kind && a.resolvedAtSeq === null,
      );
      if (already) return base;
      return {
        ...base,
        requiredActions: [
          ...base.requiredActions,
          { kind, raisedAtSeq: seq, resolvedAtSeq: null, detail: str(p, "detail") },
        ],
      };
    }

    case "RequiredActionResolved": {
      const kind = oneOf(REQUIRED_ACTION_KINDS, str(p, "kind"), "PUBLISH_UPDATE");
      let resolved = false;
      const actions = base.requiredActions.map((a) => {
        if (resolved || a.kind !== kind || a.resolvedAtSeq !== null) return a;
        resolved = true;
        return { ...a, resolvedAtSeq: seq };
      });
      if (resolved) return { ...base, requiredActions: actions };
      // A resolution with no matching raise is still evidence that the step was
      // taken. It is recorded as raised-and-resolved at this sequence rather
      // than dropped, because silently discarding it would hide the action.
      return {
        ...base,
        requiredActions: [
          ...base.requiredActions,
          { kind, raisedAtSeq: seq, resolvedAtSeq: seq, detail: str(p, "detail") },
        ],
      };
    }

    case "ResponseExecutionStarted":
      return { ...base, phase: "hold" };

    case "ResponseExecutionCompleted":
      return { ...base, phase: base.phase === "hold" ? "open" : base.phase };

    case "StationScriptVersionPublished":
      return {
        ...base,
        stationScriptVersion: num(p, "version", base.stationScriptVersion + 1),
        stationScript: strList(p, "lines"),
        acknowledgedStations: [],
      };

    case "StaffScriptAcknowledged": {
      const station = str(p, "station");
      return {
        ...base,
        staffAcknowledgements: base.staffAcknowledgements + 1,
        acknowledgedStations: base.acknowledgedStations.includes(station)
          ? base.acknowledgedStations
          : [...base.acknowledgedStations, station],
      };
    }

    case "BroadcastDraftApproved": {
      const record: BroadcastRecord = {
        id: str(p, "broadcastId", "broadcast-" + String(seq)),
        audience: str(p, "audience"),
        body: str(p, "body"),
        // A DEDICATED field, never taken from `body`. An approver who wants
        // this broadcast to be able to supply the client headline has to
        // write that sentence explicitly; nothing here infers it.
        clientHeadline: optStr(p, "clientHeadline") ?? null,
        approvedBy: event.approvedBy ?? event.actorId,
        adapter: null,
        approvedAtSeq: seq,
        attempts: [],
        manualRequired: false,
        manualLogged: false,
      };
      return { ...base, broadcasts: [...base.broadcasts, record] };
    }

    case "DispatchAttempted": {
      // Acceptance is not receipt. The strongest claim an adapter can support is
      // `accepted_delivery_unverified`, and nothing upgrades it to delivered.
      const id = str(p, "broadcastId");
      const adapter = str(p, "adapter", "SIMULATED");
      const outcome: DispatchStatus =
        str(p, "outcome") === "attempted" ? "attempted" : "accepted_delivery_unverified";
      return {
        ...base,
        broadcasts: withBroadcast(base.broadcasts, id, (b) => ({
          ...b,
          adapter,
          attempts: [
            ...b.attempts,
            {
              seq,
              status: outcome,
              detail:
                outcome === "attempted"
                  ? "Adapter " + adapter + " was handed the message. Nothing has been confirmed."
                  : "Adapter " + adapter + " accepted the message. Delivery is unverified.",
            },
          ],
        })),
      };
    }

    case "DispatchAttemptFailed": {
      // A failed attempt stays visible forever, including after a later manual
      // announcement succeeds.
      const id = str(p, "broadcastId");
      return {
        ...base,
        broadcasts: withBroadcast(base.broadcasts, id, (b) => ({
          ...b,
          attempts: [
            ...b.attempts,
            { seq, status: "failed", detail: str(p, "detail", "Dispatch failed.") },
          ],
        })),
      };
    }

    case "ManualAnnouncementRequired": {
      const id = str(p, "broadcastId");
      return {
        ...base,
        broadcasts: withBroadcast(base.broadcasts, id, (b) => ({ ...b, manualRequired: true })),
      };
    }

    case "ManualAnnouncementLogged": {
      const id = str(p, "broadcastId");
      return {
        ...base,
        manualAnnouncements: base.manualAnnouncements + 1,
        broadcasts: withBroadcast(base.broadcasts, id, (b) => ({
          ...b,
          manualLogged: true,
          attempts: [
            ...b.attempts,
            {
              seq,
              status: "announced_manually",
              detail:
                "Announced in person by " +
                str(p, "observedBy", "unnamed staff") +
                " in zone " +
                str(p, "zoneId", "unspecified") +
                ".",
            },
          ],
        })),
      };
    }

    case "MediaLinkRegistered": {
      const record: MediaRecord = {
        id: str(p, "mediaId", "media-" + String(seq)),
        url: str(p, "url"),
        capturer: str(p, "capturer"),
        zoneId: str(p, "zoneId"),
        mediaType: str(p, "mediaType"),
        consent: "unknown",
      };
      return { ...base, media: [...base.media, record] };
    }

    case "ConsentStateChanged": {
      const id = str(p, "mediaId");
      const to = oneOf(CONSENT_STATES, str(p, "to"), "unknown");
      return {
        ...base,
        media: base.media.map((m) => (m.id === id ? { ...m, consent: to } : m)),
      };
    }

    case "ReportFreezeRequested":
      return { ...base, phase: "closed" };

    case "LaunchReportVersionFrozen":
      return {
        ...base,
        phase: "reported",
        reportVersions: [...base.reportVersions, num(p, "version", base.reportVersions.length + 1)],
      };

    case "ClaimOpened": {
      const record: ClaimRecord = {
        id: str(p, "claimId", "claim-" + String(seq)),
        credentialCode: str(p, "credentialCode"),
        kind: str(p, "kind"),
        narrative: str(p, "narrative"),
        status: "open",
        openedAtSeq: seq,
        updates: [],
      };
      return { ...base, claims: [...base.claims, record] };
    }

    case "ClaimUpdated": {
      const id = str(p, "claimId");
      const status = str(p, "status", "open");
      const note = str(p, "note");
      return {
        ...base,
        claims: base.claims.map((c) =>
          c.id === id
            ? { ...c, status, updates: [...c.updates, { seq, status, note }] }
            : c,
        ),
      };
    }

    case "PromiseBackingImpaired":
    case "PromiseBackingRestored":
    case "PromiseExpired":
      return base;

    default:
      return base;
  }
}

export function foldEvents(
  events: readonly OperationalEvent[],
  seed?: ProjectorState,
): ProjectorState {
  let state = seed ?? initialState();
  // Defensive: order by recorded seq and nothing else, ever.
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  for (const event of ordered) state = reduce(state, event);
  return state;
}

// ---------------------------------------------------------------------------
// Derived figures
// ---------------------------------------------------------------------------

function ageSeconds(nowIso: string, thenIso: string | null): number | null {
  if (thenIso === null) return null;
  const now = Date.parse(nowIso);
  const then = Date.parse(thenIso);
  if (!Number.isFinite(now) || !Number.isFinite(then)) return null;
  return Math.max(0, Math.floor((now - then) / 1000));
}

const SQ_FT_PER_SQ_M = 10.763910416709722;

function zoneCapacity(zone: ZoneRecord, graphSeq: number | null): Metric<number> {
  const inputSeqs = graphSeq === null ? [zone.definedAtSeq] : [graphSeq];
  if (zone.areaSqFt <= 0 || zone.capacityParam <= 0) {
    return unavailable("insufficient_data", "Zone area or capacity parameter is not published.");
  }
  if (zone.capacityMethod === "still_persons_per_sq_m") {
    const sqM = zone.areaSqFt / SQ_FT_PER_SQ_M;
    return measured(Math.floor(sqM * zone.capacityParam), "DERIVED", {
      formula: "floor((areaSqFt / 10.7639) * personsPerSqM)",
      inputSeqs,
      caveat: "A density figure informs a human decision. It does not certify safety.",
    });
  }
  // Both fruin_sq_ft_per_person and nfpa_occupant_load divide area by a
  // per-person factor. Exactly one method is used; never an average of several.
  return measured(Math.floor(zone.areaSqFt / zone.capacityParam), "DERIVED", {
    formula: "floor(areaSqFt / " + zone.capacityMethod + "Param)",
    inputSeqs,
    caveat: "A density figure informs a human decision. It does not certify safety.",
  });
}

function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function waitMetric(
  state: ProjectorState,
): Metric<{ min: number; median: number; p90: number; max: number; samples: number }> {
  const samples = [...state.waitSamples].sort((a, b) => a - b);
  if (samples.length === 0) {
    // Not zero. We did not measure the wait, and saying "0 minutes" would be a
    // different, false claim.
    return unavailable("not_measured", "No wait samples have been recorded for this launch.");
  }
  const mid = samples.length % 2 === 1
    ? samples[(samples.length - 1) / 2]
    : (samples[samples.length / 2 - 1] + samples[samples.length / 2]) / 2;
  return measured(
    {
      min: round1(samples[0]),
      median: round1(mid),
      p90: round1(percentile(samples, 0.9)),
      max: round1(samples[samples.length - 1]),
      samples: samples.length,
    },
    "OBSERVED",
    {
      inputSeqs: state.waitSampleSeqs,
      caveat: "Sampled waits describe the parties that were sampled, not everyone in line.",
    },
  );
}

function checkedInMetric(state: ProjectorState): Metric<number> {
  const fromCredentials = state.credentials.reduce((total, c) => total + c.partySize, 0);
  const total = state.anonymousCheckedIn + fromCredentials;
  if (state.checkInSeqs.length === 0) {
    return unavailable("not_measured", "No check-in has been recorded for this launch.");
  }
  return measured(total, "OBSERVED", {
    formula: "sum(anonymous batch counts) + sum(credential party sizes)",
    inputSeqs: state.checkInSeqs,
  });
}

function inventoryProjection(state: ProjectorState, nowIso: string): InventoryProjection {
  const byState: Record<InventoryState, number> = {
    expected: 0,
    received: 0,
    inspected: 0,
    saleable: 0,
    reserved: 0,
    redeemed: 0,
    held: 0,
    damaged: 0,
    staff_allocated: 0,
    withdrawn: 0,
  };
  for (const lot of state.lots) byState[lot.state] += lot.units;
  byState.expected = state.expectedUnits;

  const countAgeSec = ageSeconds(nowIso, state.lastCountAt);
  const reasons: string[] = [...state.inventoryUncertaintyReasons];
  // A count older than an hour is a freeze condition in the ledger algorithm.
  if (countAgeSec !== null && countAgeSec > 3600) {
    reasons.push("Physical count is more than 60 minutes old.");
  }
  if (state.lastCountAt === null && state.lots.length > 0) {
    reasons.push("No physical count has been recorded.");
  }
  return {
    byState,
    lots: state.lots.map((l) => ({
      lotId: l.lotId,
      variantId: l.variantId,
      state: l.state,
      units: l.units,
    })),
    countAgeSec,
    uncertain: state.inventoryUncertain || reasons.length > 0,
    uncertaintyReasons: reasons,
  };
}

const REQUIRED_ACTION_LABELS: Record<RequiredActionKind, { label: string; detail: string }> = {
  HOLD_ENTRY: {
    label: "Hold entry",
    detail: "Stop admitting new parties until a defensible frontier is re-established.",
  },
  APPROVE_CUTOFF: {
    label: "Approve a cutoff",
    detail: "A named approver must set the last position that can still be served.",
  },
  PUBLISH_UPDATE: {
    label: "Publish an update",
    detail: "Everyone still waiting must be told what changed, and when.",
  },
  MANUAL_ANNOUNCEMENT: {
    label: "Announce in person",
    detail: "Dispatch could not be confirmed. Someone has to say it out loud.",
  },
  RECONCILE_OFFLINE: {
    label: "Reconcile offline devices",
    detail: "Queue order stays provisional until every offline outbox is merged.",
  },
};

function requiredActionProjections(
  state: ProjectorState,
): readonly RequiredActionProjection[] {
  return state.requiredActions.map((a) => {
    const copy = REQUIRED_ACTION_LABELS[a.kind];
    return {
      kind: a.kind,
      raisedAtSeq: a.raisedAtSeq,
      resolvedAtSeq: a.resolvedAtSeq,
      label: copy.label,
      detail: a.detail.length > 0 ? a.detail : copy.detail,
    };
  });
}

function broadcastStatus(b: BroadcastRecord): DispatchStatus {
  if (b.manualLogged) return "announced_manually";
  const last = b.attempts.length === 0 ? null : b.attempts[b.attempts.length - 1];
  if (last === null) return "approved";
  return last.status;
}

function commsProjection(state: ProjectorState): CommsProjection {
  let failed = 0;
  for (const b of state.broadcasts) {
    for (const a of b.attempts) if (a.status === "failed") failed += 1;
  }
  return {
    broadcasts: state.broadcasts.map((b) => ({
      id: b.id,
      audience: b.audience,
      body: b.body,
      approvedBy: b.approvedBy,
      status: broadcastStatus(b),
      adapter: b.adapter,
      attempts: b.attempts,
    })),
    // Never a number. No adapter in this system can observe receipt, so a count
    // of "delivered" messages would be a claim we cannot support.
    deliveryConfirmed: unavailable(
      "not_applicable",
      "No adapter here can confirm receipt. Acceptance by a gateway is not delivery.",
    ),
    failed,
    manualAnnouncementsObserved: state.manualAnnouncements,
    staffAcknowledgements: state.staffAcknowledgements,
  };
}

function mediaProjection(state: ProjectorState): MediaProjection {
  return {
    items: state.media.map((m) => ({
      id: m.id,
      url: m.url,
      capturer: m.capturer,
      zoneId: m.zoneId,
      mediaType: m.mediaType,
      consent: m.consent,
      includedInReport: m.consent === "cleared",
    })),
    note: "Only media with a cleared consent state is eligible for the launch report.",
  };
}

/** CONFIRMED #14: `ClaimOpened`/`ClaimUpdated` are folded into `state.claims`
 *  above; this is the read side that finally exposes them. */
function claimProjections(state: ProjectorState): readonly ClaimProjection[] {
  return state.claims.map((c) => ({
    id: c.id,
    credentialCode: c.credentialCode,
    kind: c.kind,
    narrative: c.narrative,
    status: c.status,
    openedAtSeq: c.openedAtSeq,
    updates: c.updates.map((u) => ({ seq: u.seq, status: u.status, note: u.note })),
  }));
}

function hoursOverlap(a: ShiftRecord, fromHour: string, toHour: string): boolean {
  if (a.callTime === "" || a.endTime === "" || fromHour === "" || toHour === "") return true;
  return a.callTime < toHour && a.endTime > fromHour;
}

function staffingProjection(state: ProjectorState): StaffingProjection {
  const buckets = state.staffingRequirements.map((r) => {
    const matching = state.shifts.filter(
      (s) => s.role === r.role && !s.replaced && hoursOverlap(s, r.fromHour, r.toHour),
    );
    return {
      role: r.role,
      fromHour: r.fromHour,
      toHour: r.toHour,
      required: r.count,
      assigned: matching.filter((s) => !s.standby).length,
      standby: matching.filter((s) => s.standby).length,
    };
  });

  const conflicts = buckets
    .filter((b) => b.assigned < b.required)
    .map(
      (b) =>
        b.role +
        " " +
        b.fromHour +
        "-" +
        b.toHour +
        ": " +
        String(b.assigned) +
        " assigned against " +
        String(b.required) +
        " required",
    );

  let totalCapacity = 0;
  let capacityKnown = false;
  for (const zone of state.zones) {
    const metric = zoneCapacity(zone, state.zoneGraphSeq);
    if (metric.kind === "measured") {
      totalCapacity += metric.value;
      capacityKnown = true;
    }
  }

  const crowdManagerRequirement: Metric<number> = capacityKnown
    ? measured(Math.ceil(totalCapacity / 250), "UNVERIFIED", {
        formula: "ceil(total published zone capacity / 250)",
        inputSeqs: state.zoneGraphSeq === null ? [] : [state.zoneGraphSeq],
        source: "Commonly cited 1:250 crowd-manager ratio.",
        caveat:
          "The 1:250 ratio could not be verified against a primary source. Confirm the ratio and its applicability with the authority having jurisdiction. This is not a compliance determination.",
      })
    : unavailable("insufficient_data", "No zone graph has been published.");

  const securityGuidance: Metric<{ low: number; high: number }> = capacityKnown
    ? measured(
        { low: Math.ceil(totalCapacity / 250), high: Math.ceil(totalCapacity / 100) },
        "UNVERIFIED",
        {
          formula: "ceil(capacity / 250) to ceil(capacity / 100)",
          inputSeqs: state.zoneGraphSeq === null ? [] : [state.zoneGraphSeq],
          caveat:
            "A planning range only. Security staffing is set by the venue, the operator and any authority having jurisdiction, not by this figure.",
        },
      )
    : unavailable("insufficient_data", "No zone graph has been published.");

  return { buckets, crowdManagerRequirement, securityGuidance, conflicts };
}

function readinessProjection(state: ProjectorState): ReadinessProjection {
  const evidence = (seq: number | null): string | null => (seq === null ? null : "seq " + String(seq));
  const receivedUnits =
    unitsInState(state.lots, "received") +
    unitsInState(state.lots, "inspected") +
    unitsInState(state.lots, "saleable") +
    unitsInState(state.lots, "reserved");

  const gates = [
    {
      id: "zone_graph",
      label: "Line and zone graph published",
      blocking: true,
      satisfied: state.zones.length > 0,
      owner: "planning",
      evidence: evidence(state.zoneGraphSeq),
      blockedBy: state.zones.length > 0 ? [] : ["No zone graph has been published."],
    },
    {
      id: "policy",
      label: "Policy version published",
      blocking: true,
      satisfied: state.policyVersion > 0,
      owner: "planning",
      evidence: evidence(state.policySeq),
      blockedBy: state.policyVersion > 0 ? [] : ["No policy version is in force."],
    },
    {
      id: "risk_register",
      label: "Risk register published with no blocking residual risk",
      blocking: true,
      satisfied: state.riskRowCount > 0 && state.blockingRisks.length === 0,
      owner: "planning",
      evidence: evidence(state.riskRegisterSeq),
      blockedBy:
        state.riskRowCount === 0
          ? ["No risk register has been published."]
          : state.blockingRisks.map((id) => "High residual risk " + id + " blocks readiness."),
    },
    {
      id: "staffing_plan",
      label: "Staffing plan published",
      blocking: true,
      satisfied: state.staffingRequirements.length > 0,
      owner: "workforce",
      evidence: evidence(state.staffingPlanSeq),
      blockedBy: state.staffingRequirements.length > 0 ? [] : ["No staffing plan has been published."],
    },
    {
      id: "crew_roster",
      label: "Crew roster published",
      blocking: true,
      satisfied: state.shifts.length > 0,
      owner: "workforce",
      evidence: null,
      blockedBy: state.shifts.length > 0 ? [] : ["No crew roster has been published."],
    },
    {
      id: "inventory_received",
      label: "Inventory physically received",
      blocking: true,
      satisfied: receivedUnits > 0,
      owner: "live-ops",
      evidence: evidence(state.lastCountSeq),
      blockedBy: receivedUnits > 0 ? [] : ["Nothing has been received on the floor."],
    },
    {
      id: "station_script",
      label: "Station script published",
      blocking: false,
      satisfied: state.stationScriptVersion > 0,
      owner: "comms-evidence",
      evidence: null,
      blockedBy: [],
    },
  ];

  return {
    ready: gates.filter((g) => g.blocking).every((g) => g.satisfied),
    gates,
  };
}

function incidentProjections(state: ProjectorState): readonly IncidentProjection[] {
  return state.incidents.map((i) => ({
    id: i.id,
    severity: i.severity,
    zoneId: i.zoneId,
    kind: i.kind,
    open: i.open,
    openedAtSeq: i.openedAtSeq,
    closedAtSeq: i.closedAtSeq,
    activities: i.activities,
  }));
}

function zoneProjections(state: ProjectorState): readonly ZoneProjection[] {
  return state.zones.map((z): ZoneProjection => ({
    id: z.id,
    label: z.label,
    type: z.type,
    state: z.state,
    capacity: zoneCapacity(z, state.zoneGraphSeq),
    areaSqFt: z.areaSqFt,
    requiresAttendant: z.requiresAttendant,
    stateChangedBy: z.stateChangedBy ?? undefined,
    stateReason: z.stateReason ?? undefined,
  }));
}

export interface ProjectContext {
  /** From the Clock port. Never read from the wall clock inside this module. */
  readonly nowIso: string;
  readonly fixtureGeneration: number;
}

/**
 * Assemble the operator console. The promise ledger is computed by the promise
 * engine and handed in, so this file has no dependency on that workstream.
 */
export function toConsole(
  state: ProjectorState,
  ctx: ProjectContext,
  ledger: PromiseLedgerProjection,
): ConsoleProjection {
  return {
    launchId: state.launchId,
    name: state.name,
    phase: state.phase,
    throughSeq: state.throughSeq,
    projectorVersion: PROJECTOR_VERSION,
    fixtureGeneration: ctx.fixtureGeneration,
    checkedIn: checkedInMetric(state),
    waitMinutes: waitMetric(state),
    zones: zoneProjections(state),
    inventory: inventoryProjection(state, ctx.nowIso),
    ledger,
    requiredActions: requiredActionProjections(state),
    incidents: incidentProjections(state),
    comms: commsProjection(state),
    staffing: staffingProjection(state),
    readiness: readinessProjection(state),
    policyVersion: state.policyVersion,
    stationScriptVersion: state.stationScriptVersion,
    media: mediaProjection(state),
    claims: claimProjections(state),
  };
}

/**
 * Everything a station phone needs that is NOT already on the console
 * projection. Assembled here because it comes from projector state; the
 * redaction itself lives in audience.ts.
 */
export interface StationContext {
  readonly station: string;
  readonly zoneState: ZoneState;
  readonly script: readonly string[];
  readonly scriptVersion: number;
  readonly acknowledged: boolean;
  readonly unitsRemainingLabel: string;
}

export function buildStationContext(state: ProjectorState, station: string): StationContext {
  const zone = state.zones.find((z) => z.id === station);
  const saleable = unitsInState(state.lots, "saleable");
  const uncertain = state.inventoryUncertain;
  const label = uncertain
    ? "Stock is unverified. Do not quote a number."
    : state.lots.length === 0
      ? "No stock has been received."
      : String(saleable) + " units saleable, " + String(unitsInState(state.lots, "reserved")) + " reserved";
  return {
    station,
    zoneState: zone === undefined ? "open" : zone.state,
    script: state.stationScript,
    scriptVersion: state.stationScriptVersion,
    acknowledged: state.acknowledgedStations.includes(station),
    unitsRemainingLabel: label,
  };
}

export { ageSeconds, unitsInState };
