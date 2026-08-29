/**
 * Audience narrowing drops fields; it does not hide them.
 *
 * The point of these tests is that a client payload cannot be made safe by a
 * component choosing not to render something. If a restricted field is in the
 * JSON, it has leaked, whatever the UI does with it.
 */
import { describe, expect, it } from "vitest";
import type { EventType, OperationalEvent } from "../../src/contracts/events";
import type { ConsoleProjection, PromiseLedgerProjection } from "../../src/contracts/projections";
import { CLIENT_FORBIDDEN_FIELDS } from "../../src/contracts/projections";
import { measured } from "../../src/kernel/ports/provenance";
import {
  assertClientSafe,
  findForbiddenField,
  narrowFor,
  toAuditorProjection,
  toClientProjection,
  toStationProjection,
} from "../../src/server/audience";
import { buildStationContext, foldEvents, toConsole } from "../../src/server/projector-core";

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

const LEDGER: PromiseLedgerProjection = {
  forecast: {
    lowThrough: "CR-0300",
    centralThrough: "CR-0320",
    highThrough: "CR-0340",
    basisSeq: 4,
    throughputMethod: "p20 of the last six valid five-minute buckets",
    observationAgeSec: 90,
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

function buildConsoleAndState(): { console: ConsoleProjection; state: ReturnType<typeof foldEvents> } {
  seq = 0;
  const state = foldEvents([
    ev("LaunchCreated", { name: "Cinder x Rook, LA flagship", city: "Los Angeles" }),
    ev("ZoneGraphPublished", {
      zones: [
        {
          id: "entry",
          label: "Entry",
          type: "entry",
          areaSqFt: 1200,
          capacityMethod: "fruin_sq_ft_per_person",
          capacityParam: 5,
          requiresAttendant: true,
          downstream: [],
        },
      ],
    }),
    ev("PolicyVersionPublished", { version: 3, promiseGracePeriodMin: 20, staffScript: ["Be direct."] }),
    ev("StationScriptVersionPublished", { version: 2, lines: ["Read this aloud.", "Do not guess."] }),
    ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 386 }] }),
    ev("InventoryInspected", { lotId: "L1", units: 386 }),
    ev("InventoryReleasedToSaleable", { lotId: "L1", units: 386 }),
    ev("InventoryWithdrawn", { lotId: "L1", units: 76, reason: "quality hold" }),
    ev("AnonymousCheckInBatchRecorded", { count: 684, zoneId: "entry" }),
    // A credential carrying exactly the sort of field a client must never see.
    ev("CredentialIssued", {
      credentialCode: "CR-0001",
      blockId: "CR",
      counter: 1,
      partySize: 2,
      accessibleLane: true,
    }),
    ev("IncidentOpened", { incidentId: "I1", severity: "S2", zoneId: "entry", kind: "crowding", narrative: "Pressure at the rail." }),
    // Approved for the internal queue audience, with no clientHeadline. Its
    // body is exactly the kind of internal wording SUSPECTED #1 warned would
    // leak; it must never reach the client narrowing.
    ev("BroadcastDraftApproved", { broadcastId: "B1", audience: "queue", body: "Stock is short.\nWe will publish a cutoff." }),
    ev("DispatchAttempted", { broadcastId: "B1", adapter: "SIMULATED" }),
    // Approved FOR the client audience, carrying a structured clientHeadline
    // distinct from its (still internal) body. Only this field, from only
    // this broadcast, may become the client's headline.
    ev("BroadcastDraftApproved", {
      broadcastId: "B2",
      audience: "client",
      body: "Internal note: hold the public announcement until legal signs off.",
      clientHeadline: "Stock is limited today.",
    }),
    ev("RequiredActionRaised", { kind: "APPROVE_CUTOFF" }),
  ]);
  return {
    console: toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER),
    state,
  };
}

function buildConsole(): ConsoleProjection {
  return buildConsoleAndState().console;
}

describe("client narrowing", () => {
  it("carries no field named in CLIENT_FORBIDDEN_FIELDS", () => {
    const { console: view, state } = buildConsoleAndState();
    const client = toClientProjection(view, state.broadcasts);
    expect(findForbiddenField(client)).toBeNull();
    expect(() => assertClientSafe(client)).not.toThrow();
  });

  it("has a detector that actually detects, so the check above is not vacuous", () => {
    expect(findForbiddenField({ nested: [{ accessibleLane: true }] })).toBe("nested[0].accessibleLane");
    for (const field of CLIENT_FORBIDDEN_FIELDS) {
      expect(findForbiddenField({ [field]: 1 })).toBe(field);
    }
  });

  it("drops the operator-only sections entirely rather than blanking them", () => {
    const { console: view, state } = buildConsoleAndState();
    const client = toClientProjection(view, state.broadcasts);
    const keys = Object.keys(client);
    expect(keys).not.toContain("zones");
    expect(keys).not.toContain("inventory");
    expect(keys).not.toContain("ledger");
    expect(keys).not.toContain("staffing");
    expect(keys).not.toContain("readiness");
    expect(keys).not.toContain("comms");
    expect(keys).not.toContain("requiredActions");
    expect(keys).not.toContain("incidents");
  });

  it("keeps the approved operational facts a brand is entitled to", () => {
    const { console: view, state } = buildConsoleAndState();
    const client = toClientProjection(view, state.broadcasts);
    expect(client.name).toBe("Cinder x Rook, LA flagship");
    expect(client.unitsWithdrawn).toBe(76);
    expect(client.unitsReserved).toBe(0);
    expect(client.policyVersion).toBe(3);
    expect(client.cutoffThrough).toBe("CR-0286");
    expect(client.cutoffApprovedBy).toBe("sup_1");
    expect(client.incidentCounts.S2).toBe(1);
    expect(client.openIncidents).toBe(1);
    // From B2's structured clientHeadline, approved FOR the client audience --
    // never from B1's internal body, even though B1 was approved later in
    // sequence and its body was previously (wrongly) what won.
    expect(client.lastUpdateHeadline).toBe("Stock is limited today.");
  });

  it("SUSPECTED #1: a broadcast approved for a non-client audience never supplies the headline, even with a body", () => {
    seq = 0;
    const state = foldEvents([
      ev("BroadcastDraftApproved", { broadcastId: "B1", audience: "queue", body: "Internal-only wording that must never reach a brand." }),
      ev("BroadcastDraftApproved", { broadcastId: "B2", audience: "operator", body: "Also internal.", clientHeadline: "Not really client-approved." }),
    ]);
    // Even a clientHeadline value is inert unless its OWN broadcast's audience is "client".
    const console_ = toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER);
    const client = toClientProjection(console_, state.broadcasts);
    expect(client.lastUpdateHeadline).toBeNull();
  });

  it("SUSPECTED #1: a client-audience broadcast with no clientHeadline supplies nothing, not its body", () => {
    seq = 0;
    const state = foldEvents([
      ev("BroadcastDraftApproved", { broadcastId: "B1", audience: "client", body: "Stock is short.\nInternal reasoning follows." }),
    ]);
    const console_ = toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER);
    const client = toClientProjection(console_, state.broadcasts);
    expect(client.lastUpdateHeadline).toBeNull();
  });
});

describe("station narrowing", () => {
  it("gives a phone a script and a state, not the ledger or the commercials", () => {
    seq = 0;
    const view = buildConsole();
    seq = 0;
    const state = foldEvents([
      ev("ZoneGraphPublished", {
        zones: [{ id: "entry", label: "Entry", type: "entry", areaSqFt: 1200, capacityMethod: "fruin_sq_ft_per_person", capacityParam: 5, requiresAttendant: true, downstream: [] }],
      }),
      ev("StationScriptVersionPublished", { version: 2, lines: ["Read this aloud."] }),
      ev("StaffScriptAcknowledged", { scriptVersion: 2, station: "entry" }),
    ]);
    const station = toStationProjection(view, buildStationContext(state, "entry"));
    const keys = Object.keys(station);
    expect(keys).not.toContain("inventory");
    expect(keys).not.toContain("ledger");
    expect(keys).not.toContain("comms");
    expect(keys).not.toContain("checkedIn");
    expect(station.script).toEqual(["Read this aloud."]);
    expect(station.acknowledged).toBe(true);
    expect(station.cutoffThrough).toBe("CR-0286");
    expect(typeof station.unitsRemainingLabel).toBe("string");
  });

  it("shows only actions still open", () => {
    const view = buildConsole();
    const station = toStationProjection(view, {
      station: "entry",
      zoneState: "constrained",
      script: [],
      scriptVersion: 1,
      acknowledged: false,
      unitsRemainingLabel: "n/a",
    });
    expect(station.openActions).toHaveLength(1);
    expect(station.openActions[0].kind).toBe("APPROVE_CUTOFF");
  });
});

describe("auditor narrowing", () => {
  it("indexes evidence by recorded sequence and carries no event payloads", () => {
    const view = buildConsole();
    const auditor = toAuditorProjection(view, [
      {
        seq: 1,
        type: "LaunchCreated",
        actorId: "sup_1",
        actorRole: "supervisor",
        occurredAt: "2026-03-14T18:00:00.000Z",
        recordedAt: "2026-03-14T18:00:00.000Z",
        approvedBy: null,
        authority: null,
        reason: null,
      },
    ]);
    expect(auditor.evidence).toHaveLength(1);
    expect(findForbiddenField(auditor.evidence)).toBeNull();
  });
});

describe("narrowFor", () => {
  it("routes each audience class to its own shape", () => {
    const { console: view, state } = buildConsoleAndState();
    const input = { console: view, station: null, evidence: [], broadcasts: state.broadcasts };
    expect(narrowFor("operator", input)).toBe(view);
    expect(Object.keys(narrowFor("client", input))).toContain("lastUpdateHeadline");
    expect(Object.keys(narrowFor("station", input))).toContain("unitsRemainingLabel");
    expect(Object.keys(narrowFor("auditor", input))).toContain("evidence");
  });

  it("produces a client payload that survives the forbidden-field scan", () => {
    const { console: view, state } = buildConsoleAndState();
    expect(
      findForbiddenField(narrowFor("client", { console: view, station: null, evidence: [], broadcasts: state.broadcasts })),
    ).toBeNull();
  });
});
