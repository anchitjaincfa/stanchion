/**
 * The golden fixture, asserted to the number.
 *
 * These two states are the product argument in miniature: at the baseline the
 * ledger can honestly say every one of 340 parties is physically backed, and
 * ninety seconds after a 76-unit withdrawal it says the firm frontier is
 * CR-0248 and ninety-two promises are impaired -- rather than quietly
 * publishing a single "serviceable through" number that is no longer true.
 */
import { describe, expect, it } from "vitest";
import { computeLedger, inspectLedger, planAllocations } from "../../src/features/promise/index";
import type { Metric } from "../../src/kernel/ports/provenance";
import { BASELINE_SEQ, CRISIS_SEQ, baselineInput, code, crisisInput } from "./fixture";

function bufferValue(m: Metric<number>): number {
  if (m.kind !== "measured") throw new Error("the safety buffer must be measured here");
  return m.value;
}

describe("golden fixture: Cinder x Rook LA, open baseline (seq 358)", () => {
  const computed = inspectLedger(baselineInput());
  const projection = computed.projection;
  const inventory = computed.diagnostics.inventory;

  it("computes at the baseline scrubber marker", () => {
    expect(projection.forecast.basisSeq).toBe(BASELINE_SEQ);
  });

  it("holds a contiguous firm frontier through the last promised token", () => {
    expect(projection.contiguousFirmThrough).toBe("CR-0340");
  });

  it("has nothing at risk and no inventory uncertainty", () => {
    expect(projection.atRiskCount).toBe(0);
    expect(projection.atRisk).toEqual([]);
    expect(projection.inventoryUncertain).toBe(false);
    expect(inventory.uncertaintyReasons).toEqual([]);
    expect(projection.unresolvedOrder).toBe(false);
    expect(projection.firmExceptions).toEqual([]);
  });

  it("reports inventory in its physical states, never as one number", () => {
    expect(inventory.byState.expected).toBe(420);
    expect(inventory.expectedUnreceived).toBe(34);
    expect(inventory.byState.saleable).toBe(46);
    expect(inventory.byState.reserved).toBe(340);
    expect(inventory.byState.withdrawn).toBe(0);
    expect(inventory.byState.received).toBe(0);
    expect(inventory.byState.inspected).toBe(0);
    expect(inventory.receivedTotal).toBe(386);
  });

  it("buffers free stock at the fresh-count tier", () => {
    // saleable 46, no negative delta: max(2, ceil(0.03 * 46) = 2, 0) = 2
    expect(bufferValue(projection.safetyBuffer)).toBe(2);
    expect(inventory.countAgeSec).toBe(720);
  });

  it("derives throughput from the observed buckets, floored by the lower bound", () => {
    const t = computed.throughput;
    expect(t.serviceMinutes).toBe(105);
    expect(t.committedRatePerMin).toBe(4); // min(5 configured, p20 = 4)
    expect(t.remainingPeopleCapacity).toBe(420);
    expect(t.bottleneckStationId).toBe("entry");
  });

  it("forecasts no further than the queue actually extends", () => {
    expect(projection.forecast.lowThrough).toBe("CR-0340");
    expect(projection.forecast.centralThrough).toBe("CR-0340");
    expect(projection.forecast.highThrough).toBe("CR-0340");
    expect(projection.forecast.observationAgeSec).toBe(0);
  });

  it("has no cut-off approved yet", () => {
    expect(projection.cutoffThrough).toBeNull();
    expect(projection.cutoffApprovedBy).toBeNull();
  });
});

describe("golden fixture: 76 units withdrawn from lot_q (seq 455)", () => {
  const computed = inspectLedger(crisisInput());
  const projection = computed.projection;
  const inventory = computed.diagnostics.inventory;

  it("computes at the inventory-crisis scrubber marker", () => {
    expect(projection.forecast.basisSeq).toBe(CRISIS_SEQ);
  });

  it("takes the withdrawal out of free stock first and only then out of reserved", () => {
    expect(inventory.byState.saleable).toBe(30);
    expect(inventory.byState.reserved).toBe(280);
    expect(inventory.byState.withdrawn).toBe(76);
    expect(inventory.byState.expected).toBe(420);
    expect(inventory.expectedUnreceived).toBe(34);
  });

  it("pulls the contiguous firm frontier back to the last lot_a token", () => {
    expect(projection.contiguousFirmThrough).toBe("CR-0248");
  });

  /**
   * Ninety-two, not sixty.
   *
   * The withdrawal removed 76 units from a 108-unit pool that was backing 92
   * promises. Thirty-two units survive, so the arithmetic shortfall is 60 --
   * but the units were never serial-bound to guests, so the system cannot say
   * WHICH 32 promises are still backed. "At risk" means the backing is impaired
   * or uncertain, not that the promise is definitely unserviceable. Reporting
   * 60 would require inventing an assignment the ledger never made.
   */
  it("marks every promise drawing on the impaired pool at risk, not just the shortfall", () => {
    expect(projection.atRiskCount).toBe(92);
    expect(projection.atRisk.length).toBe(92);
    expect(projection.atRisk[0]).toBe("CR-0249");
    expect(projection.atRisk[91]).toBe("CR-0340");
    for (let counter = 249; counter <= 340; counter += 1) {
      expect(projection.atRisk.indexOf(code(counter))).toBe(counter - 249);
    }
    const reasons = computed.diagnostics.atRiskReasons["CR-0249"];
    expect(reasons.indexOf("pool_backing_impaired:lot_q")).toBe(0);
  });

  it("freezes new promises because reservations no longer match physical stock", () => {
    expect(projection.inventoryUncertain).toBe(true);
    expect(inventory.uncertaintyReasons).toContain("reserved_inventory_unmatched:lot_q");
    expect(planAllocations(crisisInput()).intents).toHaveLength(0);
  });

  it("widens the safety buffer to the unresolved negative delta and does not cap it", () => {
    // free saleable 30, promised 340 against 280 physically reserved:
    // max(2, ceil(0.03 * 30) = 1, 60) = 60, which exceeds free stock. Correct.
    expect(bufferValue(projection.safetyBuffer)).toBe(60);
  });

  it("publishes a forecast range, explicitly tagged an estimate", () => {
    expect(projection.forecast.lowThrough).toBe("CR-0292");
    expect(projection.forecast.centralThrough).toBe("CR-0310");
    expect(projection.forecast.highThrough).toBe("CR-0318");
    expect(projection.forecast.observationAgeSec).toBe(120);
    expect(projection.forecast.throughputMethod.slice(0, 8)).toBe("ESTIMATE");
  });

  it("keeps every original PromiseIssued record intact", () => {
    expect(computed.state.promises.length).toBe(340);
    for (const promise of computed.state.promises) {
      expect(promise.units).toBe(1);
      expect(promise.issuedSeq).toBeGreaterThan(0);
    }
  });

  it("records the withdrawal reaching reserved stock rather than hiding it", () => {
    const anomaly = computed.state.anomalies.find((a) => a.kind === "withdrawal_reached_reserved_stock");
    expect(anomaly).toBeDefined();
  });

  it("does not lose the queue order to the 82 unrelated events in between", () => {
    expect(computed.state.entries.length).toBe(340);
    expect(computed.state.entries[0].credentialCode).toBe("CR-0001");
    expect(computed.state.entries[339].credentialCode).toBe("CR-0340");
  });
});

describe("the forecast is never a commitment", () => {
  const computed = inspectLedger(crisisInput());
  const plan = planAllocations(crisisInput());

  it("reaches far beyond the firm frontier without promising anything", () => {
    expect(computed.projection.forecast.centralThrough).toBe("CR-0310");
    expect(computed.projection.contiguousFirmThrough).toBe("CR-0248");
    expect(computed.projection.firmExceptions).toEqual([]);
    expect(plan.intents).toHaveLength(0);
  });

  it("does not make any party inside the forecast range firm", () => {
    const firm = computed.evaluation.parties.filter((p) => p.firm).map((p) => p.entry.credentialCode);
    expect(firm.indexOf("CR-0292")).toBe(-1);
    expect(firm.indexOf("CR-0310")).toBe(-1);
    expect(firm.indexOf("CR-0318")).toBe(-1);
    expect(firm.length).toBe(248);
  });

  it("carries its basis, method and observation age so it can be argued with", () => {
    const f = computeLedger(crisisInput()).forecast;
    expect(f.basisSeq).toBe(CRISIS_SEQ);
    expect(f.observationAgeSec).toBe(120);
    expect(f.throughputMethod.indexOf("p20 of last 6 valid 5-min buckets")).toBeGreaterThan(0);
  });
});
