/**
 * Regression for CONFIRMED #14: `ClaimOpened`/`ClaimUpdated` were written to
 * the stream and then ignored by every reducer case, and the already-computed
 * media projection was never exposed by `toConsole`. A claim/media command
 * answered "ok" and the console showed unchanged fixture/static records.
 */
import { describe, expect, it } from "vitest";
import type { EventType, OperationalEvent } from "../../src/contracts/events";
import type { PromiseLedgerProjection } from "../../src/contracts/projections";
import { CLIENT_FORBIDDEN_FIELDS } from "../../src/contracts/projections";
import { measured } from "../../src/kernel/ports/provenance";
import { findForbiddenField, toClientProjection, toStationProjection } from "../../src/server/audience";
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
    lowThrough: null,
    centralThrough: null,
    highThrough: null,
    basisSeq: 0,
    throughputMethod: "n/a",
    observationAgeSec: null,
  },
  contiguousFirmThrough: null,
  firmExceptions: [],
  atRisk: [],
  atRiskCount: 0,
  inventoryUncertain: false,
  unresolvedOrder: false,
  safetyBuffer: measured(0, "ESTIMATE"),
  cutoffThrough: null,
  cutoffApprovedBy: null,
  cutoffAuthority: null,
};

describe("claims are projected -- CONFIRMED #14", () => {
  it("ClaimOpened creates a claim the console can see", () => {
    seq = 0;
    const state = foldEvents([
      ev("ClaimOpened", {
        claimId: "claim_1",
        credentialCode: "CR-0001",
        kind: "lost_item",
        narrative: "Guest says the reserved pair was never handed over.",
      }),
    ]);
    const console_ = toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER);
    expect(console_.claims).toHaveLength(1);
    expect(console_.claims?.[0].status).toBe("open");
    expect(console_.claims?.[0].credentialCode).toBe("CR-0001");
    expect(console_.claims?.[0].narrative).toContain("never handed over");
  });

  it("ClaimUpdated changes status and appends to history without rewriting it", () => {
    seq = 0;
    const state = foldEvents([
      ev("ClaimOpened", { claimId: "claim_1", credentialCode: "CR-0001", kind: "lost_item", narrative: "Initial report." }),
      ev("ClaimUpdated", { claimId: "claim_1", status: "investigating", note: "Checked the redemption log." }),
      ev("ClaimUpdated", { claimId: "claim_1", status: "resolved", note: "Item located and handed over." }),
    ]);
    const console_ = toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER);
    const claim = console_.claims?.[0];
    expect(claim?.status).toBe("resolved");
    // Append-only: both updates survive, in order, neither overwritten.
    expect(claim?.updates).toHaveLength(2);
    expect(claim?.updates[0].status).toBe("investigating");
    expect(claim?.updates[1].status).toBe("resolved");
  });

  it("an update for an unknown claim id touches nothing (never fabricates a claim)", () => {
    seq = 0;
    const state = foldEvents([
      ev("ClaimUpdated", { claimId: "claim_ghost", status: "resolved", note: "n/a" }),
    ]);
    const console_ = toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER);
    expect(console_.claims).toHaveLength(0);
  });
});

describe("media is projected -- CONFIRMED #14", () => {
  it("toConsole exposes the media projection that was already computed but never wired in", () => {
    seq = 0;
    const state = foldEvents([
      ev("MediaLinkRegistered", { mediaId: "m1", url: "https://example.test/a.jpg", capturer: "crew_1", zoneId: "entry", mediaType: "photo" }),
      ev("ConsentStateChanged", { mediaId: "m1", to: "cleared" }),
    ]);
    const console_ = toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER);
    expect(console_.media?.items).toHaveLength(1);
    expect(console_.media?.items[0].consent).toBe("cleared");
    expect(console_.media?.items[0].includedInReport).toBe(true);
  });
});

describe("claims and media never reach the client audience", () => {
  it("toClientProjection carries neither field", () => {
    seq = 0;
    const state = foldEvents([
      ev("ClaimOpened", { claimId: "claim_1", credentialCode: "CR-0001", kind: "lost_item", narrative: "n/a" }),
      ev("MediaLinkRegistered", { mediaId: "m1", url: "https://example.test/a.jpg", capturer: "crew_1", zoneId: "entry", mediaType: "photo" }),
    ]);
    const console_ = toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER);
    const client = toClientProjection(console_, state.broadcasts);
    expect(Object.keys(client)).not.toContain("claims");
    expect(Object.keys(client)).not.toContain("media");
    expect(findForbiddenField(client)).toBeNull();
    for (const field of CLIENT_FORBIDDEN_FIELDS) {
      expect(Object.keys(client)).not.toContain(field);
    }
  });

  it("toStationProjection carries neither field", () => {
    seq = 0;
    const state = foldEvents([
      ev("ClaimOpened", { claimId: "claim_1", credentialCode: "CR-0001", kind: "lost_item", narrative: "n/a" }),
      ev("MediaLinkRegistered", { mediaId: "m1", url: "https://example.test/a.jpg", capturer: "crew_1", zoneId: "entry", mediaType: "photo" }),
    ]);
    const console_ = toConsole(state, { nowIso: "2026-03-14T18:30:00.000Z", fixtureGeneration: 1 }, LEDGER);
    const station = toStationProjection(console_, buildStationContext(state, "entry"));
    expect(Object.keys(station)).not.toContain("claims");
    expect(Object.keys(station)).not.toContain("media");
  });
});
