/**
 * REGRESSION (CONFIRMED #12): inventory-board.tsx, inventory-summary.tsx and
 * staffing-panel.tsx used to render inventory totals, per-state counts,
 * count age, lot count and staffing figures as plain numbers — several read
 * through `?? 0`, which is exactly the failure AGENTS.md rule 2 forbids: "0
 * minutes average wait" and "we did not measure the wait" are different
 * claims. A viewer could not tell "none" from "not measured."
 *
 * `InventoryProjection` and `StaffingProjection` (contracts/projections.ts,
 * FROZEN) carry these figures as plain numbers, so the fix lives in a
 * presentation-only read model (`../../src/features/live-ops/lib/*-metrics`)
 * that wraps them as `Metric<T>` before they ever reach a component: OBSERVED
 * for a value the system recorded directly, DERIVED with a formula for a sum
 * or count, and `unavailable(...)` only for the one field
 * (`countAgeSec`) that is genuinely nullable.
 *
 * The most important assertion here is the one AGENTS.md states outright: a
 * measured zero must still render as a measured zero, never as
 * `unavailable`, and a genuinely missing observation must never render as 0.
 */
import { describe, expect, it } from "vitest";
import type { InventoryState } from "../../src/contracts/events";
import type { InventoryProjection, StaffingProjection } from "../../src/contracts/projections";
import { isMeasured } from "../../src/kernel/ports/provenance";
import {
  inventoryCountAgeMetric,
  inventoryLotCountMetric,
  inventoryStateMetric,
  inventoryTotalMetric,
} from "../../src/features/live-ops/lib/inventory-metrics";
import {
  staffingBucketMetric,
  staffingGapCountMetric,
} from "../../src/features/live-ops/lib/staffing-metrics";

const INVENTORY_STATE_ORDER: readonly InventoryState[] = [
  "expected",
  "received",
  "inspected",
  "saleable",
  "reserved",
  "redeemed",
  "held",
  "damaged",
  "staff_allocated",
  "withdrawn",
];

function inventoryFixture(overrides: Partial<InventoryProjection> = {}): InventoryProjection {
  return {
    byState: {
      expected: 420,
      received: 386,
      inspected: 300,
      saleable: 250,
      reserved: 200,
      redeemed: 0,
      held: 0,
      damaged: 2,
      staff_allocated: 8,
      withdrawn: 76,
    },
    lots: [
      { lotId: "lot-1", variantId: "v1", state: "saleable", units: 250 },
      { lotId: "lot-2", variantId: "v1", state: "withdrawn", units: 76 },
    ],
    countAgeSec: 300,
    uncertain: false,
    uncertaintyReasons: [],
    ...overrides,
  };
}

function staffingFixture(): StaffingProjection {
  return {
    buckets: [
      { role: "greeter", fromHour: "09:00", toHour: "12:00", required: 4, assigned: 4, standby: 1 },
      { role: "bag check", fromHour: "09:00", toHour: "12:00", required: 6, assigned: 3, standby: 0 },
    ],
    crowdManagerRequirement: { kind: "unavailable", reason: "not_measured" },
    securityGuidance: { kind: "unavailable", reason: "not_measured" },
    conflicts: [],
  };
}

describe("inventory read-model metrics", () => {
  it("wraps a real-zero by-state count as a measured OBSERVED value, never unavailable", () => {
    const inventory = inventoryFixture();
    const metric = inventoryStateMetric(inventory, "redeemed", 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) {
      expect(metric.value).toBe(0);
      expect(metric.provenance).toBe("OBSERVED");
      expect(metric.inputSeqs).toEqual([471]);
    }
  });

  it("wraps a non-zero by-state count the same way, so 0 and non-zero are drawn identically except for the value", () => {
    const inventory = inventoryFixture();
    const metric = inventoryStateMetric(inventory, "saleable", 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) expect(metric.value).toBe(250);
  });

  it("derives the total with a formula and the projection's through-seq as its input", () => {
    const inventory = inventoryFixture();
    const metric = inventoryTotalMetric(inventory, INVENTORY_STATE_ORDER, 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) {
      const expectedTotal = INVENTORY_STATE_ORDER.reduce((sum, s) => sum + inventory.byState[s], 0);
      expect(metric.value).toBe(expectedTotal);
      expect(metric.provenance).toBe("DERIVED");
      expect(metric.formula).toBeTruthy();
      expect(metric.inputSeqs).toEqual([471]);
    }
  });

  it("renders count age as unavailable, not zero, when no physical count has ever been recorded", () => {
    const inventory = inventoryFixture({ countAgeSec: null });
    const metric = inventoryCountAgeMetric(inventory, 471);
    expect(isMeasured(metric)).toBe(false);
    if (!isMeasured(metric)) {
      expect(metric.reason).toBe("not_measured");
      // The critical distinction this whole defect is about.
      expect(metric).not.toHaveProperty("value");
    }
  });

  it("renders a real, recent count age as a measured OBSERVED value", () => {
    const inventory = inventoryFixture({ countAgeSec: 90 });
    const metric = inventoryCountAgeMetric(inventory, 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) {
      expect(metric.value).toBe(90);
      expect(metric.provenance).toBe("OBSERVED");
    }
  });

  it("derives the lot count with a formula", () => {
    const inventory = inventoryFixture();
    const metric = inventoryLotCountMetric(inventory, 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) {
      expect(metric.value).toBe(inventory.lots.length);
      expect(metric.provenance).toBe("DERIVED");
      expect(metric.formula).toBeTruthy();
    }
  });

  it("derives a lot count of zero as measured, not unavailable, when no lots exist", () => {
    const inventory = inventoryFixture({ lots: [] });
    const metric = inventoryLotCountMetric(inventory, 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) expect(metric.value).toBe(0);
  });
});

describe("staffing read-model metrics", () => {
  it("wraps a bucket figure as measured OBSERVED", () => {
    const metric = staffingBucketMetric(4, 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) {
      expect(metric.value).toBe(4);
      expect(metric.provenance).toBe("OBSERVED");
      expect(metric.inputSeqs).toEqual([471]);
    }
  });

  it("wraps a genuinely-zero assignment as measured, not unavailable", () => {
    const metric = staffingBucketMetric(0, 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) expect(metric.value).toBe(0);
  });

  it("derives the gap count from buckets where assigned falls short of required", () => {
    const metric = staffingGapCountMetric(staffingFixture(), 471);
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) {
      expect(metric.value).toBe(1);
      expect(metric.provenance).toBe("DERIVED");
      expect(metric.formula).toBeTruthy();
    }
  });

  it("derives a gap count of zero as measured, not unavailable, when every bucket is fully staffed", () => {
    const fullyStaffed = staffingFixture();
    const metric = staffingGapCountMetric(
      { ...fullyStaffed, buckets: fullyStaffed.buckets.map((b) => ({ ...b, assigned: b.required })) },
      471,
    );
    expect(isMeasured(metric)).toBe(true);
    if (isMeasured(metric)) expect(metric.value).toBe(0);
  });
});
