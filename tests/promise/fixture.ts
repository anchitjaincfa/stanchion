/**
 * The golden fixture: Cinder x Rook, LA flagship drop.
 *
 * Deterministic and resettable. No random data, no wall-clock reads: every
 * instant is a literal, and ordering is by recorded sequence only.
 *
 *   420 units expected, 386 physically received across two lots
 *   lot_a = 278 units, lot_q = 108 units, one variant (og-black)
 *   tokens CR-0001..CR-0340, one person and one unit each
 *   CR-0001..CR-0248 reserve from lot_a, CR-0249..CR-0340 from lot_q
 *
 * Scrubber markers: seq 358 = open baseline, seq 455 = inventory crisis.
 * The stretch between them contains deliberate operational noise the ledger
 * must be completely indifferent to.
 */
import type { EventType, OperationalEvent } from "../../src/contracts/events";

export const TENANT_ID = "tnt_stanchion_demo";
export const LAUNCH_ID = "lch_cinder_rook_la";
export const VARIANT_ID = "og-black";
export const LOT_A = "lot_a";
export const LOT_Q = "lot_q";
export const BLOCK_PREFIX = "CR";

export const BASELINE_SEQ = 358;
export const CRISIS_SEQ = 455;

export const CLOSE_TIME_ISO = "2026-08-29T17:00:00.000Z";
export const BASELINE_NOW_ISO = "2026-08-29T15:00:00.000Z";
export const CRISIS_NOW_ISO = "2026-08-29T15:32:00.000Z";
export const CLOSE_CUSHION_MIN = 15;

/** Two 5-minute observation windows of six buckets each, identical rates. */
export const BUCKET_COUNTS: readonly number[] = [20, 20, 23, 24, 25, 26];

export function code(counter: number): string {
  return BLOCK_PREFIX + "-" + String(counter).padStart(4, "0");
}

function iso(hh: number, mm: number, ss: number): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return "2026-08-29T" + pad(hh) + ":" + pad(mm) + ":" + pad(ss) + ".000Z";
}

interface Builder {
  events: OperationalEvent[];
  seq: number;
}

function push(
  b: Builder,
  type: EventType,
  recordedAt: string,
  payload: Record<string, unknown>,
  extra: Partial<OperationalEvent> = {},
): void {
  b.seq += 1;
  b.events.push({
    seq: b.seq,
    tenantId: TENANT_ID,
    launchId: LAUNCH_ID,
    type,
    schemaVersion: 1,
    // occurredAt is deliberately NOT monotonic with seq in places. It is
    // evidence, never an ordering key.
    occurredAt: extra.occurredAt ?? recordedAt,
    recordedAt,
    actorId: extra.actorId ?? "usr_operator",
    actorRole: extra.actorRole ?? "operator",
    approvedBy: extra.approvedBy,
    authority: extra.authority,
    reason: extra.reason,
    payload,
  });
}

function setup(b: Builder): void {
  push(b, "LaunchCreated", iso(13, 0, 0), {
    name: "Cinder x Rook LA",
    city: "Los Angeles",
    venue: "Flagship, Fairfax",
    opensAt: iso(15, 0, 0),
    closesAt: CLOSE_TIME_ISO,
  });
  push(b, "LaunchBriefPublished", iso(13, 2, 0), {
    brand: "Cinder",
    product: "Rook OG",
    summary: "Single-variant flagship drop.",
    expectedUnits: 420,
    // Throughput configuration travels with the brief. One mandatory station,
    // configured lower bound 5 people/min.
    throughput: {
      stations: [{ id: "entry", label: "Entry scan", mandatory: true, lowerBoundPerMin: 5 }],
    },
  });
  push(b, "ZoneGraphPublished", iso(13, 4, 0), { zones: [] });
  push(b, "PolicyVersionPublished", iso(13, 6, 0), {
    version: 1,
    perPersonLimit: 1,
    idCheckRequired: true,
    wristbandRequired: true,
    minorsPolicy: "Accompanied minors only.",
    reentryPolicy: "A guest who leaves the line must re-register at the tail.",
    resalePolicy: "One pair per person.",
    weatherPolicy: "Line holds under cover.",
    promiseGracePeriodMin: 20,
    publicRules: [],
    signageLines: [],
    staffScript: [],
  }, { actorRole: "supervisor", actorId: "usr_supervisor", approvedBy: "usr_supervisor", authority: "POLICY_PUBLISHER" });
  push(b, "InventoryExpectedSet", iso(13, 8, 0), { variantId: VARIANT_ID, units: 420 });
  push(b, "InventoryReceived", iso(14, 30, 0), {
    lots: [
      { lotId: LOT_A, variantId: VARIANT_ID, units: 278 },
      { lotId: LOT_Q, variantId: VARIANT_ID, units: 108 },
    ],
  });
  push(b, "InventoryInspected", iso(14, 35, 0), { lotId: LOT_A, units: 278 });
  push(b, "InventoryInspected", iso(14, 36, 0), { lotId: LOT_Q, units: 108 });
  push(b, "InventoryReleasedToSaleable", iso(14, 47, 0), { lotId: LOT_A, units: 278 });
  push(b, "InventoryReleasedToSaleable", iso(14, 48, 0), { lotId: LOT_Q, units: 108 });
  push(b, "AnonymousCheckInBatchRecorded", iso(14, 50, 0), { count: 684, zoneId: "queue_main" });
  push(b, "CredentialIssued", iso(14, 52, 0), {
    blockId: BLOCK_PREFIX,
    blockPrefix: BLOCK_PREFIX,
    blockOrder: 1,
    counterFrom: 1,
    counterTo: 340,
    partySize: 1,
  });
}

function promises(b: Builder): void {
  for (let i = 0; i < 340; i += 1) {
    const counter = i + 1;
    const lotId = counter <= 248 ? LOT_A : LOT_Q;
    const at = 14 * 3600 + 54 * 60 + i;
    push(b, "PromiseIssued", iso(Math.floor(at / 3600), Math.floor((at % 3600) / 60), at % 60), {
      promiseId: "pr_" + code(counter),
      credentialCode: code(counter),
      policyVersion: 1,
      lotId,
      variantId: VARIANT_ID,
      units: 1,
      variantGuaranteed: true,
      conditions: ["policy_version:1", "grace_period_min:20"],
      guestMessage: "A pair is reserved for you. Stay in line.",
      staffScript: "Reserved: 1 unit, lot " + lotId + ". Scan before handover.",
    });
  }
}

function buckets(b: Builder, recordBaseSec: number, endBaseMin: number): void {
  for (let k = 0; k < BUCKET_COUNTS.length; k += 1) {
    const rec = recordBaseSec + k;
    const endMin = endBaseMin + k * 5;
    push(
      b,
      "CounterRecorded",
      iso(Math.floor(rec / 3600), Math.floor((rec % 3600) / 60), rec % 60),
      {
        zoneId: "entry",
        stationId: "entry",
        direction: "in",
        count: BUCKET_COUNTS[k],
        windowMin: 5,
        bucketEndAt: iso(Math.floor(endMin / 60), endMin % 60, 0),
      },
    );
  }
}

function noise(b: Builder, count: number, startSec: number, stepSec: number): void {
  for (let i = 0; i < count; i += 1) {
    const at = startSec + i * stepSec;
    push(
      b,
      "GuestPassStateChanged",
      iso(Math.floor(at / 3600), Math.floor((at % 3600) / 60), at % 60),
      { credentialCode: code((i % 340) + 1), to: "waiting_firm_promise" },
    );
  }
}

/** Events up to and including the open-baseline marker, seq 358. */
export function baselineEvents(): OperationalEvent[] {
  const b: Builder = { events: [], seq: 0 };
  setup(b); // seq 1..12
  promises(b); // seq 13..352
  buckets(b, 14 * 3600 + 59 * 60 + 55, 14 * 60 + 35); // seq 353..358
  return b.events;
}

/** Everything through the inventory-crisis marker, seq 455. */
export function crisisEvents(): OperationalEvent[] {
  const b: Builder = { events: [], seq: 0 };
  setup(b);
  promises(b);
  buckets(b, 14 * 3600 + 59 * 60 + 55, 14 * 60 + 35);

  noise(b, 82, 15 * 3600 + 60, 10); // seq 359..440

  // Eight parties staff cannot find. Unlocated is NOT departure: they keep
  // their position and their reservation.
  for (let counter = 301; counter <= 308; counter += 1) {
    const at = 15 * 3600 + 26 * 60 + (counter - 301) * 10;
    push(
      b,
      "PartyUnlocated",
      iso(Math.floor(at / 3600), Math.floor((at % 3600) / 60), at % 60),
      { credentialCode: code(counter) },
    ); // seq 441..448
  }

  buckets(b, 15 * 3600 + 29 * 60 + 55, 15 * 60 + 5); // seq 449..454

  push(
    b,
    "InventoryWithdrawn",
    iso(15, 30, 30),
    { lotId: LOT_Q, units: 76, reason: "brand quality hold" },
    {
      actorId: "usr_supervisor",
      actorRole: "supervisor",
      approvedBy: "usr_client_lead",
      authority: "INVENTORY_CONTROLLER",
      reason: "brand quality hold",
    },
  ); // seq 455

  return b.events;
}

export function baselineInput(): {
  events: OperationalEvent[];
  nowIso: string;
  closeTimeIso: string;
  closeCushionMin: number;
} {
  return {
    events: baselineEvents(),
    nowIso: BASELINE_NOW_ISO,
    closeTimeIso: CLOSE_TIME_ISO,
    closeCushionMin: CLOSE_CUSHION_MIN,
  };
}

export function crisisInput(): {
  events: OperationalEvent[];
  nowIso: string;
  closeTimeIso: string;
  closeCushionMin: number;
} {
  return {
    events: crisisEvents(),
    nowIso: CRISIS_NOW_ISO,
    closeTimeIso: CLOSE_TIME_ISO,
    closeCushionMin: CLOSE_CUSHION_MIN,
  };
}

// ---------------------------------------------------------------------------
// Small hand-built streams for the edge cases.
// ---------------------------------------------------------------------------

export class MiniStream {
  private b: Builder = { events: [], seq: 0 };

  add(
    type: EventType,
    payload: Record<string, unknown>,
    extra: Partial<OperationalEvent> = {},
    recordedAt = "2026-08-29T15:00:00.000Z",
  ): MiniStream {
    push(this.b, type, recordedAt, payload, extra);
    return this;
  }

  get events(): OperationalEvent[] {
    return this.b.events;
  }

  get seq(): number {
    return this.b.seq;
  }
}

/** A minimal launch: policy, one lot of `units`, one station, fresh count. */
export function miniBase(units: number, at = "2026-08-29T14:55:00.000Z"): MiniStream {
  return new MiniStream()
    .add("LaunchBriefPublished", {
      expectedUnits: units,
      throughput: { stations: [{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }] },
    }, {}, at)
    .add("PolicyVersionPublished", {
      version: 1,
      perPersonLimit: 1,
      promiseGracePeriodMin: 20,
      reentryPolicy: "Re-register at the tail.",
    }, { actorRole: "supervisor", approvedBy: "usr_supervisor", authority: "POLICY_PUBLISHER" }, at)
    .add("InventoryExpectedSet", { variantId: VARIANT_ID, units }, {}, at)
    .add("InventoryReceived", { lots: [{ lotId: LOT_A, variantId: VARIANT_ID, units }] }, {}, at)
    .add("InventoryInspected", { lotId: LOT_A, units }, {}, at)
    .add("InventoryReleasedToSaleable", { lotId: LOT_A, units }, {}, at)
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:45:00.000Z" }, {}, at)
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:50:00.000Z" }, {}, at)
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:55:00.000Z" }, {}, at);
}

/** Append one more recorded event to an existing stream, keeping seq monotonic. */
export function appendEvent(
  events: OperationalEvent[],
  type: EventType,
  payload: Record<string, unknown>,
  recordedAt: string,
  extra: Partial<OperationalEvent> = {},
): OperationalEvent[] {
  const seq = events.length === 0 ? 1 : events[events.length - 1].seq + 1;
  events.push({
    seq,
    tenantId: TENANT_ID,
    launchId: LAUNCH_ID,
    type,
    schemaVersion: 1,
    occurredAt: extra.occurredAt ?? recordedAt,
    recordedAt,
    actorId: extra.actorId ?? "usr_supervisor",
    actorRole: extra.actorRole ?? "supervisor",
    approvedBy: extra.approvedBy,
    authority: extra.authority,
    reason: extra.reason,
    payload,
  });
  return events;
}

export const MINI_NOW = "2026-08-29T15:00:00.000Z";
export const MINI_CLOSE = "2026-08-29T17:00:00.000Z";
