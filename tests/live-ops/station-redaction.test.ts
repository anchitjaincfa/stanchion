/**
 * The station payload must contain no operator-only field.
 *
 * Redaction itself is server-side; this is the tripwire that makes an audience
 * mix-up fail loudly rather than appear on a phone held next to a guest.
 */
import { describe, expect, it } from "vitest";
import {
  STATION_ALLOWED_TOP_LEVEL,
  inspectStationPayload,
} from "../../src/features/live-ops/lib/station-redaction";

const cleanStation = {
  launchId: "cinder-rook-la",
  throughSeq: 471,
  projectorVersion: 1,
  station: "ENTRY-1",
  zoneState: "hold",
  script: ["We are holding entry while the front of the line clears.", "We cannot give an exact wait."],
  scriptVersion: 2,
  acknowledged: false,
  cutoffThrough: "CR-0264",
  unitsRemainingLabel: "a limited number remain",
  openActions: [
    { kind: "HOLD_ENTRY", raisedAtSeq: 455, resolvedAtSeq: null, label: "Hold entry", detail: "" },
  ],
};

describe("inspectStationPayload", () => {
  it("passes a well-formed station projection", () => {
    const report = inspectStationPayload(cleanStation);
    expect(report.clean).toBe(true);
    expect(report.forbidden).toEqual([]);
    expect(report.unexpectedTopLevel).toEqual([]);
  });

  it("covers exactly the StationProjection keys", () => {
    expect([...Object.keys(cleanStation)].sort()).toEqual([...STATION_ALLOWED_TOP_LEVEL].sort());
  });

  it("catches the promise ledger", () => {
    const report = inspectStationPayload({ ...cleanStation, ledger: { contiguousFirmThrough: "CR-0264" } });
    expect(report.clean).toBe(false);
    expect(report.forbidden).toContain("ledger");
  });

  it("catches inventory and commercial figures", () => {
    const report = inspectStationPayload({ ...cleanStation, unitsRemaining: 44, inventory: { byState: {} } });
    expect(report.forbidden).toContain("unitsRemaining");
    expect(report.forbidden).toContain("inventory");
  });

  it("keeps the units LABEL, which is not a figure", () => {
    // unitsRemainingLabel must survive; only the numeric field is forbidden.
    expect(inspectStationPayload(cleanStation).forbidden).not.toContain("unitsRemainingLabel");
  });

  it("catches client and brand identity", () => {
    const report = inspectStationPayload({ ...cleanStation, brand: "Cinder", clientId: "acme" });
    expect(report.forbidden).toContain("brand");
    expect(report.forbidden).toContain("clientId");
  });

  it("catches a leak nested inside an allowed field", () => {
    const report = inspectStationPayload({
      ...cleanStation,
      openActions: [
        {
          kind: "HOLD_ENTRY",
          raisedAtSeq: 455,
          resolvedAtSeq: null,
          label: "Hold entry",
          detail: "",
          payload: { blockId: "CR-A" },
        },
      ],
    });
    expect(report.clean).toBe(false);
    expect(report.forbidden).toContain("openActions[0].payload");
    expect(report.forbidden).toContain("openActions[0].payload.blockId");
  });

  it("catches credential internals and personal data", () => {
    const report = inspectStationPayload({ ...cleanStation, accessibleLane: true, phone: "555" });
    expect(report.forbidden).toContain("accessibleLane");
    expect(report.forbidden).toContain("phone");
  });

  it("flags an unexpected top-level key even when it is not on the forbidden list", () => {
    const report = inspectStationPayload({ ...cleanStation, operatorNote: "hold the gate" });
    expect(report.clean).toBe(false);
    expect(report.unexpectedTopLevel).toContain("operatorNote");
  });

  it("refuses anything that is not an object", () => {
    expect(inspectStationPayload(null).clean).toBe(false);
    expect(inspectStationPayload([cleanStation]).clean).toBe(false);
  });
});
