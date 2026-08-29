/**
 * Regression for CONFIRMED #1: `IssuePromise` accepted a caller-selected
 * lot/quantity and emitted a `PromiseIssued` event directly, with no FIFO,
 * throughput, eligibility, entitlement or policy check -- a party could
 * receive a fully "successful" promise the ledger would never have issued,
 * including against short stock.
 *
 * `planIssuePromise` is pure and exported specifically so this can be tested
 * without a database: it is exactly the logic `IssuePromise`'s `plan` runs
 * inside the append lock, given whatever events are loaded there.
 */
import { describe, expect, it } from "vitest";
import type { EventType, OperationalEvent } from "../../src/contracts/events";
import { sequentialIdFactory } from "../../src/kernel/ports/id-factory";
import type { HandlerCtx, IssuePromiseInput } from "../../src/server/command-bus";
import { planIssuePromise } from "../../src/server/command-bus";
import type { DraftEvent } from "../../src/server/event-store";

/** What `appendEvents` does to a `DraftEvent` when it actually writes it --
 *  used here only to feed a prior plan's output back in as recorded history. */
function recorded(draft: DraftEvent, atSeq: number, ctxNowIso: string): OperationalEvent {
  return {
    seq: atSeq,
    tenantId: "tenant_x",
    launchId: "launch-1",
    type: draft.type,
    schemaVersion: 1,
    occurredAt: draft.occurredAt ?? ctxNowIso,
    recordedAt: ctxNowIso,
    actorId: "sup_1",
    actorRole: "supervisor",
    approvedBy: draft.approvedBy,
    authority: draft.authority,
    reason: draft.reason,
    payload: draft.payload,
  };
}

let seq = 0;
function ev(type: EventType, payload: Record<string, unknown>): OperationalEvent {
  seq += 1;
  return {
    seq,
    tenantId: "demo",
    launchId: "launch-1",
    type,
    schemaVersion: 1,
    occurredAt: "2026-03-14T18:00:00.000Z",
    recordedAt: "2026-03-14T18:00:00.000Z",
    actorId: "sup_1",
    actorRole: "supervisor",
    payload,
  };
}

function ctx(): HandlerCtx {
  return {
    nowIso: "2026-03-14T18:00:00.000Z",
    ids: sequentialIdFactory(),
    actorId: "sup_1",
    role: "supervisor",
    tenantId: "tenant_x",
    launchId: "launch-1",
  };
}

/**
 * A minimal but complete ledger scenario: one launch closing well in the
 * future, generous throughput (never the bottleneck), a published policy,
 * one lot with 3 saleable units of one variant, and two issued credentials.
 * The safety buffer at this size is 2 (the fresh-tier floor), so only ONE
 * unit is actually reservable -- exactly enough for CR-0001 (FIFO: it is
 * first in the queue) and, once that promise is recorded, none for CR-0002.
 */
function scenario(): OperationalEvent[] {
  seq = 0;
  return [
    ev("LaunchCreated", {
      name: "Test Drop",
      city: "Testville",
      closesAt: "2026-03-15T02:00:00.000Z",
      throughput: { stations: [{ id: "entry", label: "Entry", mandatory: true, lowerBoundPerMin: 1000 }] },
    }),
    ev("PolicyVersionPublished", {
      version: 1,
      perPersonLimit: 1,
      promiseGracePeriodMin: 20,
      reentryPolicy: "No re-entry once admitted.",
      allowedVariants: ["v1"],
      freeVariantChoice: false,
    }),
    ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "v1", units: 3 }] }),
    ev("InventoryInspected", { lotId: "L1", units: 3 }),
    ev("InventoryReleasedToSaleable", { lotId: "L1", units: 3 }),
    ev("CredentialIssued", {
      blockId: "CR",
      blockPrefix: "CR",
      blockOrder: 1,
      counterFrom: 1,
      counterTo: 2,
      partySize: 1,
    }),
  ];
}

describe("planIssuePromise -- CONFIRMED #1", () => {
  it("issues a firm promise ONLY when it matches what the ledger would actually plan", () => {
    const events = scenario();
    const request: IssuePromiseInput = {
      credentialCode: "CR-0001",
      partySize: 1,
      variantId: "v1",
      lotId: "L1",
      units: 1,
    };
    const outcome = planIssuePromise(request, events, ctx());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const promise = outcome.events.find((e) => e.type === "PromiseIssued");
      expect(promise).toBeDefined();
      expect(promise?.payload.credentialCode).toBe("CR-0001");
      expect(promise?.payload.lotId).toBe("L1");
      expect(promise?.payload.units).toBe(1);
      // The complete payload -- not just what the caller happened to send.
      expect(promise?.payload.policyVersion).toBe(1);
      expect(promise?.payload.entitlementPoolId).toBeTruthy();
      expect(promise?.payload.basisSeq).toBeGreaterThan(0);
      expect(typeof promise?.payload.guestMessage).toBe("string");
      expect(typeof promise?.payload.staffScript).toBe("string");
      expect(Array.isArray(promise?.payload.conditions)).toBe(true);
    }
  });

  it("REFUSES a caller-selected lot/quantity that does not match the planner's intent", () => {
    const events = scenario();
    // The caller asks for 5 units from an unrelated lot -- exactly the
    // bypass CONFIRMED #1 described: a caller-chosen lot/quantity accepted
    // with no ledger evaluation at all.
    const request: IssuePromiseInput = {
      credentialCode: "CR-0001",
      partySize: 1,
      variantId: "v1",
      lotId: "SOME_OTHER_LOT",
      units: 5,
    };
    const outcome = planIssuePromise(request, events, ctx());
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.code).toBe("PRECONDITION_FAILED");
    }
  });

  it("REFUSES issuance against short stock instead of recording an unbacked promise", () => {
    const events = scenario();
    // CR-0001 exhausts the only saleable unit; CR-0002 has nothing left.
    const first = planIssuePromise(
      { credentialCode: "CR-0001", partySize: 1, variantId: "v1", lotId: "L1", units: 1 },
      events,
      ctx(),
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const afterFirst = [
      ...events,
      ...first.events.map((d, i) => recorded(d, events.length + 1 + i, "2026-03-14T18:00:00.000Z")),
    ];

    const second = planIssuePromise(
      { credentialCode: "CR-0002", partySize: 1, variantId: "v1", lotId: "L1", units: 1 },
      afterFirst,
      ctx(),
    );
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error.code).toBe("PRECONDITION_FAILED");
    }
  });

  it("REFUSES a credential the ledger has never heard of", () => {
    const events = scenario();
    const outcome = planIssuePromise(
      { credentialCode: "CR-9999", partySize: 1, variantId: "v1", lotId: "L1", units: 1 },
      events,
      ctx(),
    );
    expect(outcome.ok).toBe(false);
  });

  it("a null variantId (guest has not selected) still matches an intent for a specific SKU", () => {
    const events = scenario();
    const outcome = planIssuePromise(
      { credentialCode: "CR-0001", partySize: 1, variantId: null, lotId: "L1", units: 1 },
      events,
      ctx(),
    );
    expect(outcome.ok).toBe(true);
  });

  it("a caller-specified variant that disagrees with the planner's intent is refused", () => {
    const events = scenario();
    const outcome = planIssuePromise(
      { credentialCode: "CR-0001", partySize: 1, variantId: "not-the-real-variant", lotId: "L1", units: 1 },
      events,
      ctx(),
    );
    expect(outcome.ok).toBe(false);
  });
});
