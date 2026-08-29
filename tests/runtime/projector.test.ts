/**
 * The reducer, over a synthetic event list.
 *
 * These tests target projector-core, not projector.ts, so they run without the
 * promise workstream: the ledger is an input to the console projection, not a
 * dependency of the reduction.
 */
import { describe, expect, it } from "vitest";
import type { EventType, OperationalEvent } from "../../src/contracts/events";
import type { PromiseLedgerProjection } from "../../src/contracts/projections";
import { measured } from "../../src/kernel/ports/provenance";
import {
  buildStationContext,
  foldEvents,
  initialState,
  reduce,
  toConsole,
} from "../../src/server/projector-core";

let nextSeq = 0;

function ev(
  type: EventType,
  payload: Record<string, unknown> = {},
  overrides: Partial<OperationalEvent> = {},
): OperationalEvent {
  nextSeq += 1;
  return {
    seq: nextSeq,
    tenantId: "demo",
    launchId: "launch-1",
    type,
    schemaVersion: 1,
    occurredAt: "2026-03-14T18:00:00.000Z",
    recordedAt: "2026-03-14T18:00:00.000Z",
    actorId: "op_1",
    actorRole: "operator",
    payload,
    ...overrides,
  };
}

function fresh(): void {
  nextSeq = 0;
}

const LEDGER: PromiseLedgerProjection = {
  forecast: {
    lowThrough: "CR-0300",
    centralThrough: "CR-0320",
    highThrough: "CR-0340",
    basisSeq: 12,
    throughputMethod: "p20 of the last six valid five-minute buckets",
    observationAgeSec: 120,
  },
  contiguousFirmThrough: "CR-0286",
  firmExceptions: ["CR-0402"],
  atRisk: ["CR-0301"],
  atRiskCount: 1,
  inventoryUncertain: false,
  unresolvedOrder: false,
  safetyBuffer: measured(5, "ESTIMATE", { formula: "max(2, ceil(0.03 * saleable))" }),
  cutoffThrough: "CR-0286",
  cutoffApprovedBy: "sup_1",
  cutoffAuthority: "CUTOFF_APPROVER",
};

const CTX = { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 };

describe("reduce", () => {
  it("is pure: the input state is not mutated", () => {
    fresh();
    const before = initialState("demo", "launch-1");
    const after = reduce(before, ev("LaunchCreated", { name: "Cinder x Rook", city: "LA" }));
    expect(before.name).toBe("");
    expect(after.name).toBe("Cinder x Rook");
    expect(after).not.toBe(before);
  });

  it("orders strictly by recorded seq, never by occurredAt", () => {
    fresh();
    // Two zone-state changes recorded in one order but stamped with device
    // clocks in the opposite order. An offline device does exactly this.
    const later = ev(
      "ZoneGraphPublished",
      { zones: [{ id: "entry", label: "Entry", type: "entry", areaSqFt: 1000, capacityMethod: "fruin_sq_ft_per_person", capacityParam: 5, requiresAttendant: true, downstream: [] }] },
      { occurredAt: "2026-03-14T19:00:00.000Z" },
    );
    const holdFirst = ev("ZoneStateChanged", { zoneId: "entry", to: "hold" }, { occurredAt: "2026-03-14T17:00:00.000Z" });
    const openSecond = ev("ZoneStateChanged", { zoneId: "entry", to: "constrained" }, { occurredAt: "2026-03-14T16:00:00.000Z" });

    // Shuffled input; the fold must still apply them in seq order.
    const state = foldEvents([openSecond, later, holdFirst]);
    expect(state.zones[0].state).toBe("constrained");
    expect(state.throughSeq).toBe(3);
  });
});

describe("inventory reduction", () => {
  it("walks a lot through received, inspected, saleable and withdrawn", () => {
    fresh();
    const state = foldEvents([
      ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 386 }] }),
      ev("InventoryInspected", { lotId: "L1", units: 386 }),
      ev("InventoryReleasedToSaleable", { lotId: "L1", units: 386 }),
      ev("InventoryWithdrawn", { lotId: "L1", units: 76, reason: "quality hold" }),
    ]);
    const view = toConsole(state, CTX, LEDGER);
    expect(view.inventory.byState.saleable).toBe(310);
    expect(view.inventory.byState.withdrawn).toBe(76);
    expect(view.inventory.byState.received).toBe(0);
  });

  it("does not reverse a withdrawal on return; it re-inspects", () => {
    fresh();
    const state = foldEvents([
      ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 100 }] }),
      ev("InventoryInspected", { lotId: "L1", units: 100 }),
      ev("InventoryReleasedToSaleable", { lotId: "L1", units: 100 }),
      ev("InventoryWithdrawn", { lotId: "L1", units: 40, reason: "hold" }),
      ev("InventoryReturnedToInspection", { lotId: "L1", units: 40, reason: "released" }),
    ]);
    const view = toConsole(state, CTX, LEDGER);
    // Returned units land in `inspected`, not straight back into `saleable`.
    expect(view.inventory.byState.inspected).toBe(40);
    expect(view.inventory.byState.saleable).toBe(60);
    expect(view.inventory.byState.withdrawn).toBe(0);
  });

  it("moves saleable to reserved when a promise is issued", () => {
    fresh();
    const state = foldEvents([
      ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 10 }] }),
      ev("InventoryInspected", { lotId: "L1", units: 10 }),
      ev("InventoryReleasedToSaleable", { lotId: "L1", units: 10 }),
      ev("PromiseIssued", { credentialCode: "CR-0001", lotId: "L1", units: 2, variantId: "V1", partySize: 2 }),
    ]);
    const view = toConsole(state, CTX, LEDGER);
    expect(view.inventory.byState.reserved).toBe(2);
    expect(view.inventory.byState.saleable).toBe(8);
  });
});

describe("figures that are absent", () => {
  it("reports an unmeasured wait as unavailable, never as zero", () => {
    fresh();
    const view = toConsole(foldEvents([ev("LaunchCreated", { name: "x" })]), CTX, LEDGER);
    expect(view.waitMinutes.kind).toBe("unavailable");
    if (view.waitMinutes.kind === "unavailable") {
      expect(view.waitMinutes.reason).toBe("not_measured");
    }
  });

  it("reports check-in as unavailable before anyone has checked in", () => {
    fresh();
    const view = toConsole(foldEvents([ev("LaunchCreated", { name: "x" })]), CTX, LEDGER);
    expect(view.checkedIn.kind).toBe("unavailable");
  });

  it("summarises wait samples once they exist", () => {
    fresh();
    const state = foldEvents([ev("WaitSampleBatchRecorded", { samplesMin: [10, 20, 30, 40, 50] })]);
    const view = toConsole(state, CTX, LEDGER);
    expect(view.waitMinutes.kind).toBe("measured");
    if (view.waitMinutes.kind === "measured") {
      expect(view.waitMinutes.value.min).toBe(10);
      expect(view.waitMinutes.value.median).toBe(30);
      expect(view.waitMinutes.value.max).toBe(50);
      expect(view.waitMinutes.value.samples).toBe(5);
      expect(view.waitMinutes.provenance).toBe("OBSERVED");
    }
  });

  it("never claims delivery, even after a dispatch was accepted", () => {
    fresh();
    const state = foldEvents([
      ev("BroadcastDraftApproved", { broadcastId: "B1", audience: "queue", body: "Update." }),
      ev("DispatchAttempted", { broadcastId: "B1", adapter: "SIMULATED" }),
    ]);
    const view = toConsole(state, CTX, LEDGER);
    expect(view.comms.deliveryConfirmed.kind).toBe("unavailable");
    expect(view.comms.broadcasts[0].status).toBe("accepted_delivery_unverified");
  });
});

describe("evidence that must survive", () => {
  it("keeps a failed attempt visible after a later manual announcement", () => {
    fresh();
    const state = foldEvents([
      ev("BroadcastDraftApproved", { broadcastId: "B1", audience: "queue", body: "Update." }),
      ev("DispatchAttemptFailed", { broadcastId: "B1", detail: "gateway rejected" }),
      ev("ManualAnnouncementRequired", { broadcastId: "B1" }),
      ev("ManualAnnouncementLogged", { broadcastId: "B1", observedBy: "crew_3", zoneId: "entry" }),
    ]);
    const view = toConsole(state, CTX, LEDGER);
    const broadcast = view.comms.broadcasts[0];
    expect(broadcast.status).toBe("announced_manually");
    expect(broadcast.attempts.map((a) => a.status)).toContain("failed");
    expect(view.comms.failed).toBe(1);
    expect(view.comms.manualAnnouncementsObserved).toBe(1);
  });

  it("retains the prior value and the reason when a counter is corrected", () => {
    fresh();
    const recorded = ev("CounterRecorded", { zoneId: "entry", direction: "in", count: 120 });
    const state = foldEvents([
      recorded,
      ev(
        "CounterCorrected",
        { counterEventSeq: recorded.seq, correctedCount: 102 },
        { reason: "double-counted a lane" },
      ),
    ]);
    expect(state.counters[0].count).toBe(102);
    expect(state.counters[0].correctedFrom).toBe(120);
    expect(state.counters[0].correctionReason).toBe("double-counted a lane");
  });

  it("treats unlocated as non-terminal: it is not departure", () => {
    fresh();
    const state = foldEvents([
      ev("CredentialIssued", { credentialCode: "CR-0001", blockId: "CR", counter: 1, partySize: 2 }),
      ev("PartyUnlocated", { credentialCode: "CR-0001" }),
    ]);
    expect(state.credentials[0].state).toBe("unlocated");
    const confirmed = foldEvents([
      ev("CredentialIssued", { credentialCode: "CR-0002", blockId: "CR", counter: 2, partySize: 2 }),
      ev("PartyDepartureConfirmed", { credentialCode: "CR-0002", observedBy: "crew_1" }),
    ]);
    expect(confirmed.credentials[0].state).toBe("confirmed_left");
  });

  it("does not let a party split create entitlement", () => {
    fresh();
    const state = foldEvents([
      ev("CredentialIssued", { credentialCode: "CR-0009", blockId: "CR", counter: 9, partySize: 4 }),
      ev("PartySplit", { credentialCode: "CR-0009", childSizes: [2, 2] }),
    ]);
    const total = state.credentials.reduce((sum, c) => sum + c.partySize, 0);
    expect(state.credentials).toHaveLength(2);
    expect(total).toBe(4);
  });
});

describe("required actions", () => {
  it("pairs a raise with its resolution", () => {
    fresh();
    const state = foldEvents([
      ev("RequiredActionRaised", { kind: "APPROVE_CUTOFF" }),
      ev("RequiredActionResolved", { kind: "APPROVE_CUTOFF" }),
    ]);
    const view = toConsole(state, CTX, LEDGER);
    expect(view.requiredActions).toHaveLength(1);
    expect(view.requiredActions[0].resolvedAtSeq).not.toBeNull();
    expect(view.requiredActions[0].label).toBe("Approve a cutoff");
  });

  it("leaves an unresolved action open", () => {
    fresh();
    const state = foldEvents([ev("RequiredActionRaised", { kind: "HOLD_ENTRY" })]);
    const view = toConsole(state, CTX, LEDGER);
    expect(view.requiredActions[0].resolvedAtSeq).toBeNull();
  });
});

describe("zone capacity", () => {
  it("derives capacity with a formula and its input sequences", () => {
    fresh();
    const state = foldEvents([
      ev("ZoneGraphPublished", {
        zones: [
          {
            id: "sw1",
            label: "Switchback 1",
            type: "switchback",
            areaSqFt: 1200,
            capacityMethod: "fruin_sq_ft_per_person",
            capacityParam: 5,
            requiresAttendant: true,
            downstream: [],
          },
        ],
      }),
    ]);
    const view = toConsole(state, CTX, LEDGER);
    const capacity = view.zones[0].capacity;
    expect(capacity.kind).toBe("measured");
    if (capacity.kind === "measured") {
      expect(capacity.value).toBe(240);
      expect(capacity.provenance).toBe("DERIVED");
      expect(capacity.formula).toBeTruthy();
      expect(capacity.inputSeqs).toEqual([1]);
    }
  });

  it("reports capacity as unavailable when the area was never published", () => {
    fresh();
    const state = foldEvents([
      ev("ZoneGraphPublished", {
        zones: [{ id: "z", label: "z", type: "entry", capacityMethod: "fruin_sq_ft_per_person", capacityParam: 5 }],
      }),
    ]);
    const view = toConsole(state, CTX, LEDGER);
    expect(view.zones[0].capacity.kind).toBe("unavailable");
  });
});

describe("station context", () => {
  it("labels stock rather than quoting a number when inventory is uncertain", () => {
    fresh();
    const state = foldEvents([
      ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 10 }] }),
      ev("InventoryUncertaintyRaised", { reason: "device outbox unresolved" }),
    ]);
    const ctx = buildStationContext(state, "entry");
    expect(ctx.unitsRemainingLabel).toContain("unverified");
  });
});
