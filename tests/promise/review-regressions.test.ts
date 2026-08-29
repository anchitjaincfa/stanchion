/**
 * Regressions for the defects an adversarial review found in the ledger.
 *
 * Every one of these is a way the ledger could tell somebody something untrue
 * while looking internally consistent, so each test asserts the WRONG answer is
 * not produced as well as the right one.
 */
import { describe, expect, it } from "vitest";
import { inspectLedger, planAllocations } from "../../src/features/promise/index";
import type { LedgerInput } from "../../src/features/promise/index";
import { allocatableFreeUnits } from "../../src/features/promise/inventory";
import { foldEvents, unitsInState } from "../../src/server/projector-core";
import type { OperationalEvent } from "../../src/contracts/events";
import { LOT_A, LOT_Q, MINI_CLOSE, MINI_NOW, MiniStream, VARIANT_ID, code, miniBase } from "./fixture";

function input(events: OperationalEvent[], nowIso = MINI_NOW): LedgerInput {
  return { events, nowIso, closeTimeIso: MINI_CLOSE, closeCushionMin: 15 };
}

function credentials(s: MiniStream, from: number, to: number, partySize = 1): MiniStream {
  return s.add("CredentialIssued", {
    blockId: "CR",
    blockPrefix: "CR",
    blockOrder: 1,
    counterFrom: from,
    counterTo: to,
    partySize,
  });
}

// ---------------------------------------------------------------------------
// 1. An approved override never extends the contiguous firm frontier.
// ---------------------------------------------------------------------------

describe("an override adjacent to the frontier is an exception, not an extension", () => {
  const s = credentials(miniBase(10), 1, 10);
  for (const counter of [1, 2, 3]) {
    s.add("PromiseIssued", {
      promiseId: "pr_" + code(counter),
      credentialCode: code(counter),
      lotId: LOT_A,
      variantId: VARIANT_ID,
      units: 1,
    });
  }
  // CR-0004 sits IMMEDIATELY behind the last ordinarily firm party. This is the
  // case the old frontier walk got wrong: testing only `firm`, it stepped
  // straight over the override and then suppressed it from firm_exceptions,
  // because that list only carried parties beyond the frontier.
  s.add(
    "PromiseIssued",
    {
      promiseId: "pr_override_4",
      credentialCode: code(4),
      lotId: LOT_A,
      variantId: VARIANT_ID,
      units: 1,
      override: true,
    },
    { actorRole: "supervisor", approvedBy: "usr_supervisor", authority: "CUTOFF_APPROVER", reason: "accessibility accommodation" },
  );
  const computed = inspectLedger(input(s.events));

  it("stops the frontier at the last party promised without an override", () => {
    expect(computed.projection.contiguousFirmThrough).toBe("CR-0003");
    expect(computed.projection.contiguousFirmThrough).not.toBe("CR-0004");
  });

  it("still lists the adjacent override as an exception", () => {
    expect(computed.projection.firmExceptions).toEqual(["CR-0004"]);
  });

  it("lists an override that sits well beyond the frontier in the same place", () => {
    const far = credentials(miniBase(10), 1, 10);
    for (const counter of [1, 2]) {
      far.add("PromiseIssued", {
        promiseId: "pr_" + code(counter),
        credentialCode: code(counter),
        lotId: LOT_A,
        variantId: VARIANT_ID,
        units: 1,
      });
    }
    far.add(
      "PromiseIssued",
      { promiseId: "pr_override_8", credentialCode: code(8), lotId: LOT_A, variantId: VARIANT_ID, units: 1, override: true },
      { actorRole: "supervisor", approvedBy: "usr_supervisor", authority: "CUTOFF_APPROVER" },
    );
    const c = inspectLedger(input(far.events));
    expect(c.projection.contiguousFirmThrough).toBe("CR-0002");
    expect(c.projection.firmExceptions).toEqual(["CR-0008"]);
  });
});

// ---------------------------------------------------------------------------
// 2. Count age is per lot. One fresh count never speaks for another lot.
// ---------------------------------------------------------------------------

/** Two lots, two variants, counted at instants the caller chooses. */
function twoLots(oldReleasedAt: string, freshReleasedAt: string): MiniStream {
  const at = "2026-08-29T13:00:00.000Z";
  return new MiniStream()
    .add("LaunchBriefPublished", { throughput: { stations: [{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }] } }, {}, at)
    .add("PolicyVersionPublished", { version: 1, perPersonLimit: 1, promiseGracePeriodMin: 20 }, { actorRole: "supervisor", approvedBy: "usr_supervisor", authority: "POLICY_PUBLISHER" }, at)
    .add("InventoryExpectedSet", { variantId: "v_old", units: 10 }, {}, at)
    .add("InventoryExpectedSet", { variantId: "v_new", units: 10 }, {}, at)
    .add("InventoryReceived", { lots: [{ lotId: "lot_old", variantId: "v_old", units: 10 }, { lotId: "lot_new", variantId: "v_new", units: 10 }] }, {}, at)
    .add("InventoryInspected", { lotId: "lot_old", units: 10 }, {}, at)
    .add("InventoryInspected", { lotId: "lot_new", units: 10 }, {}, at)
    .add("InventoryReleasedToSaleable", { lotId: "lot_old", units: 10 }, {}, oldReleasedAt)
    .add("InventoryReleasedToSaleable", { lotId: "lot_new", units: 10 }, {}, freshReleasedAt)
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:45:00.000Z" }, {}, at)
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:50:00.000Z" }, {}, at)
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:55:00.000Z" }, {}, at);
}

describe("a fresh count on one lot does not make another lot fresh", () => {
  // lot_old last counted 13:30, lot_new at 14:58, evaluated at 15:00.
  const s = credentials(twoLots("2026-08-29T13:30:00.000Z", "2026-08-29T14:58:00.000Z"), 1, 4);
  const computed = inspectLedger(input(s.events));
  const inventory = computed.diagnostics.inventory;
  const oldLot = inventory.lots.find((l) => l.lotId === "lot_old");
  const newLot = inventory.lots.find((l) => l.lotId === "lot_new");

  it("ages each lot against its own count", () => {
    expect(oldLot ? oldLot.countAgeSec : null).toBe(5400);
    expect(newLot ? newLot.countAgeSec : null).toBe(120);
    expect(inventory.oldestCountAgeSec).toBe(5400);
    // The newest count anywhere is still reported, but as evidence only.
    expect(inventory.countAgeSec).toBe(120);
  });

  it("keeps the 90-minute-old lot frozen while the fresh one is fresh", () => {
    expect(oldLot ? oldLot.bufferTier : "").toBe("frozen");
    expect(oldLot ? oldLot.frozen : false).toBe(true);
    expect(newLot ? newLot.bufferTier : "").toBe("fresh");
    expect(newLot ? newLot.frozen : true).toBe(false);
    expect(inventory.uncertaintyReasons).toContain("physical_count_older_than_60_min:lot_old");
  });

  it("offers none of the stale lot's stock to a new promise", () => {
    expect(allocatableFreeUnits(inventory, "v_old")).toBe(0);
    // Ten physical units sit there. They are not promisable, which is the point.
    const variant = inventory.variants.find((v) => v.variantId === "v_old");
    expect(variant ? variant.saleable : 0).toBe(10);
    expect(variant ? variant.allocatableSaleable : -1).toBe(0);
  });

  it("freezes new promises rather than issuing them against unlooked-at stock", () => {
    expect(computed.projection.inventoryUncertain).toBe(true);
    const plan = planAllocations(input(s.events));
    expect(plan.intents).toHaveLength(0);
    expect(plan.withheld.every((w) => w.reason === "inventory_uncertain")).toBe(true);
  });
});

describe("a variant is buffered at the tier of its OLDEST lot", () => {
  // Both lots are the same variant here: one counted 40 minutes ago (the
  // 15-60 minute band), one two minutes ago. Under the old global rule the
  // fresh count set the tier for both and the buffer shrank to the 3% band.
  const s = credentials(
    new MiniStream()
      .add("LaunchBriefPublished", { throughput: { stations: [{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }] } }, {}, "2026-08-29T13:00:00.000Z")
      .add("PolicyVersionPublished", { version: 1, perPersonLimit: 1, promiseGracePeriodMin: 20 }, { actorRole: "supervisor", approvedBy: "usr_supervisor", authority: "POLICY_PUBLISHER" }, "2026-08-29T13:00:00.000Z")
      .add("InventoryExpectedSet", { variantId: VARIANT_ID, units: 20 }, {}, "2026-08-29T13:00:00.000Z")
      .add("InventoryReceived", { lots: [{ lotId: LOT_A, variantId: VARIANT_ID, units: 10 }, { lotId: LOT_Q, variantId: VARIANT_ID, units: 10 }] }, {}, "2026-08-29T13:00:00.000Z")
      .add("InventoryInspected", { lotId: LOT_A, units: 10 }, {}, "2026-08-29T13:00:00.000Z")
      .add("InventoryInspected", { lotId: LOT_Q, units: 10 }, {}, "2026-08-29T13:00:00.000Z")
      .add("InventoryReleasedToSaleable", { lotId: LOT_A, units: 10 }, {}, "2026-08-29T14:20:00.000Z")
      .add("InventoryReleasedToSaleable", { lotId: LOT_Q, units: 10 }, {}, "2026-08-29T14:58:00.000Z")
      .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:45:00.000Z" }, {}, "2026-08-29T13:00:00.000Z")
      .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:50:00.000Z" }, {}, "2026-08-29T13:00:00.000Z")
      .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:55:00.000Z" }, {}, "2026-08-29T13:00:00.000Z"),
    1,
    4,
  );
  const computed = inspectLedger(input(s.events));
  const inventory = computed.diagnostics.inventory;
  const variant = inventory.variants.find((v) => v.variantId === VARIANT_ID);

  it("uses the wider 15-60 minute band, not the fresh one", () => {
    expect(variant ? variant.bufferTier : "").toBe("stale");
    expect(variant ? variant.oldestCountAgeSec : null).toBe(2400);
    // max(5, ceil(0.07 * 20) = 2, 0) = 5. The fresh tier would have given 2.
    expect(inventory.safetyBufferTotal).toBe(5);
    expect(inventory.safetyBufferTotal).not.toBe(2);
  });

  it("still allocates: 15-60 minutes is a wider buffer, not a freeze", () => {
    expect(computed.projection.inventoryUncertain).toBe(false);
    expect(allocatableFreeUnits(inventory, VARIANT_ID)).toBe(15);
    expect(planAllocations(input(s.events)).intents.length).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// 3. The published grace period is honoured, not merely recorded.
// ---------------------------------------------------------------------------

describe("PromiseExpired inside the published grace period changes nothing", () => {
  const s = credentials(miniBase(10), 1, 2);
  for (const counter of [1, 2]) {
    s.add("PromiseIssued", {
      promiseId: "pr_" + code(counter),
      credentialCode: code(counter),
      lotId: LOT_A,
      variantId: VARIANT_ID,
      units: 1,
    });
  }
  s.add("PartyUnlocated", { credentialCode: "CR-0001" }, {}, "2026-08-29T15:00:00.000Z");
  s.add("PromiseExpired", { credentialCode: "CR-0001", reason: "not found at call" }, {}, "2026-08-29T15:05:00.000Z");
  const computed = inspectLedger(input(s.events, "2026-08-29T15:06:00.000Z"));

  it("leaves the promise, the reservation and the queue entry untouched", () => {
    const promise = computed.state.promises.find((x) => x.credentialCode === "CR-0001");
    expect(promise ? promise.status : "").toBe("firm");
    expect(computed.diagnostics.inventory.byState.reserved).toBe(2);
    const entry = computed.state.entriesByCode.get("CR-0001");
    expect(entry ? entry.state : "").toBe("unlocated");
  });

  it("keeps the premature call visible as an anomaly", () => {
    const anomaly = computed.state.anomalies.find((a) => a.kind === "expiry_inside_grace_period");
    expect(anomaly).toBeDefined();
    expect(anomaly ? anomaly.detail.indexOf("retained") : -1).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// 4. Throughput buckets are selected by recorded seq, never by device time.
// ---------------------------------------------------------------------------

describe("the governing throughput buckets are the last six RECORDED", () => {
  function bucket(s: MiniStream, count: number, endAt: string): MiniStream {
    return s.add("CounterRecorded", { stationId: "entry", direction: "in", count, windowMin: 5, bucketEndAt: endAt });
  }

  let s = new MiniStream().add(
    "LaunchBriefPublished",
    { throughput: { stations: [{ id: "entry", mandatory: true, lowerBoundPerMin: 20 }] } },
    {},
    "2026-08-29T14:00:00.000Z",
  );
  const ends = ["14:30", "14:35", "14:40", "14:45", "14:50", "14:55"];
  for (const end of ends) s = bucket(s, 50, "2026-08-29T" + end + ":00.000Z"); // 10/min
  // Two buckets from a device that was offline. They are the two most recently
  // RECORDED observations, and their device clocks read EARLIER than every
  // bucket already in the stream. Ordering the window on `bucketEndAt` pushed
  // them to the front and then sliced them off, so a collapse in throughput
  // that the launch actually recorded never reached the frontier.
  s = bucket(s, 5, "2026-08-29T14:20:00.000Z"); // 1/min
  s = bucket(s, 5, "2026-08-29T14:25:00.000Z"); // 1/min
  const t = inspectLedger(input(s.events)).throughput;

  it("includes late offline submissions instead of dropping them", () => {
    expect(t.stations[0].bucketsUsed).toBe(6);
    const seqs = t.inputSeqs.slice().sort((a, b) => a - b);
    expect(seqs).toEqual([4, 5, 6, 7, 8, 9]);
    expect(seqs.indexOf(1)).toBe(-1); // the oldest recorded bucket has dropped out
  });

  it("computes p20 over the recorded window, not the device-time window", () => {
    // Recorded window rates: [10, 10, 10, 10, 1, 1] -> p20 = 1.
    // Device-time window would have been six 10s -> p20 = 10.
    expect(t.committedRatePerMin).toBe(1);
    expect(t.committedRatePerMin).not.toBe(10);
    expect(t.remainingPeopleCapacity).toBe(105); // floor(1 * 105)
  });

  it("still uses observation time for the age of the evidence", () => {
    // 14:55 is the most recent observation in the window, at 15:00.
    expect(t.observationAgeSec).toBe(300);
  });
});

// ---------------------------------------------------------------------------
// 5. A split keeps each promise on its own lot.
// ---------------------------------------------------------------------------

describe("splitting a party holding promises on two lots", () => {
  const s = new MiniStream()
    .add("LaunchBriefPublished", { throughput: { stations: [{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }] } }, {}, "2026-08-29T14:55:00.000Z")
    .add("PolicyVersionPublished", { version: 1, perPersonLimit: 1, promiseGracePeriodMin: 20 }, { actorRole: "supervisor", approvedBy: "usr_supervisor", authority: "POLICY_PUBLISHER" }, "2026-08-29T14:55:00.000Z")
    .add("InventoryExpectedSet", { variantId: VARIANT_ID, units: 20 }, {}, "2026-08-29T14:55:00.000Z")
    .add("InventoryReceived", { lots: [{ lotId: LOT_A, variantId: VARIANT_ID, units: 10 }, { lotId: LOT_Q, variantId: VARIANT_ID, units: 10 }] }, {}, "2026-08-29T14:55:00.000Z")
    .add("InventoryInspected", { lotId: LOT_A, units: 10 }, {}, "2026-08-29T14:56:00.000Z")
    .add("InventoryInspected", { lotId: LOT_Q, units: 10 }, {}, "2026-08-29T14:56:00.000Z")
    .add("InventoryReleasedToSaleable", { lotId: LOT_A, units: 10 }, {}, "2026-08-29T14:58:00.000Z")
    .add("InventoryReleasedToSaleable", { lotId: LOT_Q, units: 10 }, {}, "2026-08-29T14:58:00.000Z")
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:45:00.000Z" })
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:50:00.000Z" })
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:55:00.000Z" })
    .add("CredentialIssued", { blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 4 })
    // Four units for one party of four, drawn from two different lots.
    .add("PromiseIssued", { promiseId: "pr_a", credentialCode: "CR-0001", lotId: LOT_A, variantId: VARIANT_ID, units: 2 })
    .add("PromiseIssued", { promiseId: "pr_q", credentialCode: "CR-0001", lotId: LOT_Q, variantId: VARIANT_ID, units: 2 })
    .add("PartySplit", { credentialCode: "CR-0001", childSizes: [2, 2] });
  const computed = inspectLedger(input(s.events));
  const live = computed.state.promises.filter((x) => x.status === "firm" || x.status === "at_risk");

  it("keeps every child promise pointing at the lot that actually backs it", () => {
    const byLot = new Map<string, number>();
    for (const promise of live) byLot.set(promise.lotId, (byLot.get(promise.lotId) ?? 0) + promise.units);
    expect(byLot.get(LOT_A)).toBe(2);
    expect(byLot.get(LOT_Q)).toBe(2);
    for (const lot of computed.diagnostics.inventory.lots) {
      expect(lot.promisedUnits).toBe(lot.counts.reserved);
      expect(lot.unmatchedPromisedUnits).toBe(0);
      expect(lot.impaired).toBe(false);
    }
  });

  it("does not manufacture a reserved-stock mismatch out of the split itself", () => {
    expect(computed.projection.inventoryUncertain).toBe(false);
    expect(computed.projection.atRiskCount).toBe(0);
    expect(computed.diagnostics.inventory.uncertaintyReasons).toEqual([]);
  });

  it("still cannot create entitlement or improve priority", () => {
    const children = computed.state.entries.filter((e) => e.parentEntryId !== null);
    expect(children).toHaveLength(2);
    expect(live.reduce((a, b) => a + b.units, 0)).toBe(4);
    const pool = computed.state.pools.get(children[0].entitlementPoolId);
    expect(pool ? pool.maxUnits : 0).toBe(4);
    expect(children[0].counter).toBe(1);
    expect(children[1].counter).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 6. Over-withdrawal is clamped, and the two projectors agree.
// ---------------------------------------------------------------------------

describe("a withdrawal declared for more units than the lot holds", () => {
  const s = miniBase(10).add(
    "InventoryWithdrawn",
    { lotId: LOT_A, units: 25, reason: "brand quality hold" },
    { actorRole: "supervisor", approvedBy: "usr_client_lead", authority: "INVENTORY_CONTROLLER" },
  );
  const computed = inspectLedger(input(s.events));
  const inventory = computed.diagnostics.inventory;

  it("moves only what is physically there, inventing nothing", () => {
    expect(inventory.byState.withdrawn).toBe(10);
    expect(inventory.byState.withdrawn).not.toBe(25);
    expect(inventory.byState.saleable).toBe(0);
    expect(inventory.receivedTotal).toBe(10);
  });

  it("records the shortfall as an observed discrepancy", () => {
    const anomaly = computed.state.anomalies.find((a) => a.kind === "withdrawal_exceeded_physical_stock");
    expect(anomaly).toBeDefined();
    expect(anomaly ? anomaly.detail.indexOf("15 unit(s) unaccounted for") : -1).toBeGreaterThan(0);
    expect(inventory.uncertaintyReasons).toContain("unresolved_physical_discrepancy:" + LOT_A);
    expect(computed.projection.inventoryUncertain).toBe(true);
  });

  it("agrees with the console projector about how much stock exists", () => {
    // The console clamps the movement; the ledger now clamps it identically.
    // Two projectors reporting different physical truths for one recorded event
    // is how a report and a live console end up contradicting each other.
    const console = foldEvents(s.events);
    expect(unitsInState(console.lots, "withdrawn")).toBe(inventory.byState.withdrawn);
    expect(unitsInState(console.lots, "saleable")).toBe(inventory.byState.saleable);
  });
});
