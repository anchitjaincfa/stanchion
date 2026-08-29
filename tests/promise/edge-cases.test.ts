/**
 * The edge cases from `docs/PROMISE-LEDGER.md`. Each one is a way the ledger
 * could quietly tell somebody something untrue.
 */
import { describe, expect, it } from "vitest";
import { inspectLedger, planAllocations } from "../../src/features/promise/index";
import type { LedgerInput } from "../../src/features/promise/index";
import type { OperationalEvent } from "../../src/contracts/events";
import type { Metric } from "../../src/kernel/ports/provenance";
import {
  LOT_A,
  LOT_Q,
  MINI_CLOSE,
  MINI_NOW,
  MiniStream,
  VARIANT_ID,
  appendEvent,
  code,
  crisisEvents,
  miniBase,
  CRISIS_NOW_ISO,
  CLOSE_TIME_ISO,
} from "./fixture";

function input(events: OperationalEvent[], nowIso = MINI_NOW): LedgerInput {
  return { events, nowIso, closeTimeIso: MINI_CLOSE, closeCushionMin: 15 };
}

function crisisInputFrom(events: OperationalEvent[]): LedgerInput {
  return { events, nowIso: CRISIS_NOW_ISO, closeTimeIso: CLOSE_TIME_ISO, closeCushionMin: 15 };
}

function bufferValue(m: Metric<number>): number {
  if (m.kind !== "measured") throw new Error("expected a measured buffer");
  return m.value;
}

function withCredentials(units: number, from: number, to: number): MiniStream {
  return miniBase(units).add("CredentialIssued", {
    blockId: "CR",
    blockPrefix: "CR",
    blockOrder: 1,
    counterFrom: from,
    counterTo: to,
    partySize: 1,
  });
}

function promise(s: MiniStream, counter: number, lotId = LOT_A, extra: Record<string, unknown> = {}): MiniStream {
  return s.add("PromiseIssued", {
    promiseId: "pr_" + code(counter),
    credentialCode: code(counter),
    lotId,
    variantId: VARIANT_ID,
    units: 1,
    ...extra,
  });
}

describe("the safety buffer never revokes a promise that already exists", () => {
  const s = withCredentials(10, 1, 10);
  for (let c = 1; c <= 9; c += 1) promise(s, c);
  const plan = planAllocations(input(s.events));

  it("keeps all nine existing commitments firm", () => {
    expect(plan.projection.atRiskCount).toBe(0);
    expect(plan.projection.contiguousFirmThrough).toBe("CR-0009");
  });

  it("applies the buffer only to the free stock behind them", () => {
    // one free unit left; buffer floor is 2, which exceeds it
    expect(bufferValue(plan.projection.safetyBuffer)).toBe(2);
    expect(plan.intents).toHaveLength(0);
    const withheld = plan.withheld.find((w) => w.credentialCode === "CR-0010");
    expect(withheld).toBeDefined();
    expect(withheld ? withheld.reason : "").toBe("no_reservable_sku_after_buffer");
  });
});

describe("an approved override is an exception, never an advance", () => {
  const s = withCredentials(10, 1, 10);
  promise(s, 1);
  promise(s, 2);
  promise(s, 3);
  s.add(
    "PromiseIssued",
    {
      promiseId: "pr_override_7",
      credentialCode: code(7),
      lotId: LOT_A,
      variantId: VARIANT_ID,
      units: 1,
      override: true,
    },
    { actorRole: "supervisor", approvedBy: "usr_supervisor", authority: "CUTOFF_APPROVER", reason: "accessibility accommodation" },
  );
  const computed = inspectLedger(input(s.events));

  it("stops the contiguous frontier where the unbroken run of firm parties stops", () => {
    expect(computed.projection.contiguousFirmThrough).toBe("CR-0003");
  });

  it("lists the overridden party separately", () => {
    expect(computed.projection.firmExceptions).toEqual(["CR-0007"]);
  });

  it("does not promote the parties it skipped", () => {
    const firm = computed.evaluation.parties.filter((p) => p.firm).map((p) => p.entry.credentialCode);
    expect(firm.indexOf("CR-0004")).toBe(-1);
    expect(firm.indexOf("CR-0005")).toBe(-1);
    expect(firm.indexOf("CR-0006")).toBe(-1);
  });
});

describe("a staff override is only honoured when the approvals it needs exist", () => {
  const s = withCredentials(10, 1, 10)
    .add("StaffOverrideRecorded", {
      subject: code(9),
      priorState: "waiting_no_promise",
      newState: "firm_promise",
      reason: "client request",
      expectedEffect: "one additional promise",
    })
    .add(
      "StaffOverrideRecorded",
      {
        subject: code(8),
        priorState: "waiting_no_promise",
        newState: "firm_promise",
        reason: "client request",
        expectedEffect: "one additional promise",
        highImpact: true,
      },
      { actorRole: "supervisor", approvedBy: "usr_supervisor" },
    );
  const computed = inspectLedger(input(s.events));

  it("rejects an unapproved override but keeps it in the record", () => {
    expect(computed.state.overrides).toHaveLength(2);
    expect(computed.state.overrides[0].honoured).toBe(false);
    expect(computed.state.overrides[0].rejectionReason).toBe("no_approval_recorded");
  });

  it("requires a second approval for a high-impact override", () => {
    expect(computed.state.overrides[1].honoured).toBe(false);
    expect(computed.state.overrides[1].rejectionReason).toBe("high_impact_override_needs_second_approval");
  });
});

describe("a party split shares its parent's entitlement and its parent's position", () => {
  const s = miniBase(10)
    .add("CredentialIssued", { blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 4 })
    .add("PromiseIssued", {
      promiseId: "pr_CR-0001",
      credentialCode: "CR-0001",
      lotId: LOT_A,
      variantId: VARIANT_ID,
      units: 4,
    })
    .add("PartySplit", { credentialCode: "CR-0001", childSizes: [2, 2] });
  const computed = inspectLedger(input(s.events));
  const children = computed.state.entries.filter((e) => e.parentEntryId !== null);

  it("keeps sum(child sizes) equal to the original size", () => {
    expect(children).toHaveLength(2);
    expect(children[0].partySize + children[1].partySize).toBe(4);
  });

  it("keeps sum(child entitlements) at or below the original", () => {
    const pool = computed.state.pools.get(children[0].entitlementPoolId);
    expect(pool).toBeDefined();
    expect(pool ? pool.maxUnits : 0).toBe(4);
    expect(children[0].entitlementPoolId).toBe(children[1].entitlementPoolId);
    const limit = computed.state.policy ? computed.state.policy.perPersonLimit : 0;
    const claimed = children[0].partySize * limit + children[1].partySize * limit;
    expect(claimed).toBe(4);
  });

  it("keeps sum(child reservations) at or below the original", () => {
    const reserved = computed.state.promises
      .filter((p) => p.status === "firm" || p.status === "at_risk")
      .reduce((a, b) => a + b.units, 0);
    expect(reserved).toBe(4);
    expect(computed.diagnostics.inventory.byState.reserved).toBe(4);
  });

  it("cannot improve priority: children inherit the anchor", () => {
    expect(children[0].counter).toBe(1);
    expect(children[1].counter).toBe(1);
    expect(children[0].siblingPath).toEqual([1]);
    expect(children[1].siblingPath).toEqual([2]);
  });

  it("rejects a split whose children do not sum to the original party", () => {
    const bad = miniBase(10)
      .add("CredentialIssued", { blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 4 })
      .add("PartySplit", { credentialCode: "CR-0001", childSizes: [3, 3] });
    const badComputed = inspectLedger(input(bad.events));
    expect(badComputed.state.entries).toHaveLength(1);
    const anomaly = badComputed.state.anomalies.find((a) => a.kind === "split_size_mismatch");
    expect(anomaly).toBeDefined();
  });
});

describe("two offline devices submitting the same display token", () => {
  const s = miniBase(10)
    .add("CredentialIssued", {
      blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 1,
      deviceId: "dev_a", deviceSequence: 1, offline: true,
    })
    .add("CredentialIssued", {
      blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 1,
      deviceId: "dev_b", deviceSequence: 1, offline: true,
    });
  const computed = inspectLedger(input(s.events));

  it("quarantines both, never the second to arrive", () => {
    expect(computed.state.entries).toHaveLength(2);
    expect(computed.state.entries.every((e) => e.quarantined)).toBe(true);
    const anomaly = computed.state.anomalies.find((a) => a.kind === "duplicate_display_token");
    expect(anomaly).toBeDefined();
  });

  it("refuses to publish a defensible queue frontier", () => {
    expect(computed.projection.unresolvedOrder).toBe(true);
    expect(computed.projection.contiguousFirmThrough).toBeNull();
  });

  it("still treats a genuine resubmission from one device as idempotent", () => {
    const idem = miniBase(10)
      .add("CredentialIssued", {
        blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 1,
        deviceId: "dev_a", deviceSequence: 7, offline: true,
      })
      .add("CredentialIssued", {
        blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 1,
        deviceId: "dev_a", deviceSequence: 7, offline: true,
      });
    const c = inspectLedger(input(idem.events));
    expect(c.state.entries).toHaveLength(1);
    expect(c.state.entries[0].quarantined).toBe(false);
  });
});

describe("an offline-issued position is provisional until it is reconciled", () => {
  const s = miniBase(10).add("CredentialIssued", {
    blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 1,
    deviceId: "dev_a", deviceSequence: 1, offline: true,
  });
  promise(s, 1);
  const computed = inspectLedger(input(s.events));

  it("gets no firm position-based promise", () => {
    expect(computed.projection.contiguousFirmThrough).toBeNull();
    expect(computed.projection.unresolvedOrder).toBe(true);
    expect(computed.diagnostics.atRiskReasons["CR-0001"]).toContain("offline_position_provisional");
  });

  it("becomes firm once the offline block is reconciled", () => {
    const reconciled = s.add("CredentialStateChanged", { credentialCode: "CR-0001", to: "present", reason: "reconciled" });
    const c = inspectLedger(input(reconciled.events));
    expect(c.projection.unresolvedOrder).toBe(false);
    expect(c.projection.contiguousFirmThrough).toBe("CR-0001");
  });
});

describe("unlocated is not departed", () => {
  const base = withCredentials(10, 1, 3);
  promise(base, 1);
  promise(base, 2);
  promise(base, 3);

  it("keeps an unlocated party in the queue with its reservation intact", () => {
    const s = base.add("PartyUnlocated", { credentialCode: "CR-0002" });
    const c = inspectLedger(input(s.events));
    const entry = c.state.entriesByCode.get("CR-0002");
    expect(entry ? entry.state : "").toBe("unlocated");
    expect(c.evaluation.parties).toHaveLength(3);
    expect(c.projection.atRiskCount).toBe(0);
    expect(c.projection.contiguousFirmThrough).toBe("CR-0003");
    expect(c.diagnostics.inventory.byState.reserved).toBe(3);
  });

  it("only releases the unit when departure is actually confirmed", () => {
    const s = base.add("PartyDepartureConfirmed", { credentialCode: "CR-0002", observedBy: "usr_marshal" });
    const c = inspectLedger(input(s.events));
    expect(c.evaluation.parties).toHaveLength(2);
    expect(c.diagnostics.inventory.byState.reserved).toBe(2);
    expect(c.diagnostics.inventory.byState.saleable).toBe(8);
    expect(c.projection.contiguousFirmThrough).toBe("CR-0003");
  });
});

describe("expiry, the published grace period, and a guest who comes back", () => {
  /**
   * The policy publishes a 20-minute grace period. A `PromiseExpired` recorded
   * five minutes after the party was reported unlocated is inside it, and the
   * ledger refuses to act on it: the promise, the reservation and the queue
   * position all stand, and the premature call is kept as evidence.
   */
  const inside = withCredentials(10, 1, 3);
  promise(inside, 1);
  promise(inside, 2);
  promise(inside, 3);
  inside.add("PartyUnlocated", { credentialCode: "CR-0002" }, {}, "2026-08-29T15:00:00.000Z");
  inside.add("PromiseExpired", { credentialCode: "CR-0002", reason: "not found at call" }, {}, "2026-08-29T15:05:00.000Z");
  const insideComputed = inspectLedger(input(inside.events, "2026-08-29T15:12:00.000Z"));

  it("records an expiry that landed inside the published grace period", () => {
    const anomaly = insideComputed.state.anomalies.find((a) => a.kind === "expiry_inside_grace_period");
    expect(anomaly).toBeDefined();
  });

  it("does not expire the promise before the published grace period has elapsed", () => {
    const p2 = insideComputed.state.promises.find((x) => x.credentialCode === "CR-0002");
    expect(p2 ? p2.status : "").toBe("firm");
    const entry = insideComputed.state.entriesByCode.get("CR-0002");
    // Unlocated, which is an ACTIVE state. Not expired, not departed.
    expect(entry ? entry.state : "").toBe("unlocated");
    expect(insideComputed.evaluation.parties.map((x) => x.entry.credentialCode)).toEqual([
      "CR-0001",
      "CR-0002",
      "CR-0003",
    ]);
    expect(insideComputed.projection.contiguousFirmThrough).toBe("CR-0003");
  });

  it("does not release the reservation of a guest still inside their grace period", () => {
    expect(insideComputed.diagnostics.inventory.byState.reserved).toBe(3);
    expect(insideComputed.diagnostics.inventory.byState.saleable).toBe(7);
  });

  it("hands the reservation straight back when the guest reappears in time", () => {
    const back = inside.add(
      "CredentialStateChanged",
      { credentialCode: "CR-0002", to: "present" },
      {},
      "2026-08-29T15:10:00.000Z",
    );
    const c = inspectLedger(input(back.events, "2026-08-29T15:12:00.000Z"));
    const entry = c.state.entriesByCode.get("CR-0002");
    expect(entry ? entry.state : "").toBe("present");
    // Nothing to restore, because nothing was taken away.
    expect(entry ? entry.reentryPending : true).toBe(false);
    expect(c.projection.atRiskCount).toBe(0);
    expect(c.diagnostics.inventory.byState.reserved).toBe(3);
  });

  /** Once the published 20 minutes have actually elapsed, expiry stands. */
  const after = withCredentials(10, 1, 3);
  promise(after, 1);
  promise(after, 2);
  promise(after, 3);
  after.add("PartyUnlocated", { credentialCode: "CR-0002" }, {}, "2026-08-29T15:00:00.000Z");
  after.add("PromiseExpired", { credentialCode: "CR-0002", reason: "not found at call" }, {}, "2026-08-29T15:25:00.000Z");
  after.add("CredentialStateChanged", { credentialCode: "CR-0002", to: "present" }, {}, "2026-08-29T15:30:00.000Z");
  const afterComputed = inspectLedger(input(after.events, "2026-08-29T15:32:00.000Z"));

  it("expires once the published grace period has genuinely elapsed", () => {
    const p2 = afterComputed.state.promises.find((x) => x.credentialCode === "CR-0002");
    expect(p2 ? p2.status : "").toBe("expired");
    const anomaly = afterComputed.state.anomalies.find((a) => a.kind === "expiry_inside_grace_period");
    expect(anomaly).toBeUndefined();
  });

  it("does not silently restore the old position or the old reservation", () => {
    const entry = afterComputed.state.entriesByCode.get("CR-0002");
    expect(entry ? entry.state : "").toBe("expired");
    expect(entry ? entry.reentryPending : false).toBe(true);
    expect(afterComputed.evaluation.parties.map((x) => x.entry.credentialCode)).toEqual(["CR-0001", "CR-0003"]);
    const anomaly = afterComputed.state.anomalies.find((a) => a.kind === "reentry_after_expiry");
    expect(anomaly).toBeDefined();
  });

  it("returns the released unit to free stock", () => {
    expect(afterComputed.diagnostics.inventory.byState.reserved).toBe(2);
    expect(afterComputed.diagnostics.inventory.byState.saleable).toBe(8);
  });
});

describe("withdrawn inventory coming back", () => {
  it("re-backs what it can from stock that is already saleable", () => {
    // Before anything returns, the 30 free units in lot_a are the same variant
    // and can honestly re-back 30 of the 92 impaired promises, in queue order.
    const plan = planAllocations(crisisInputFrom(crisisEvents()));
    expect(plan.restorations.reduce((a, b) => a + b.units, 0)).toBe(30);
    expect(plan.restorations[0].credentialCode).toBe("CR-0249");
    expect(plan.restorations[0].lotId).toBe(LOT_A);
    expect(plan.intents).toHaveLength(0);
  });

  it("cannot back anything extra until returned stock is re-inspected and released", () => {
    const events = crisisEvents();
    appendEvent(events, "InventoryReturnedToInspection", { lotId: LOT_Q, units: 76, reason: "hold lifted" }, "2026-08-29T15:31:00.000Z", {
      authority: "INVENTORY_CONTROLLER",
      approvedBy: "usr_client_lead",
    });
    const c = inspectLedger(crisisInputFrom(events));
    // The withdrawal itself is never reversed; the units move forward into
    // `inspected` and stay unusable until they are released again.
    expect(c.diagnostics.inventory.byState.inspected).toBe(76);
    expect(c.diagnostics.inventory.byState.saleable).toBe(30);
    expect(c.diagnostics.inventory.byState.withdrawn).toBe(0);
    const restored = planAllocations(crisisInputFrom(events)).restorations.reduce((a, b) => a + b.units, 0);
    expect(restored).toBe(30);
  });

  it("restores impaired commitments first, in queue order, before any new allocation", () => {
    const events = crisisEvents();
    appendEvent(events, "InventoryReturnedToInspection", { lotId: LOT_Q, units: 76, reason: "hold lifted" }, "2026-08-29T15:31:00.000Z", {
      authority: "INVENTORY_CONTROLLER",
      approvedBy: "usr_client_lead",
    });
    appendEvent(events, "InventoryReleasedToSaleable", { lotId: LOT_Q, units: 76 }, "2026-08-29T15:31:30.000Z");
    const plan = planAllocations(crisisInputFrom(events));
    const restored = plan.restorations.reduce((a, b) => a + b.units, 0);
    expect(restored).toBe(60);
    expect(plan.restorations[0].credentialCode).toBe("CR-0249");
    expect(plan.restorations[0].lotId).toBe(LOT_Q);
    expect(plan.restorations[59].credentialCode).toBe("CR-0308");
    expect(plan.restorations[0].from).toBe("saleable");
    expect(plan.restorations[0].to).toBe("reserved");
    // Still frozen for NEW promises until the restoration is committed.
    expect(plan.intents).toHaveLength(0);
  });
});

describe("a brand reversing its own decision", () => {
  const events = crisisEvents();
  appendEvent(
    events,
    "PolicyVersionPublished",
    {
      version: 2,
      supersedes: 1,
      perPersonLimit: 1,
      promiseGracePeriodMin: 20,
      reentryPolicy: "Re-register at the tail.",
      allowedVariants: ["og-white"],
    },
    "2026-08-29T15:31:00.000Z",
    { authority: "POLICY_PUBLISHER", approvedBy: "usr_client_lead", reason: "brand reversed the colourway" },
  );
  const computed = inspectLedger(crisisInputFrom(events));

  it("supersedes rather than edits: both versions survive", () => {
    expect(computed.state.policyHistory).toHaveLength(2);
    expect(computed.state.policyHistory[0].version).toBe(1);
    expect(computed.state.policy ? computed.state.policy.version : 0).toBe(2);
    expect(computed.state.policy ? computed.state.policy.supersedes : null).toBe(1);
  });

  it("impairs the promises the new version invalidates without deleting them", () => {
    expect(computed.projection.atRiskCount).toBe(340);
    expect(computed.state.promises).toHaveLength(340);
    expect(computed.diagnostics.atRiskReasons["CR-0001"]).toContain("variant_no_longer_permitted:og-black");
  });
});

describe("free choice among scarce variants", () => {
  const s = new MiniStream()
    .add("LaunchBriefPublished", {
      throughput: { stations: [{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }] },
    }, {}, "2026-08-29T14:55:00.000Z")
    .add("PolicyVersionPublished", {
      version: 1,
      perPersonLimit: 1,
      promiseGracePeriodMin: 20,
      allowedVariants: ["v_a", "v_b"],
    }, { authority: "POLICY_PUBLISHER", approvedBy: "usr_supervisor" }, "2026-08-29T14:55:00.000Z")
    .add("InventoryExpectedSet", { variantId: "v_a", units: 10 }, {}, "2026-08-29T14:55:00.000Z")
    .add("InventoryExpectedSet", { variantId: "v_b", units: 10 }, {}, "2026-08-29T14:55:00.000Z")
    .add("InventoryReceived", {
      lots: [
        { lotId: "lot_x", variantId: "v_a", units: 10 },
        { lotId: "lot_y", variantId: "v_b", units: 10 },
      ],
    }, {}, "2026-08-29T14:55:00.000Z")
    .add("InventoryInspected", { lotId: "lot_x", units: 10 }, {}, "2026-08-29T14:56:00.000Z")
    .add("InventoryInspected", { lotId: "lot_y", units: 10 }, {}, "2026-08-29T14:56:00.000Z")
    .add("InventoryReleasedToSaleable", { lotId: "lot_x", units: 10 }, {}, "2026-08-29T14:57:00.000Z")
    .add("InventoryReleasedToSaleable", { lotId: "lot_y", units: 10 }, {}, "2026-08-29T14:57:00.000Z")
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:45:00.000Z" })
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:50:00.000Z" })
    .add("CounterRecorded", { stationId: "entry", direction: "in", count: 20, windowMin: 5, bucketEndAt: "2026-08-29T14:55:00.000Z" })
    .add("CredentialIssued", { blockId: "CR", blockPrefix: "CR", blockOrder: 1, counter: 1, partySize: 1 });
  const plan = planAllocations(input(s.events));

  it("reserves a real SKU but refuses to guarantee the variant", () => {
    expect(plan.intents).toHaveLength(1);
    expect(plan.intents[0].variantGuaranteed).toBe(false);
    expect(plan.intents[0].units).toBe(1);
    expect(plan.intents[0].lotId.length).toBeGreaterThan(0);
    expect(plan.intents[0].conditions).toContain("eligible_item_variant_not_guaranteed");
    expect(plan.intents[0].guestMessage.indexOf("not guaranteed")).toBeGreaterThan(0);
  });
});

describe("an approved cut-off", () => {
  const s = withCredentials(20, 1, 20);
  promise(s, 1);
  s.add(
    "CutoffApproved",
    { throughCredentialCode: "CR-0005", reason: "units will not reach further" },
    { actorRole: "supervisor", approvedBy: "usr_client_lead", authority: "CUTOFF_APPROVER" },
  );
  const plan = planAllocations(input(s.events));

  it("is carried with the actor and the authority that approved it", () => {
    expect(plan.projection.cutoffThrough).toBe("CR-0005");
    expect(plan.projection.cutoffApprovedBy).toBe("usr_client_lead");
    expect(plan.projection.cutoffAuthority).toBe("CUTOFF_APPROVER");
  });

  it("stops new allocation past the approved position", () => {
    const codes = plan.intents.map((i) => i.credentialCode);
    expect(codes).toEqual(["CR-0002", "CR-0003", "CR-0004", "CR-0005"]);
    const beyond = plan.withheld.find((w) => w.credentialCode === "CR-0006");
    expect(beyond ? beyond.reason : "").toBe("beyond_approved_cutoff");
  });
});
