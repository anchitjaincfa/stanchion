/**
 * Regression for CONFIRMED #10: time-sensitive projections went stale
 * (a cache hit never re-evaluated a time-based deadline just because wall
 * clock time passed), and a historical `asOf` read drifted by the day it was
 * viewed (it used the CURRENT clock instead of the recorded basis instant).
 */
import { describe, expect, it } from "vitest";
import type { EventType, OperationalEvent } from "../../src/contracts/events";
import { BUFFER_POLICY } from "../../src/features/promise/inventory";
import {
  basisInstant,
  countAgeSecFromOperatorState,
  inventoryFreezeCrossed,
} from "../../src/server/projection-reader";
import { project } from "../../src/server/projector";

let seq = 0;
function ev(type: EventType, payload: Record<string, unknown>, recordedAt: string): OperationalEvent {
  seq += 1;
  return {
    seq,
    tenantId: "demo",
    launchId: "launch-1",
    type,
    schemaVersion: 1,
    occurredAt: recordedAt,
    recordedAt,
    actorId: "sup_1",
    actorRole: "supervisor",
    payload,
  };
}

describe("basisInstant -- CONFIRMED #10(b)", () => {
  it("uses the last event's RECORDED instant, never a fallback, when events exist", () => {
    seq = 0;
    const events = [
      ev("LaunchCreated", { name: "x", city: "y" }, "2026-03-01T10:00:00.000Z"),
      ev("InventoryReceived", { lots: [] }, "2026-03-01T10:05:00.000Z"),
    ];
    // The fallback is deliberately a wildly different date -- if it leaked in,
    // this assertion would catch it immediately.
    expect(basisInstant(events, "2099-01-01T00:00:00.000Z")).toBe("2026-03-01T10:05:00.000Z");
  });

  it("falls back only when the stream truly has no events", () => {
    expect(basisInstant([], "2026-03-01T10:05:00.000Z")).toBe("2026-03-01T10:05:00.000Z");
  });

  it("a historical replay is IDENTICAL regardless of what day it is viewed", () => {
    seq = 0;
    const events = [
      ev("LaunchCreated", { name: "x", city: "y" }, "2026-03-01T10:00:00.000Z"),
      ev("InventoryReceived", { lots: [{ lotId: "L1", variantId: "V1", units: 10 }] }, "2026-03-01T10:01:00.000Z"),
      ev("InventoryInspected", { lotId: "L1", units: 10 }, "2026-03-01T10:02:00.000Z"),
      ev("InventoryReleasedToSaleable", { lotId: "L1", units: 10 }, "2026-03-01T10:03:00.000Z"),
    ];
    // Viewed "the day it happened" vs. viewed a year later -- the fallback is
    // ignored either way because events exist, so both replays must agree.
    const viewedSoon = project({
      events,
      nowIso: basisInstant(events, "2026-03-01T11:00:00.000Z"),
      fixtureGeneration: 1,
    });
    const viewedLate = project({
      events,
      nowIso: basisInstant(events, "2027-06-01T11:00:00.000Z"),
      fixtureGeneration: 1,
    });
    expect(viewedLate.console.inventory.countAgeSec).toBe(viewedSoon.console.inventory.countAgeSec);
    expect(viewedLate.console.ledger.inventoryUncertain).toBe(viewedSoon.console.ledger.inventoryUncertain);
  });
});

describe("inventoryFreezeCrossed -- CONFIRMED #10(a)", () => {
  const T0 = "2026-03-01T10:00:00.000Z";

  it("never crosses when nothing has been counted", () => {
    expect(inventoryFreezeCrossed(null, T0, "2026-03-01T12:00:00.000Z")).toBe(false);
  });

  it("is already reflected (no recompute needed) when the row was already stale when written", () => {
    expect(inventoryFreezeCrossed(BUFFER_POLICY.staleMaxAgeSec + 1, T0, "2026-03-01T10:00:01.000Z")).toBe(false);
  });

  it("crosses once elapsed wall-clock time pushes the true age past the freeze boundary", () => {
    const writtenAgeSec = BUFFER_POLICY.staleMaxAgeSec - 60; // 59 minutes at write time
    const stillUnder = new Date(Date.parse(T0) + 30_000).toISOString(); // +30s: still under 60min
    const nowPast = new Date(Date.parse(T0) + 120_000).toISOString(); // +120s: now over 60min
    expect(inventoryFreezeCrossed(writtenAgeSec, T0, stillUnder)).toBe(false);
    expect(inventoryFreezeCrossed(writtenAgeSec, T0, nowPast)).toBe(true);
  });

  it("never crosses backwards in time (a clock anomaly does not manufacture a false freeze)", () => {
    const before = new Date(Date.parse(T0) - 60_000).toISOString();
    expect(inventoryFreezeCrossed(BUFFER_POLICY.staleMaxAgeSec - 5, T0, before)).toBe(false);
  });
});

describe("countAgeSecFromOperatorState", () => {
  it("reads the nested field", () => {
    expect(countAgeSecFromOperatorState({ inventory: { countAgeSec: 900 } })).toBe(900);
  });

  it("returns null for anything malformed rather than a fabricated number", () => {
    expect(countAgeSecFromOperatorState(null)).toBeNull();
    expect(countAgeSecFromOperatorState({})).toBeNull();
    expect(countAgeSecFromOperatorState({ inventory: null })).toBeNull();
    expect(countAgeSecFromOperatorState({ inventory: {} })).toBeNull();
    expect(countAgeSecFromOperatorState({ inventory: { countAgeSec: "900" } })).toBeNull();
  });
});
