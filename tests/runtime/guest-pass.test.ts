/**
 * Regression for CONFIRMED #8: the public guest pass had no API route at all,
 * so every guest saw "we cannot show your pass right now."
 *
 * These tests exercise the pure builder in src/server/guest-pass.ts directly
 * (the route itself is a thin DB-wiring wrapper around it), and lock down the
 * redaction contract from docs/PROMISE-LEDGER.md: a position BAND never an
 * exact position, a wait RANGE never an exact ETA, and no operator or
 * credential-secret field anywhere in the output.
 */
import { describe, expect, it } from "vitest";
import { CLIENT_FORBIDDEN_FIELDS } from "../../src/contracts/projections";
import type { EventType, OperationalEvent } from "../../src/contracts/events";
import type { ConsoleProjection, PromiseLedgerProjection } from "../../src/contracts/projections";
import { measured } from "../../src/kernel/ports/provenance";
import { findForbiddenField } from "../../src/server/audience";
import { buildGuestPassProjection, positionBand } from "../../src/server/guest-pass";
import { foldEvents, toConsole } from "../../src/server/projector-core";

let seq = 0;
function ev(type: EventType, payload: Record<string, unknown> = {}): OperationalEvent {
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

function baseLedger(overrides: Partial<PromiseLedgerProjection> = {}): PromiseLedgerProjection {
  return {
    forecast: {
      lowThrough: "CR-0001",
      centralThrough: "CR-0003",
      highThrough: "CR-0005",
      basisSeq: 1,
      throughputMethod: "p20 of the last six valid five-minute buckets",
      observationAgeSec: 90,
    },
    contiguousFirmThrough: "CR-0001",
    firmExceptions: [],
    atRisk: [],
    atRiskCount: 0,
    inventoryUncertain: false,
    unresolvedOrder: false,
    safetyBuffer: measured(5, "ESTIMATE", { formula: "max(2, ceil(0.03 * saleable))" }),
    cutoffThrough: null,
    cutoffApprovedBy: null,
    cutoffAuthority: null,
    ...overrides,
  };
}

function buildView(
  events: OperationalEvent[],
  ledgerOverrides: Partial<PromiseLedgerProjection> = {},
): { state: ReturnType<typeof foldEvents>; console: ConsoleProjection } {
  const state = foldEvents(events);
  const console_ = toConsole(
    state,
    { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 },
    baseLedger(ledgerOverrides),
  );
  return { state, console: console_ };
}

describe("positionBand", () => {
  it("bands are 50 wide and never expose an exact position", () => {
    expect(positionBand(1)).toBe("1-50");
    expect(positionBand(50)).toBe("1-50");
    expect(positionBand(51)).toBe("51-100");
    expect(positionBand(312)).toBe("301-350");
  });
});

describe("buildGuestPassProjection", () => {
  it("returns null for a code this launch never issued", () => {
    seq = 0;
    const view = buildView([ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 2 })]);
    expect(buildGuestPassProjection(view, "CR-9999")).toBeNull();
  });

  it("a party with an actual reservation is waiting_firm_promise, never a bare position", () => {
    seq = 0;
    const view = buildView([
      ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 2 }),
      ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 10 }] }),
      ev("InventoryInspected", { lotId: "L1", units: 10 }),
      ev("InventoryReleasedToSaleable", { lotId: "L1", units: 10 }),
      ev("PromiseIssued", { credentialCode: "CR-0001", lotId: "L1", variantId: "V1", units: 2, policyVersion: 3 }),
    ]);
    const pass = buildGuestPassProjection(view, "CR-0001");
    expect(pass).not.toBeNull();
    expect(pass?.state).toBe("waiting_firm_promise");
    expect(pass?.positionBand).toBe("1-50");
    expect(pass?.policyVersion).toBe(0); // no PolicyVersionPublished in this fixture
    expect(pass?.headline.length).toBeGreaterThan(0);
  });

  it("a party within the forecast but with no reservation is waiting_forecast_only", () => {
    seq = 0;
    const view = buildView(
      [
        ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 1 }),
        ev("CredentialIssued", { credentialCode: "CR-0002", partySize: 1 }),
        ev("CredentialIssued", { credentialCode: "CR-0003", partySize: 1 }),
      ],
      { forecast: { ...baseLedger().forecast, centralThrough: "CR-0003" } },
    );
    const pass = buildGuestPassProjection(view, "CR-0003");
    expect(pass?.state).toBe("waiting_forecast_only");
  });

  it("a party past the forecast with no reservation is waiting_no_promise, never a false forecast", () => {
    seq = 0;
    const view = buildView(
      [
        ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 1 }),
        ev("CredentialIssued", { credentialCode: "CR-0002", partySize: 1 }),
      ],
      { forecast: { ...baseLedger().forecast, centralThrough: "CR-0001" } },
    );
    const pass = buildGuestPassProjection(view, "CR-0002");
    expect(pass?.state).toBe("waiting_no_promise");
  });

  it("a party the ledger marks at_risk is reported at_risk even with a reservation on file", () => {
    seq = 0;
    const view = buildView(
      [
        ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 1 }),
        ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 10 }] }),
        ev("InventoryInspected", { lotId: "L1", units: 10 }),
        ev("InventoryReleasedToSaleable", { lotId: "L1", units: 10 }),
        ev("PromiseIssued", { credentialCode: "CR-0001", lotId: "L1", variantId: "V1", units: 1, policyVersion: 1 }),
      ],
      { atRisk: ["CR-0001"], atRiskCount: 1 },
    );
    const pass = buildGuestPassProjection(view, "CR-0001");
    expect(pass?.state).toBe("at_risk");
  });

  it("a party past an approved cutoff is cutoff_ineligible and carries no wait range", () => {
    seq = 0;
    const view = buildView(
      [
        ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 1 }),
        ev("CredentialIssued", { credentialCode: "CR-0002", partySize: 1 }),
        ev("CutoffApproved", { throughCredentialCode: "CR-0001" }),
      ],
      { cutoffThrough: "CR-0001" },
    );
    const pass = buildGuestPassProjection(view, "CR-0002");
    expect(pass?.state).toBe("cutoff_ineligible");
    expect(pass?.waitRangeMin).toBeNull();
  });

  it("admitted and redeemed states never carry a wait range", () => {
    seq = 0;
    const view = buildView([
      ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 1 }),
      ev("CredentialStateChanged", { credentialCode: "CR-0001", to: "admitted" }),
      ev("CredentialIssued", { credentialCode: "CR-0002", partySize: 1 }),
      ev("CredentialStateChanged", { credentialCode: "CR-0002", to: "redeemed" }),
    ]);
    expect(buildGuestPassProjection(view, "CR-0001")?.state).toBe("admitted");
    expect(buildGuestPassProjection(view, "CR-0001")?.waitRangeMin).toBeNull();
    expect(buildGuestPassProjection(view, "CR-0002")?.state).toBe("redeemed");
    expect(buildGuestPassProjection(view, "CR-0002")?.waitRangeMin).toBeNull();
  });

  it("an explicit GuestPassStateChanged always wins over the derived state", () => {
    seq = 0;
    const view = buildView([
      ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 1 }),
      ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 10 }] }),
      ev("InventoryInspected", { lotId: "L1", units: 10 }),
      ev("InventoryReleasedToSaleable", { lotId: "L1", units: 10 }),
      ev("PromiseIssued", { credentialCode: "CR-0001", lotId: "L1", variantId: "V1", units: 1, policyVersion: 1 }),
      ev("GuestPassStateChanged", { credentialCode: "CR-0001", to: "at_risk" }),
    ]);
    // Would derive to waiting_firm_promise on its own; the explicit event wins.
    expect(buildGuestPassProjection(view, "CR-0001")?.state).toBe("at_risk");
  });

  it("a wait range is a RANGE built from observed samples, never a fabricated or exact figure", () => {
    seq = 0;
    const withSamples = buildView([
      ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 1 }),
      ev("WaitSampleBatchRecorded", { samplesMin: [10, 20, 30, 40, 50] }),
    ]);
    const pass = buildGuestPassProjection(withSamples, "CR-0001");
    expect(pass?.waitRangeMin?.kind).toBe("measured");
    if (pass?.waitRangeMin?.kind === "measured") {
      expect(pass.waitRangeMin.value.low).toBeLessThanOrEqual(pass.waitRangeMin.value.high);
      expect(pass.waitRangeMin.provenance).toBe("OBSERVED");
    }

    seq = 0;
    const noSamples = buildView([ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 1 })]);
    const passNoSamples = buildGuestPassProjection(noSamples, "CR-0001");
    // Never a fabricated 0 -- an honest "not measured" instead.
    expect(passNoSamples?.waitRangeMin?.kind).toBe("unavailable");
  });

  it("carries no field a client-audience payload is forbidden from carrying", () => {
    seq = 0;
    const view = buildView([
      ev("CredentialIssued", { credentialCode: "CR-0001", partySize: 2 }),
      ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 10 }] }),
      ev("InventoryInspected", { lotId: "L1", units: 10 }),
      ev("InventoryReleasedToSaleable", { lotId: "L1", units: 10 }),
      ev("PromiseIssued", { credentialCode: "CR-0001", lotId: "L1", variantId: "V1", units: 2, policyVersion: 1 }),
    ]);
    const pass = buildGuestPassProjection(view, "CR-0001");
    expect(findForbiddenField(pass)).toBeNull();
    for (const field of CLIENT_FORBIDDEN_FIELDS) {
      expect(Object.keys(pass ?? {})).not.toContain(field);
    }
    // Never an exact position: the raw numeric rank must not appear as a field.
    expect(Object.keys(pass ?? {})).not.toContain("rank");
    expect(Object.keys(pass ?? {})).not.toContain("position");
  });
});
