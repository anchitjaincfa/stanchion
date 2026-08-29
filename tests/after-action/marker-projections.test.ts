/**
 * The four named markers must reproduce the four states the demo narrates.
 *
 * If these drift, the story the product tells stops matching the evidence it
 * shows, which is the one failure this workstream cannot survive.
 */
import { describe, expect, it } from "vitest";
import { goldenClientAsOf, goldenConsoleAsOf } from "../../src/features/after-action/fixture/timeline";
import { isMeasured } from "../../src/kernel/ports/provenance";

describe("358 — open baseline", () => {
  const state = goldenConsoleAsOf(358);

  it("is open, with every issued credential contiguously backed", () => {
    expect(state.phase).toBe("open");
    expect(state.ledger.contiguousFirmThrough).toBe("CR-0340");
    expect(state.ledger.atRiskCount).toBe(0);
    expect(state.ledger.firmExceptions).toEqual([]);
    expect(state.ledger.cutoffThrough).toBeNull();
  });

  it("has the full buffer on the floor and nothing withdrawn", () => {
    expect(state.inventory.byState.withdrawn).toBe(0);
    expect(state.inventory.byState.saleable).toBe(106);
    expect(state.inventory.byState.reserved).toBe(280);
    expect(state.inventory.uncertain).toBe(false);
  });

  it("has no incident, no failure and no required action", () => {
    expect(state.incidents).toHaveLength(0);
    expect(state.comms.failed).toBe(0);
    expect(state.requiredActions).toHaveLength(0);
  });

  it("already knows the headcount and the wait shape", () => {
    expect(isMeasured(state.checkedIn) ? state.checkedIn.value : null).toBe(684);
    expect(isMeasured(state.waitMinutes)).toBe(true);
  });
});

describe("455 — inventory crisis", () => {
  const state = goldenConsoleAsOf(455);

  it("has lost the buffer that backed the tail of the line", () => {
    expect(state.inventory.byState.withdrawn).toBe(76);
    expect(state.inventory.byState.saleable).toBe(30);
    expect(state.inventory.uncertain).toBe(true);
    expect(state.inventory.uncertaintyReasons.length).toBeGreaterThan(0);
  });

  it("has moved the firm frontier back and put 92 promises at risk", () => {
    expect(state.ledger.contiguousFirmThrough).toBe("CR-0248");
    expect(state.ledger.atRiskCount).toBe(92);
    expect(state.ledger.atRisk[0]).toBe("CR-0249");
    expect(state.ledger.atRisk[state.ledger.atRisk.length - 1]).toBe("CR-0340");
  });

  it("has raised the cutoff decision but not yet taken it", () => {
    const cutoffAction = state.requiredActions.find((a) => a.kind === "APPROVE_CUTOFF");
    expect(cutoffAction).toBeDefined();
    expect(cutoffAction === undefined ? null : cutoffAction.resolvedAtSeq).toBeNull();
    expect(state.ledger.cutoffThrough).toBeNull();
    expect(state.ledger.cutoffApprovedBy).toBeNull();
  });

  it("still has the incident open", () => {
    expect(state.incidents).toHaveLength(1);
    expect(state.incidents[0].open).toBe(true);
    expect(state.incidents[0].severity).toBe("S3");
  });
});

describe("471 — response executed", () => {
  const state = goldenConsoleAsOf(471);

  it("has a cutoff approved by a named authority", () => {
    expect(state.ledger.cutoffThrough).toBe("CR-0248");
    expect(state.ledger.cutoffApprovedBy).toBe("Maya Chen");
    expect(state.ledger.cutoffAuthority).toBe("CUTOFF_APPROVER");
  });

  it("has closed the incident and resolved every required action", () => {
    expect(state.incidents[0].open).toBe(false);
    expect(state.requiredActions.every((a) => a.resolvedAtSeq !== null)).toBe(true);
    expect(state.inventory.uncertain).toBe(false);
  });

  it("kept the failed dispatch on the record even though the message got through by hand", () => {
    expect(state.comms.failed).toBe(1);
    expect(state.comms.manualAnnouncementsObserved).toBe(1);
    expect(state.comms.staffAcknowledgements).toBe(1);
    expect(isMeasured(state.comms.deliveryConfirmed)).toBe(false);
    const cutoffBroadcast = state.comms.broadcasts.find((b) => b.id === "B-CUTOFF");
    expect(cutoffBroadcast === undefined ? null : cutoffBroadcast.status).toBe("announced_manually");
    expect(
      cutoffBroadcast === undefined
        ? []
        : cutoffBroadcast.attempts.filter((a) => a.status === "failed").map((a) => a.seq),
    ).toEqual([459]);
  });

  it("is still open, because freezing the report is a later act", () => {
    expect(state.phase).toBe("open");
    expect(state.policyVersion).toBe(3);
    expect(state.stationScriptVersion).toBe(3);
  });
});

describe("473 — frozen proof", () => {
  const state = goldenConsoleAsOf(473);

  it("has moved the launch into the reported phase", () => {
    expect(state.phase).toBe("reported");
  });

  it("reports the same operational facts as the basis it was frozen at", () => {
    const basis = goldenConsoleAsOf(471);
    expect(state.ledger.cutoffThrough).toBe(basis.ledger.cutoffThrough);
    expect(state.ledger.atRiskCount).toBe(basis.ledger.atRiskCount);
    expect(state.inventory.byState).toEqual(basis.inventory.byState);
    expect(isMeasured(state.checkedIn) ? state.checkedIn.value : null).toBe(684);
  });
});

describe("the same markers seen by the brand", () => {
  it("show the crisis without exposing the operator's ledger internals", () => {
    const before = goldenClientAsOf(358);
    const after = goldenClientAsOf(471);
    expect(before.unitsWithdrawn).toBe(0);
    expect(after.unitsWithdrawn).toBe(76);
    expect(after.cutoffThrough).toBe("CR-0248");
    expect(after.cutoffApprovedBy).toBe("Maya Chen");
    expect(after.incidentCounts.S3).toBe(1);
    expect(after.openIncidents).toBe(0);
    expect(Object.keys(after)).not.toContain("ledger");
    expect(Object.keys(after)).not.toContain("zones");
    expect(Object.keys(after)).not.toContain("staffing");
    expect(Object.keys(after)).not.toContain("readiness");
  });
});
