/**
 * The claims register resolves a claim against the state that governed the
 * party, not against the end of the stream.
 *
 * That is the whole difference between a defensible answer and hindsight.
 */
import { describe, expect, it } from "vitest";
import {
  ALLOWED_TRANSITIONS,
  DEMO_CLAIMS,
  canTransition,
  currentStatus,
  isTerminal,
  resolveClaimContext,
  resolveLedgerPosition,
} from "../../src/features/after-action/claims-model";
import type { ClaimStatus } from "../../src/features/after-action/claims-model";
import { goldenConsoleAsOf } from "../../src/features/after-action/fixture/timeline";
import { isMeasured } from "../../src/kernel/ports/provenance";

describe("ledger position is stated in the ledger's own vocabulary", () => {
  const atCrisis = goldenConsoleAsOf(455);
  const afterCutoff = goldenConsoleAsOf(471);

  it("separates firm, at risk, beyond cutoff and forecast-only", () => {
    expect(resolveLedgerPosition("CR-0100", atCrisis)).toBe("inside_contiguous_firm");
    expect(resolveLedgerPosition("CR-0291", atCrisis)).toBe("at_risk");
    // After the cutoff, the same credential is beyond an approved cutoff, which
    // is a different and stronger statement than "at risk".
    expect(resolveLedgerPosition("CR-0291", afterCutoff)).toBe("beyond_cutoff");
    expect(resolveLedgerPosition(null, afterCutoff)).toBe("unknown");
  });

  it("puts everybody inside the frontier before the withdrawal", () => {
    const baseline = goldenConsoleAsOf(358);
    expect(resolveLedgerPosition("CR-0340", baseline)).toBe("inside_contiguous_firm");
    expect(baseline.ledger.atRisk).toEqual([]);
  });
});

describe("a claim is resolved at the sequence it was opened at", () => {
  it("uses the policy version that was in force then, not the latest one", () => {
    const claim = DEMO_CLAIMS[2]; // CLM-003, opened at 471
    const context = resolveClaimContext(claim, goldenConsoleAsOf(claim.openedAtSeq));
    expect(context.basisSeq).toBe(471);
    expect(isMeasured(context.policyVersion)).toBe(true);
    if (isMeasured(context.policyVersion)) expect(context.policyVersion.value).toBe(3);
    expect(context.cutoffThrough).toBe("CR-0248");
    expect(context.cutoffApprovedBy).toBe("Maya Chen");
    expect(context.ledgerPosition).toBe("beyond_cutoff");
  });

  it("links an injury claim to the incident that covered its sequence", () => {
    const claim = DEMO_CLAIMS[1]; // CLM-002, points at sequence 441
    const context = resolveClaimContext(claim, goldenConsoleAsOf(claim.openedAtSeq));
    expect(context.relatedIncidentIds).toContain("INC-001");
    expect(context.staffActions.length).toBeGreaterThan(0);
    const seqs = context.staffActions.map((a) => a.seq);
    expect(seqs).toEqual(seqs.slice().sort((a, b) => a - b));
  });

  it("never claims a party received a message", () => {
    for (const claim of DEMO_CLAIMS) {
      const context = resolveClaimContext(claim, goldenConsoleAsOf(claim.openedAtSeq));
      expect(context.reachabilityCaveat).toContain("not evidence");
    }
  });

  it("orders everything it shows by recorded sequence", () => {
    const claim = DEMO_CLAIMS[3];
    const context = resolveClaimContext(claim, goldenConsoleAsOf(claim.openedAtSeq));
    const told = context.toldTheParty.map((t) => t.seq);
    expect(told).toEqual(told.slice().sort((a, b) => a - b));
  });
});

describe("status is durable and append-only", () => {
  it("reads the current status off the last history entry", () => {
    for (const claim of DEMO_CLAIMS) {
      expect(currentStatus(claim)).toBe(claim.history[claim.history.length - 1].status);
      const seqs = claim.history.map((h) => h.seq);
      expect(seqs).toEqual(seqs.slice().sort((a, b) => a - b));
      // Every entry names who took the position and why.
      for (const entry of claim.history) {
        expect(entry.actor).not.toBe("");
        expect(entry.note).not.toBe("");
      }
    }
  });

  it("only reopens a closed claim through an explicit transition", () => {
    expect(isTerminal("resolved_no_action")).toBe(true);
    expect(canTransition("resolved_no_action", "open")).toBe(true);
    expect(canTransition("resolved_no_action", "referred_to_insurer")).toBe(false);
    expect(canTransition("open", "resolved_remedy_offered")).toBe(false);
  });

  it("defines a transition list for every status", () => {
    const statuses = Object.keys(ALLOWED_TRANSITIONS) as ClaimStatus[];
    expect(statuses.length).toBeGreaterThan(5);
    for (const status of statuses) {
      expect(Array.isArray(ALLOWED_TRANSITIONS[status])).toBe(true);
    }
  });
});
