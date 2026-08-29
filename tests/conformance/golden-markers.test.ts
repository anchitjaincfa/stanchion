/**
 * The fixture must reach the four states the demo tells visitors it reaches.
 *
 * `GOLDEN_MARKERS` is transcribed from the brief by hand; `markerState` folds
 * the events. They are two independent statements of the same facts and they
 * have to agree, so editing an event payload without meaning to shows up here.
 */
import { describe, expect, it } from "vitest";
import { generateFixture, FORECAST_BASIS_455, IMPAIRMENT_REASONING } from "../../src/demo/fixture";
import { guestPassState, markerState } from "../../src/demo/marker-state";
import { GOLDEN_MARKERS, GOLDEN_MARKER_ORDER } from "../../src/demo/golden";
import { GUEST_NO_PROMISE_CODE, LOT_Q_PROMISES } from "../../src/demo/constants";

const events = generateFixture();

describe("golden markers", () => {
  for (const name of GOLDEN_MARKER_ORDER) {
    const golden = GOLDEN_MARKERS[name];

    it("reaches the " + golden.headline.toLowerCase() + " state at sequence " + String(golden.seq), () => {
      const state = markerState(events, golden.seq);

      expect(state.zoneState).toBe(golden.zoneState);
      expect(state.checkedIn).toBe(golden.checkedIn);

      expect(state.inventory.expected).toBe(golden.inventory.expected);
      expect(state.inventory.expectedUnreceived).toBe(golden.inventory.expectedUnreceived);
      expect(state.inventory.saleable).toBe(golden.inventory.saleable);
      expect(state.inventory.reserved).toBe(golden.inventory.reserved);
      expect(state.inventory.withdrawn).toBe(golden.inventory.withdrawn);

      expect(state.contiguousFirmThrough).toBe(golden.contiguousFirmThrough);
      expect(state.firmExceptions).toEqual(golden.firmExceptions);
      expect(state.atRiskCount).toBe(golden.atRiskCount);
      expect(state.atRisk[0] ?? null).toBe(golden.atRiskFirst);
      expect(state.atRisk[state.atRisk.length - 1] ?? null).toBe(golden.atRiskLast);

      expect(state.inventoryUncertain).toBe(golden.inventoryUncertain);
      expect(state.policyVersion).toBe(golden.policyVersion);
      expect(state.stationScriptVersion).toBe(golden.stationScriptVersion);
      expect(state.openRequiredActions).toEqual(golden.openRequiredActions);

      expect(state.incidentsBySeverity.S3).toBe(golden.incidentsS3);
      expect(state.openIncidents).toBe(golden.openIncidents);

      expect(state.cutoffThrough).toBe(golden.cutoffThrough);
      expect(state.cutoffApprovedBy).toBe(golden.cutoffApprovedBy);
      expect(state.cutoffAuthority).toBe(golden.cutoffAuthority);

      expect(state.comms).toEqual(golden.comms);
      expect(guestPassState(state, GUEST_NO_PROMISE_CODE)).toBe(golden.noPromisePassState);
      expect(state.reportVersions).toHaveLength(golden.frozenReportVersions);
    });
  }

  it("never reports delivery as a number", () => {
    for (const name of GOLDEN_MARKER_ORDER) {
      const state = markerState(events, GOLDEN_MARKERS[name].seq);
      expect(state.comms.deliveryConfirmed).toBe("unavailable");
    }
  });

  it("marks the whole unattributable pool at risk, not just the arithmetic shortfall", () => {
    // 76 units left a 108-unit pool that backed 92 promises. Free stock went
    // first, so exactly 60 promised units lost their backing. All 92 are at
    // risk because nothing records which 32 guests are still covered, and
    // saying otherwise would invent an allocation the system never made.
    expect(IMPAIRMENT_REASONING.arithmeticShortfall).toBe(60);
    expect(IMPAIRMENT_REASONING.promisesMarkedAtRisk).toBe(LOT_Q_PROMISES);
    expect(IMPAIRMENT_REASONING.promisesMarkedAtRisk).toBeGreaterThan(
      IMPAIRMENT_REASONING.arithmeticShortfall,
    );

    const crisis = markerState(events, GOLDEN_MARKERS.crisis.seq);
    expect(crisis.atRiskCount).toBe(92);
    expect(crisis.atRisk).toContain("CR-0249");
    expect(crisis.atRisk).toContain("CR-0340");
    expect(crisis.atRisk).not.toContain("CR-0248");
  });

  it("publishes a forecast band that is wider than, and separate from, the firm frontier", () => {
    const crisis = markerState(events, GOLDEN_MARKERS.crisis.seq);
    expect(FORECAST_BASIS_455.lowThrough).toBe("CR-0292");
    expect(FORECAST_BASIS_455.centralThrough).toBe("CR-0310");
    expect(FORECAST_BASIS_455.highThrough).toBe("CR-0318");
    expect(FORECAST_BASIS_455.provenance).toBe("ESTIMATE");
    // The forecast may model stock that has not arrived. The firm frontier may
    // not, so it stays well below every figure in the band.
    expect(crisis.contiguousFirmThrough).toBe("CR-0248");
  });

  it("emits exactly one PromiseIssued per promise and never rewrites one", () => {
    const issued = events.filter((event) => event.type === "PromiseIssued");
    const impaired = events.filter((event) => event.type === "PromiseBackingImpaired");
    expect(issued).toHaveLength(340);
    expect(impaired).toHaveLength(92);
    const codes = new Set(issued.map((event) => String(event.payload["credentialCode"])));
    expect(codes.size).toBe(340);
  });
});
