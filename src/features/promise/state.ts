/**
 * Step 1 and 2 of the algorithm: fold the recorded event stream into queue,
 * entitlement, inventory, throughput and promise state.
 *
 * Ordering is by RECORDED SEQUENCE, always. An offline device submits events
 * whose `occurredAt` precedes events already recorded; sorting on device clocks
 * makes the ledger explain decisions in an order that never happened.
 */
import type { EventType, OperationalEvent, QueueEntryState } from "@/contracts/events";
import {
  parseIso,
  readBoolean,
  readNumber,
  readNumberList,
  readObject,
  readObjectList,
  readString,
  readStringList,
  type Payload,
} from "./payloads";
import {
  emptyInventoryCounts,
  isActiveQueueState,
  type Anomaly,
  type CutoffState,
  type EntitlementPool,
  type LedgerState,
  type Lot,
  type ObservedBucket,
  type OverrideRecord,
  type PolicyState,
  type PromiseRecord,
  type QueueEntry,
  type ThroughputStationConfig,
} from "./types";

const DEFAULT_WINDOW_MIN = 5;

/** Deterministic order: (queue_anchor, sibling_order, queue_entry_id). */
export function compareEntries(a: QueueEntry, b: QueueEntry): number {
  if (a.blockOrder !== b.blockOrder) return a.blockOrder - b.blockOrder;
  if (a.counter !== b.counter) return a.counter - b.counter;
  const n = Math.max(a.siblingPath.length, b.siblingPath.length);
  for (let i = 0; i < n; i += 1) {
    const av = i < a.siblingPath.length ? a.siblingPath[i] : -1;
    const bv = i < b.siblingPath.length ? b.siblingPath[i] : -1;
    if (av !== bv) return av - bv;
  }
  if (a.entryId === b.entryId) return 0;
  return a.entryId < b.entryId ? -1 : 1;
}

function padCounter(counter: number): string {
  return String(counter).padStart(4, "0");
}

export function composeCredentialCode(blockPrefix: string, counter: number): string {
  return blockPrefix + "-" + padCounter(counter);
}

function emptyState(): LedgerState {
  return {
    launchId: "",
    basisSeq: 0,
    policy: null,
    policyHistory: [],
    entries: [],
    entriesById: new Map<string, QueueEntry>(),
    entriesByCode: new Map<string, QueueEntry>(),
    pools: new Map<string, EntitlementPool>(),
    promises: [],
    promisesByEntry: new Map<string, PromiseRecord[]>(),
    promisesById: new Map<string, PromiseRecord>(),
    lots: new Map<string, Lot>(),
    expectedByVariant: new Map<string, number>(),
    stations: new Map<string, ThroughputStationConfig>(),
    configuredCloseCushionMin: null,
    buckets: [],
    overrides: [],
    cutoff: null,
    openUncertainty: [],
    offlineOutboxOpen: new Set<string>(),
    anomalies: [],
    lastInventoryCountAtMs: null,
    lastInventoryCountSeq: 0,
    seenDeviceSubmissions: new Set<string>(),
  };
}

function note(state: LedgerState, seq: number, kind: string, detail: string): void {
  state.anomalies.push({ seq, kind, detail });
}

/**
 * Inventory events come in two shapes. `CommandPayloads` declares them
 * single-lot (`lotId` + `units`), but a receipt that inspects or releases every
 * lot at one recorded sequence carries a `lots` array. Reading only `lotId`
 * moved nothing, which left the ledger with no saleable stock and no promises.
 */
function lotMoves(p: Payload): readonly { lotId: string; units: number; variantId: string }[] {
  const out: { lotId: string; units: number; variantId: string }[] = [];
  for (const raw of readObjectList(p, "lots")) {
    const lotId = readString(raw, "lotId");
    const units = readNumber(raw, "units");
    if (lotId !== null && units !== null && units > 0) {
      out.push({ lotId, units, variantId: readString(raw, "variantId") ?? readString(p, "variantId") ?? "" });
    }
  }
  if (out.length > 0) return out;
  const lotId = readString(p, "lotId");
  const units = readNumber(p, "units");
  if (lotId === null || units === null) return [];
  return [{ lotId, units, variantId: readString(p, "variantId") ?? "" }];
}

function getLot(state: LedgerState, lotId: string, variantId: string): Lot {
  const existing = state.lots.get(lotId);
  if (existing) {
    if (existing.variantId === "" && variantId !== "") existing.variantId = variantId;
    return existing;
  }
  const lot: Lot = {
    lotId,
    variantId,
    counts: emptyInventoryCounts(),
    lastCountSeq: 0,
    lastCountAtMs: null,
    conflictingDeviceTransitions: false,
    physicalDiscrepancy: false,
  };
  state.lots.set(lotId, lot);
  return lot;
}

function markCounted(state: LedgerState, lot: Lot, seq: number, atMs: number | null): void {
  lot.lastCountSeq = seq;
  if (atMs !== null) {
    lot.lastCountAtMs = atMs;
    if (state.lastInventoryCountAtMs === null || atMs > state.lastInventoryCountAtMs) {
      state.lastInventoryCountAtMs = atMs;
    }
  }
  if (seq > state.lastInventoryCountSeq) state.lastInventoryCountSeq = seq;
}

function observationMs(ev: OperationalEvent, p: Payload, ...keys: readonly string[]): number | null {
  const explicit = parseIso(readString(p, ...keys));
  if (explicit !== null) return explicit;
  return parseIso(ev.recordedAt);
}

/** Withdrawal eats unpromised stock first. It must never silently take a promise. */
const WITHDRAW_ORDER = ["saleable", "inspected", "received", "held", "staff_allocated", "reserved"] as const;

/**
 * Movement is CLAMPED to the stock the lot actually holds, exactly as the
 * console projector clamps it (`src/server/projector-core.ts`, InventoryWithdrawn).
 *
 * Adding the unmatched excess to `withdrawn` invents units: it makes the lot's
 * totals larger than anything ever received, and it makes the two projectors
 * report different physical truths for the same recorded event, so the console
 * and the after-action report would disagree about how much stock existed. The
 * honest record is that the withdrawal was declared for more than we hold: move
 * what is there, mark the lot as carrying an unresolved physical discrepancy,
 * and report the shortfall as an OBSERVED anomaly.
 */
function applyWithdrawal(lot: Lot, units: number): { fromReserved: number; shortfall: number } {
  let remaining = units;
  let fromReserved = 0;
  for (const bucket of WITHDRAW_ORDER) {
    if (remaining <= 0) break;
    const have = lot.counts[bucket];
    const take = Math.min(have, remaining);
    if (take > 0) {
      lot.counts[bucket] = have - take;
      lot.counts.withdrawn += take;
      remaining -= take;
      if (bucket === "reserved") fromReserved += take;
    }
  }
  if (remaining > 0) {
    // Physically impossible against what we hold: a discrepancy, not a transfer.
    lot.physicalDiscrepancy = true;
  }
  return { fromReserved, shortfall: remaining };
}

function mapToQueueState(to: string): QueueEntryState | null {
  switch (to) {
    case "issued":
    case "present":
    case "unlocated":
    case "admitted":
    case "redeemed":
    case "void":
    case "expired":
      return to;
    case "confirmed_left":
    case "left":
      return "confirmed_left";
    default:
      return null;
  }
}

function livePromisesFor(state: LedgerState, entryId: string): PromiseRecord[] {
  const list = state.promisesByEntry.get(entryId);
  if (!list) return [];
  return list.filter((p) => p.status === "firm" || p.status === "at_risk");
}

function attachPromise(state: LedgerState, promise: PromiseRecord): void {
  state.promises.push(promise);
  state.promisesById.set(promise.promiseId, promise);
  const list = state.promisesByEntry.get(promise.entryId);
  if (list) list.push(promise);
  else state.promisesByEntry.set(promise.entryId, [promise]);
}

function releaseReservation(state: LedgerState, promise: PromiseRecord): void {
  const lot = state.lots.get(promise.lotId);
  if (!lot) return;
  const give = Math.min(lot.counts.reserved, promise.units);
  lot.counts.reserved -= give;
  lot.counts.saleable += give;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function handleThroughputConfig(state: LedgerState, ev: OperationalEvent): void {
  const cfg = readObject(ev.payload, "throughput");
  if (!cfg) return;
  const cushion = readNumber(cfg, "closeCushionMin", "closeCushionMinutes");
  if (cushion !== null) state.configuredCloseCushionMin = cushion;

  const stations = readObjectList(cfg, "stations");
  for (const s of stations) {
    const id = readString(s, "id", "stationId");
    const lower = readNumber(s, "lowerBoundPerMin", "peoplePerMinuteLow", "configuredLowerBoundPerMin");
    if (id === null || lower === null) continue;
    state.stations.set(id, {
      id,
      label: readString(s, "label") ?? id,
      mandatory: readBoolean(s, "mandatory") ?? true,
      lowerBoundPerMin: lower,
    });
  }
  const single = readNumber(cfg, "configuredLowerBoundPerMin", "lowerBoundPerMin");
  if (single !== null && stations.length === 0) {
    const id = readString(cfg, "stationId") ?? "entry";
    state.stations.set(id, { id, label: id, mandatory: true, lowerBoundPerMin: single });
  }
}

function handlePolicy(state: LedgerState, ev: OperationalEvent): void {
  const p = ev.payload;
  const version = readNumber(p, "version");
  if (version === null) {
    note(state, ev.seq, "policy_without_version", "PolicyVersionPublished carried no version");
    return;
  }
  const allowed = readStringList(p, "allowedVariants");
  const policy: PolicyState = {
    version,
    supersedes: readNumber(p, "supersedes"),
    perPersonLimit: readNumber(p, "perPersonLimit") ?? 1,
    promiseGracePeriodMin: readNumber(p, "promiseGracePeriodMin") ?? 0,
    reentryPolicy: readString(p, "reentryPolicy") ?? "",
    allowedVariants: allowed,
    freeVariantChoice:
      readBoolean(p, "freeVariantChoice") ?? (allowed !== null && allowed.length > 1),
    publishedSeq: ev.seq,
  };
  state.policyHistory.push(policy);
  // A superseding decision version, never an edit: history keeps every version,
  // and the governing policy is simply the most recently recorded one.
  state.policy = policy;
}

function createEntry(
  state: LedgerState,
  ev: OperationalEvent,
  p: Payload,
  counter: number,
  blockId: string,
  blockPrefix: string,
  blockOrder: number,
  partySize: number,
): void {
  const explicitCode = readString(p, "credentialCode");
  const code = explicitCode !== null ? explicitCode : composeCredentialCode(blockPrefix, counter);
  const deviceId = readString(p, "deviceId");
  const deviceSequence = readNumber(p, "deviceSequence");
  const offline = readBoolean(p, "offline") ?? false;
  const reconciled = readBoolean(p, "reconciled") ?? false;

  // Sync is idempotent on (device_id, device_sequence).
  if (deviceId !== null && deviceSequence !== null) {
    const key = deviceId + "#" + String(deviceSequence);
    if (state.seenDeviceSubmissions.has(key)) return;
    state.seenDeviceSubmissions.add(key);
  }

  const existing = state.entriesByCode.get(code);
  if (existing) {
    // Two devices submitted the same display token. Quarantine BOTH. Picking
    // the first to arrive would hand one guest another guest's position on the
    // strength of network latency.
    existing.quarantined = true;
    existing.notes.push("duplicate_display_token:" + code);
    const dup: QueueEntry = makeEntry(ev, code + "@dup" + String(ev.seq), code, blockId, blockOrder, counter, partySize, p);
    dup.quarantined = true;
    dup.provisional = true;
    dup.notes.push("duplicate_display_token:" + code);
    state.entries.push(dup);
    state.entriesById.set(dup.entryId, dup);
    note(state, ev.seq, "duplicate_display_token", "both credentials for " + code + " quarantined");
    return;
  }

  const entry = makeEntry(ev, code, code, blockId, blockOrder, counter, partySize, p);
  entry.provisional = offline && !reconciled;
  entry.policyVersionAtIssue = state.policy ? state.policy.version : 0;
  state.entries.push(entry);
  state.entriesById.set(entry.entryId, entry);
  state.entriesByCode.set(code, entry);

  const poolId = readString(p, "entitlementPoolId") ?? "pool_" + code;
  entry.entitlementPoolId = poolId;
  if (!state.pools.has(poolId)) {
    const limit = state.policy ? state.policy.perPersonLimit : 1;
    state.pools.set(poolId, { poolId, maxUnits: limit * partySize, rootEntryId: entry.entryId });
  }
}

function makeEntry(
  ev: OperationalEvent,
  entryId: string,
  code: string,
  blockId: string,
  blockOrder: number,
  counter: number,
  partySize: number,
  p: Payload,
): QueueEntry {
  return {
    entryId,
    credentialCode: code,
    blockId,
    blockOrder,
    counter,
    siblingPath: [],
    parentEntryId: null,
    partySize,
    state: "issued",
    entitlementPoolId: "pool_" + code,
    policyVersionAtIssue: 0,
    accessibleLane: readBoolean(p, "accessibleLane") ?? false,
    provisional: false,
    quarantined: false,
    supersededBySplit: false,
    childEntryIds: [],
    deviceId: readString(p, "deviceId"),
    deviceSequence: readNumber(p, "deviceSequence"),
    issuedSeq: ev.seq,
    lastSeq: ev.seq,
    unlocatedSeq: null,
    unlocatedAtMs: null,
    reentryPending: false,
    notes: [],
  };
}

function handleCredentialIssued(state: LedgerState, ev: OperationalEvent): void {
  const p = ev.payload;
  const blockId = readString(p, "blockId") ?? "BLK";
  const blockPrefix = readString(p, "blockPrefix") ?? blockId;
  const blockOrder = readNumber(p, "blockOrder") ?? 0;
  const partySize = readNumber(p, "partySize") ?? 1;

  const from = readNumber(p, "counterFrom");
  const to = readNumber(p, "counterTo");
  if (from !== null && to !== null && to >= from) {
    for (let c = from; c <= to; c += 1) {
      createEntry(state, ev, p, c, blockId, blockPrefix, blockOrder, partySize);
    }
    return;
  }
  const counter = readNumber(p, "counter");
  if (counter === null) {
    note(state, ev.seq, "credential_without_counter", "CredentialIssued carried no counter");
    return;
  }
  createEntry(state, ev, p, counter, blockId, blockPrefix, blockOrder, partySize);
}

function handleCredentialStateChanged(state: LedgerState, ev: OperationalEvent): void {
  const p = ev.payload;
  const code = readString(p, "credentialCode");
  if (code === null) return;
  const entry = state.entriesByCode.get(code);
  if (!entry) {
    note(state, ev.seq, "state_change_unknown_credential", code);
    return;
  }
  entry.lastSeq = ev.seq;
  const to = readString(p, "to");
  if (to === null) return;

  if (to === "quarantined") {
    entry.quarantined = true;
    entry.notes.push("quarantined:" + (readString(p, "reason") ?? "unspecified"));
    return;
  }
  const reason = readString(p, "reason") ?? "";
  if (reason === "reconciled" || (readBoolean(p, "reconciled") ?? false)) {
    entry.provisional = false;
  }

  const next = mapToQueueState(to);
  if (next === null) {
    entry.notes.push("credential_state:" + to);
    return;
  }

  if (entry.state === "expired" && isActiveQueueState(next)) {
    // A returning guest does not silently regain position or reservation. The
    // published re-entry policy decides, and it needs a new credential.
    entry.reentryPending = true;
    entry.notes.push("reentry_requires_policy:" + (state.policy ? state.policy.reentryPolicy : "unpublished"));
    note(state, ev.seq, "reentry_after_expiry", code + " scanned again after expiry; position not restored");
    return;
  }
  entry.state = next;
}

function handlePartySplit(state: LedgerState, ev: OperationalEvent): void {
  const p = ev.payload;
  const code = readString(p, "credentialCode");
  const sizes = readNumberList(p, "childSizes");
  if (code === null || sizes === null || sizes.length === 0) return;
  const parent = state.entriesByCode.get(code);
  if (!parent) {
    note(state, ev.seq, "split_unknown_credential", code);
    return;
  }
  if (!isActiveQueueState(parent.state)) {
    note(state, ev.seq, "split_of_inactive_party", code);
    return;
  }
  const total = sizes.reduce((a, b) => a + b, 0);
  if (total !== parent.partySize) {
    // sum(child sizes) must equal the original size. A split that does not
    // balance is rejected outright rather than quietly inventing people.
    note(
      state,
      ev.seq,
      "split_size_mismatch",
      code + ": children sum to " + String(total) + " but party size is " + String(parent.partySize),
    );
    return;
  }

  const codes = readStringList(p, "childCodes");
  const live = livePromisesFor(state, parent.entryId);
  const limit = state.policy ? state.policy.perPersonLimit : 1;

  /**
   * EACH PROMISE IS SPLIT SEPARATELY, KEEPING ITS OWN LOT AND VARIANT.
   *
   * Pooling the units of every live promise and then cloning the FIRST
   * promise's lot and variant onto every child detaches the reservation from
   * the promise: a party holding two units on lot_a and one on lot_q would end
   * up with children all claiming lot_a while three units of physical stock
   * still sit reserved across two lots. The lot totals and the promise totals
   * would each look correct on their own and disagree with each other, which is
   * precisely the "reserved inventory can no longer be matched to physical
   * stock" condition the ledger is supposed to detect rather than cause.
   *
   * Splitting cannot create entitlement, so each child still takes at most
   * `size * per_person_limit` units in total across all the promises it
   * inherits, and the sum over children can only fall.
   */
  const sources = live.map((promise) => ({ promise, remaining: promise.units }));
  for (const promise of live) promise.status = "superseded";

  parent.supersededBySplit = true;
  parent.state = "void";
  parent.lastSeq = ev.seq;

  for (let i = 0; i < sizes.length; i += 1) {
    const size = sizes[i];
    const childCode =
      codes !== null && i < codes.length && codes[i].length > 0
        ? codes[i]
        : parent.credentialCode + "-S" + String(i + 1);
    const child: QueueEntry = {
      entryId: parent.entryId + "#" + String(i + 1),
      credentialCode: childCode,
      blockId: parent.blockId,
      blockOrder: parent.blockOrder,
      counter: parent.counter,
      siblingPath: parent.siblingPath.concat([i + 1]),
      parentEntryId: parent.entryId,
      partySize: size,
      state: "present",
      // Children share the parent's entitlement pool. Splitting cannot create
      // entitlement, and it cannot improve priority: the anchor is inherited.
      entitlementPoolId: parent.entitlementPoolId,
      policyVersionAtIssue: parent.policyVersionAtIssue,
      accessibleLane: parent.accessibleLane,
      provisional: parent.provisional,
      quarantined: parent.quarantined,
      supersededBySplit: false,
      childEntryIds: [],
      deviceId: parent.deviceId,
      deviceSequence: null,
      issuedSeq: parent.issuedSeq,
      lastSeq: ev.seq,
      unlocatedSeq: null,
      unlocatedAtMs: null,
      reentryPending: false,
      notes: ["split_from:" + parent.entryId],
    };
    parent.childEntryIds.push(child.entryId);
    state.entries.push(child);
    state.entriesById.set(child.entryId, child);
    state.entriesByCode.set(child.credentialCode, child);

    let childCapacity = size * limit;
    for (const source of sources) {
      if (childCapacity <= 0) break;
      const take = Math.min(source.remaining, childCapacity);
      if (take <= 0) continue;
      source.remaining -= take;
      childCapacity -= take;
      const template = source.promise;
      attachPromise(state, {
        promiseId: template.promiseId + "#" + String(i + 1),
        entryId: child.entryId,
        credentialCode: child.credentialCode,
        entitlementPoolId: child.entitlementPoolId,
        policyVersion: template.policyVersion,
        // The child's backing is the parent promise's backing. Never another
        // promise's lot.
        lotId: template.lotId,
        variantId: template.variantId,
        units: take,
        variantGuaranteed: template.variantGuaranteed,
        override: template.override,
        approvedBy: template.approvedBy,
        authority: template.authority,
        conditions: template.conditions.slice(),
        expiresAt: template.expiresAt,
        issuedSeq: template.issuedSeq,
        basisSeq: ev.seq,
        status: "firm",
        impairments: [],
        explicitlyImpaired: template.explicitlyImpaired,
        derivedFromPromiseId: template.promiseId,
        guestMessage: template.guestMessage,
        staffScript: template.staffScript,
      });
    }
  }

  // Anything the children could not absorb goes back to free stock on THE LOT
  // THAT WAS HOLDING IT, so the release lands where the reservation was.
  for (const source of sources) {
    if (source.remaining <= 0) continue;
    const lot = state.lots.get(source.promise.lotId);
    if (!lot) continue;
    const give = Math.min(lot.counts.reserved, source.remaining);
    lot.counts.reserved -= give;
    lot.counts.saleable += give;
  }
}

/**
 * `CR-0248` -> { prefix: "CR", counter: 248 }. Returns null for anything that is
 * not a display code, so a malformed one is still recorded as an anomaly rather
 * than silently conjuring a queue position.
 */
function parseDisplayCode(code: string): { prefix: string; counter: number } | null {
  const at = code.lastIndexOf("-");
  if (at <= 0 || at === code.length - 1) return null;
  const prefix = code.slice(0, at);
  const digits = code.slice(at + 1);
  if (!/^[0-9]+$/.test(digits)) return null;
  return { prefix, counter: Number(digits) };
}

function issueOnePromise(state: LedgerState, ev: OperationalEvent, p: Payload, code: string, index: number): void {
  let entry = state.entriesByCode.get(code);
  const lotId = readString(p, "lotId");
  const units = readNumber(p, "units") ?? 1;

  // A promise issued against a code with no recorded queue entry is evidence
  // that the entry exists: you cannot promise a position that was never in the
  // line. Rather than drop the promise - which silently emptied the whole
  // ledger - materialise the position the promise refers to and carry on.
  if (entry === undefined) {
    const parsed = parseDisplayCode(code);
    if (parsed !== null) {
      const synthetic: Payload = { ...p, credentialCode: code, partySize: readNumber(p, "partySize") ?? 1 };
      createEntry(
        state,
        ev,
        synthetic,
        parsed.counter,
        readString(p, "blockId") ?? parsed.prefix,
        parsed.prefix,
        0,
        readNumber(p, "partySize") ?? 1,
      );
      entry = state.entriesByCode.get(code);
      if (entry !== undefined) {
        note(state, ev.seq, "queue_entry_implied_by_promise", code);
      }
    }
  }

  if (entry === undefined || lotId === null) {
    note(state, ev.seq, "promise_without_target", code + " lot=" + String(lotId));
    return;
  }
  const variantId = readString(p, "variantId") ?? (state.lots.get(lotId)?.variantId ?? "");
  const lot = getLot(state, lotId, variantId);

  const available = lot.counts.saleable;
  const reserve = Math.min(available, units);
  if (reserve < units) {
    // Recorded, never silently rounded away: a promise issued against stock the
    // ledger cannot see is exactly the discrepancy the buffer exists to catch.
    lot.physicalDiscrepancy = true;
    note(
      state,
      ev.seq,
      "promise_exceeds_saleable",
      code + " wanted " + String(units) + " from " + lotId + ", only " + String(available) + " saleable",
    );
  }
  lot.counts.saleable -= reserve;
  lot.counts.reserved += reserve;

  const baseId = readString(p, "promiseId") ?? "pr_" + String(ev.seq);
  const promiseId = index === 0 && readString(p, "promiseId") !== null ? baseId : baseId + "_" + code;

  attachPromise(state, {
    promiseId,
    entryId: entry.entryId,
    credentialCode: code,
    entitlementPoolId: readString(p, "entitlementPoolId") ?? entry.entitlementPoolId,
    policyVersion: readNumber(p, "policyVersion") ?? (state.policy ? state.policy.version : 0),
    lotId,
    variantId,
    units,
    variantGuaranteed: readBoolean(p, "variantGuaranteed") ?? true,
    override: readBoolean(p, "override") ?? false,
    approvedBy: ev.approvedBy ?? null,
    authority: ev.authority ?? null,
    conditions: readStringList(p, "conditions") ?? [],
    expiresAt: readString(p, "expiresAt"),
    issuedSeq: ev.seq,
    basisSeq: readNumber(p, "basisSeq") ?? ev.seq,
    status: "firm",
    impairments: [],
    explicitlyImpaired: false,
    derivedFromPromiseId: null,
    guestMessage: readString(p, "guestMessage") ?? "",
    staffScript: readString(p, "staffScript") ?? "",
  });
}

function handlePromiseIssued(state: LedgerState, ev: OperationalEvent): void {
  const p = ev.payload;
  const list = readStringList(p, "credentialCodes");
  if (list !== null && list.length > 0) {
    for (let i = 0; i < list.length; i += 1) issueOnePromise(state, ev, p, list[i], i);
    return;
  }
  const from = readNumber(p, "counterFrom");
  const to = readNumber(p, "counterTo");
  if (from !== null && to !== null && to >= from) {
    const prefix = readString(p, "blockPrefix", "blockId") ?? "BLK";
    let i = 0;
    for (let c = from; c <= to; c += 1) {
      issueOnePromise(state, ev, p, composeCredentialCode(prefix, c), i);
      i += 1;
    }
    return;
  }
  const code = readString(p, "credentialCode");
  if (code === null) {
    note(state, ev.seq, "promise_without_credential", "PromiseIssued carried no credential code");
    return;
  }
  issueOnePromise(state, ev, p, code, 0);
}

function resolvePromises(state: LedgerState, p: Payload): PromiseRecord[] {
  const id = readString(p, "promiseId");
  if (id !== null) {
    const one = state.promisesById.get(id);
    return one ? [one] : [];
  }
  const code = readString(p, "credentialCode");
  if (code === null) return [];
  const entry = state.entriesByCode.get(code);
  if (!entry) return [];
  return livePromisesFor(state, entry.entryId);
}

function handleCounter(state: LedgerState, ev: OperationalEvent): void {
  const p = ev.payload;
  const direction = readString(p, "direction");
  if (direction !== "in") return;
  const count = readNumber(p, "count");
  if (count === null) return;
  const windowMin = readNumber(p, "windowMin") ?? DEFAULT_WINDOW_MIN;
  if (windowMin <= 0) return;
  const endMs = observationMs(ev, p, "bucketEndAt", "bucketEnd", "observedAt");
  if (endMs === null) return;
  state.buckets.push({
    seq: ev.seq,
    stationId: readString(p, "stationId") ?? readString(p, "zoneId") ?? "entry",
    endMs,
    windowMin,
    count,
    ratePerMin: count / windowMin,
    valid: readBoolean(p, "valid") ?? true,
    correctedFrom: null,
  });
}

function handleCounterCorrection(state: LedgerState, ev: OperationalEvent): void {
  const p = ev.payload;
  const targetSeq = readNumber(p, "counterEventSeq");
  const corrected = readNumber(p, "correctedCount");
  if (targetSeq === null || corrected === null) return;
  for (const bucket of state.buckets) {
    if (bucket.seq !== targetSeq) continue;
    // Corrections are append-only in spirit: the prior value stays visible.
    bucket.correctedFrom = bucket.count;
    bucket.count = corrected;
    bucket.ratePerMin = corrected / bucket.windowMin;
    note(
      state,
      ev.seq,
      "counter_corrected",
      "seq " + String(targetSeq) + ": " + String(bucket.correctedFrom) + " -> " + String(corrected),
    );
  }
}

function handleOverride(state: LedgerState, ev: OperationalEvent): void {
  const p = ev.payload;
  const record: OverrideRecord = {
    seq: ev.seq,
    subject: readString(p, "subject", "credentialCode") ?? "",
    priorState: readString(p, "priorState") ?? "",
    newState: readString(p, "newState") ?? "",
    reason: ev.reason ?? readString(p, "reason") ?? "",
    expectedEffect: readString(p, "expectedEffect") ?? "",
    actorId: ev.actorId,
    actorRole: ev.actorRole,
    authority: ev.authority ?? null,
    approvedBy: ev.approvedBy ?? null,
    secondApprovalBy: readString(p, "secondApprovalBy"),
    highImpact: readBoolean(p, "highImpact") ?? false,
    grantsPromise:
      (readBoolean(p, "grantsPromise") ?? false) ||
      readString(p, "newState") === "firm_promise",
    honoured: true,
    rejectionReason: null,
  };
  if (record.approvedBy === null) {
    record.honoured = false;
    record.rejectionReason = "no_approval_recorded";
  } else if (record.highImpact && record.secondApprovalBy === null) {
    record.honoured = false;
    record.rejectionReason = "high_impact_override_needs_second_approval";
  }
  // Append-only. History is never renumbered and disadvantaged parties are
  // never hidden; a rejected override stays in the record with its reason.
  state.overrides.push(record);
}

// ---------------------------------------------------------------------------

export function buildLedgerState(events: readonly OperationalEvent[]): LedgerState {
  const state = emptyState();
  const ordered = events.slice().sort((a, b) => a.seq - b.seq);

  for (const ev of ordered) {
    if (ev.seq > state.basisSeq) state.basisSeq = ev.seq;
    if (state.launchId === "") state.launchId = ev.launchId;
    handleThroughputConfig(state, ev);
    const p: Payload = ev.payload;
    const type: EventType = ev.type;

    switch (type) {
      case "PolicyVersionPublished":
        handlePolicy(state, ev);
        break;

      case "InventoryExpectedSet": {
        const variantId = readString(p, "variantId");
        const units = readNumber(p, "units");
        if (variantId !== null && units !== null) state.expectedByVariant.set(variantId, units);
        break;
      }

      case "InventoryReceived": {
        const lots = readObjectList(p, "lots");
        for (const l of lots) {
          const lotId = readString(l, "lotId");
          const variantId = readString(l, "variantId") ?? "";
          const units = readNumber(l, "units");
          if (lotId === null || units === null) continue;
          const lot = getLot(state, lotId, variantId);
          lot.counts.received += units;
          markCounted(state, lot, ev.seq, observationMs(ev, p, "countedAt"));
        }
        break;
      }

      case "InventoryInspected": {
        for (const move of lotMoves(p)) {
          const lot = getLot(state, move.lotId, move.variantId);
          const take = Math.min(lot.counts.received, move.units);
          lot.counts.received -= take;
          lot.counts.inspected += take;
          markCounted(state, lot, ev.seq, observationMs(ev, p, "countedAt"));
        }
        break;
      }

      case "InventoryReleasedToSaleable": {
        for (const move of lotMoves(p)) {
        const lotId = move.lotId;
        const units = move.units;
        const lot = getLot(state, lotId, move.variantId);
        // Only INSPECTED stock may become saleable. Returned-from-withdrawn
        // stock therefore has to be re-inspected first, by construction.
        const take = Math.min(lot.counts.inspected, units);
        if (take < units) {
          note(
            state,
            ev.seq,
            "release_exceeds_inspected",
            lotId + ": asked " + String(units) + ", inspected " + String(lot.counts.inspected),
          );
        }
        lot.counts.inspected -= take;
        lot.counts.saleable += take;
        markCounted(state, lot, ev.seq, observationMs(ev, p, "countedAt"));
        }
        break;
      }

      case "InventoryWithdrawn": {
        const lotId = readString(p, "lotId");
        const units = readNumber(p, "units");
        if (lotId === null || units === null) break;
        const lot = getLot(state, lotId, readString(p, "variantId") ?? "");
        const result = applyWithdrawal(lot, units);
        if (result.shortfall > 0) {
          note(
            state,
            ev.seq,
            "withdrawal_exceeded_physical_stock",
            lotId +
              ": withdrawal declared " +
              String(units) +
              " unit(s) but only " +
              String(units - result.shortfall) +
              " were held; " +
              String(result.shortfall) +
              " unit(s) unaccounted for and the lot is flagged as a physical discrepancy",
          );
        }
        if (result.fromReserved > 0) {
          note(
            state,
            ev.seq,
            "withdrawal_reached_reserved_stock",
            lotId + ": " + String(result.fromReserved) + " reserved unit(s) withdrawn",
          );
        }
        markCounted(state, lot, ev.seq, observationMs(ev, p, "countedAt"));
        break;
      }

      case "InventoryReturnedToInspection": {
        const lotId = readString(p, "lotId");
        const units = readNumber(p, "units");
        if (lotId === null || units === null) break;
        const lot = getLot(state, lotId, readString(p, "variantId") ?? "");
        // Never reverse or delete the withdrawal: units move forward into
        // `inspected` and must be released again before they back anything.
        const take = Math.min(lot.counts.withdrawn, units);
        lot.counts.withdrawn -= take;
        lot.counts.inspected += take;
        markCounted(state, lot, ev.seq, observationMs(ev, p, "countedAt"));
        break;
      }

      case "InventoryUncertaintyRaised": {
        const reason = readString(p, "reason") ?? "unspecified";
        if (state.openUncertainty.indexOf(reason) < 0) state.openUncertainty.push(reason);
        const deviceId = readString(p, "deviceId");
        if (deviceId !== null) state.offlineOutboxOpen.add(deviceId);
        const lotId = readString(p, "lotId");
        if (lotId !== null) {
          const lot = getLot(state, lotId, "");
          if (reason.indexOf("conflict") >= 0) lot.conflictingDeviceTransitions = true;
          else lot.physicalDiscrepancy = true;
        }
        break;
      }

      case "InventoryUncertaintyCleared": {
        const reason = readString(p, "reason");
        if (reason !== null) {
          const idx = state.openUncertainty.indexOf(reason);
          if (idx >= 0) state.openUncertainty.splice(idx, 1);
        } else {
          state.openUncertainty = [];
        }
        const deviceId = readString(p, "deviceId");
        if (deviceId !== null) state.offlineOutboxOpen.delete(deviceId);
        const lotId = readString(p, "lotId");
        if (lotId !== null) {
          const lot = state.lots.get(lotId);
          if (lot) {
            lot.conflictingDeviceTransitions = false;
            lot.physicalDiscrepancy = false;
          }
        }
        break;
      }

      case "CredentialIssued":
        handleCredentialIssued(state, ev);
        break;

      case "CredentialStateChanged":
        handleCredentialStateChanged(state, ev);
        break;

      case "PartySplit":
        handlePartySplit(state, ev);
        break;

      case "PartyUnlocated": {
        const code = readString(p, "credentialCode");
        if (code === null) break;
        const entry = state.entriesByCode.get(code);
        if (!entry) break;
        // Unlocated is an ACTIVE state. Staff cannot find them; that is not a
        // statement that they left, and it releases nothing.
        entry.state = "unlocated";
        entry.unlocatedSeq = ev.seq;
        entry.unlocatedAtMs = parseIso(ev.recordedAt);
        entry.lastSeq = ev.seq;
        break;
      }

      case "PartyDepartureConfirmed": {
        const code = readString(p, "credentialCode");
        if (code === null) break;
        const entry = state.entriesByCode.get(code);
        if (!entry) break;
        entry.state = "confirmed_left";
        entry.lastSeq = ev.seq;
        for (const promise of livePromisesFor(state, entry.entryId)) {
          promise.status = "expired";
          releaseReservation(state, promise);
        }
        break;
      }

      case "PromiseIssued":
        handlePromiseIssued(state, ev);
        break;

      case "PromiseBackingImpaired": {
        const reason = readString(p, "reason") ?? "impaired";
        for (const promise of resolvePromises(state, p)) {
          promise.explicitlyImpaired = true;
          if (promise.impairments.indexOf(reason) < 0) promise.impairments.push(reason);
        }
        break;
      }

      case "PromiseBackingRestored": {
        for (const promise of resolvePromises(state, p)) {
          promise.explicitlyImpaired = false;
          promise.impairments = [];
        }
        break;
      }

      /**
       * A promise expires only AFTER the grace period published in the
       * governing policy has actually elapsed.
       *
       * Recording that the rule was broken and then breaking it anyway is
       * worse than not having the rule: a guest whom staff momentarily could
       * not find loses a reservation the launch told them they had, and the
       * ledger has the evidence that it should not have. Inside the grace
       * period the event is refused: the promise, its reservation and the
       * queue entry are all left exactly as they were, and the attempt is kept
       * as an anomaly so the premature call is still visible.
       */
      case "PromiseExpired": {
        const grace = state.policy ? state.policy.promiseGracePeriodMin : 0;
        const nowMs = parseIso(ev.recordedAt);
        for (const promise of resolvePromises(state, p)) {
          const entry = state.entriesById.get(promise.entryId);
          const graceEndsMs =
            entry !== undefined && entry.unlocatedAtMs !== null
              ? entry.unlocatedAtMs + grace * 60000
              : null;
          if (graceEndsMs !== null && nowMs !== null && nowMs < graceEndsMs) {
            note(
              state,
              ev.seq,
              "expiry_inside_grace_period",
              promise.credentialCode +
                " was called expired before the published " +
                String(grace) +
                " minute grace period elapsed; the promise and its reservation are retained",
            );
            continue;
          }
          promise.status = "expired";
          releaseReservation(state, promise);
          if (entry) entry.state = "expired";
        }
        break;
      }

      case "CutoffApproved": {
        const through = readString(p, "throughCredentialCode");
        if (through === null) break;
        const cutoff: CutoffState = {
          throughCredentialCode: through,
          approvedBy: ev.approvedBy ?? null,
          authority: ev.authority ?? null,
          reason: ev.reason ?? readString(p, "reason") ?? "",
          seq: ev.seq,
        };
        state.cutoff = cutoff;
        break;
      }

      case "StaffOverrideRecorded":
        handleOverride(state, ev);
        break;

      case "CounterRecorded":
        handleCounter(state, ev);
        break;

      case "CounterCorrected":
        handleCounterCorrection(state, ev);
        break;

      default:
        // Every other event type is somebody else's projection. The ledger must
        // be indifferent to operational noise flowing past it.
        break;
    }
  }

  // Expected units are variant-level, declared, and never promisable.
  for (const [variantId, units] of state.expectedByVariant) {
    if (units < 0) note(state, 0, "negative_expected", variantId);
  }

  state.entries.sort(compareEntries);
  return state;
}

/** Step 1: the active queue, in deterministic order. */
export function activeQueue(state: LedgerState): QueueEntry[] {
  return state.entries.filter((e) => isActiveQueueState(e.state));
}

export function anomaliesOf(state: LedgerState): readonly Anomaly[] {
  return state.anomalies;
}
