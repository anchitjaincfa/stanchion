/**
 * One immutable version, three renderings, one source.
 */
import { describe, expect, it } from "vitest";
import {
  buildPolicySpec,
  deriveClauses,
  draftFromSpec,
  gracePeriodMetric,
  perPersonLimitMetric,
  policyHeadline,
  renderingDivergence,
} from "../../src/features/planning/policy";
import { isMeasured } from "../../src/kernel/ports/provenance";
import { DEMO_POLICY_SPEC, DEMO_PUBLISHED_POLICY } from "../../src/features/planning/seed";

describe("three renderings from one clause list", () => {
  it("produces one line per clause in each register", () => {
    const clauses = deriveClauses(draftFromSpec(DEMO_POLICY_SPEC));
    expect(DEMO_POLICY_SPEC.publicRules).toHaveLength(clauses.length);
    expect(DEMO_POLICY_SPEC.signageLines).toHaveLength(clauses.length);
    expect(DEMO_POLICY_SPEC.staffScript).toHaveLength(clauses.length);
  });

  it("keeps the seeded spec in agreement with its own derivation", () => {
    expect(renderingDivergence(DEMO_POLICY_SPEC)).toEqual([]);
  });

  it("detects a register that was edited in isolation", () => {
    const tampered = {
      ...DEMO_POLICY_SPEC,
      signageLines: DEMO_POLICY_SPEC.signageLines.map((line, i) => (i === 0 ? "LIMIT 2 PER PERSON" : line)),
    };
    const divergence = renderingDivergence(tampered);
    expect(divergence).toHaveLength(1);
    expect(divergence[0].register).toBe("signageLines");
    expect(divergence[0].stored).toBe("LIMIT 2 PER PERSON");
  });

  it("re-derives all three registers when a structured field changes", () => {
    const draft = draftFromSpec(DEMO_POLICY_SPEC);
    const next = buildPolicySpec({ ...draft, version: draft.version + 1, supersedes: draft.version, perPersonLimit: 2 });
    expect(next.publicRules[0]).toContain("2 items");
    expect(next.signageLines[0]).toContain("LIMIT 2");
    expect(next.staffScript[0]).toContain("2 items");
    expect(renderingDivergence(next)).toEqual([]);
  });

  it("carries the promise-language clause in every register", () => {
    const clauses = deriveClauses(draftFromSpec(DEMO_POLICY_SPEC));
    const position = clauses.find((c) => c.id === "position");
    expect(position).toBeDefined();
    expect(position?.publicText).toContain("forecast, not a guarantee");
    expect(position?.signageText).toContain("NOT A GUARANTEE");
    expect(position?.scriptText).toContain("forecast, not a promise");
  });

  it("cites Cal/OSHA as the source of the heat tiers rather than the proposed federal rule", () => {
    const clauses = deriveClauses(draftFromSpec(DEMO_POLICY_SPEC));
    const weather = clauses.find((c) => c.id === "weather");
    expect(weather?.note).toContain("Cal/OSHA");
    expect(weather?.note).toContain("PROPOSED");
    expect(weather?.note).toContain("not binding");
  });
});

describe("version metadata", () => {
  it("names what it supersedes", () => {
    expect(DEMO_POLICY_SPEC.supersedes).toBe(2);
    expect(policyHeadline(DEMO_PUBLISHED_POLICY)).toContain("supersedes version 2");
  });

  it("records an approver holding the policy-publisher authority", () => {
    expect(DEMO_PUBLISHED_POLICY.authority).toBe("POLICY_PUBLISHER");
    expect(DEMO_PUBLISHED_POLICY.approver.length).toBeGreaterThan(0);
  });

  it("tags the published figures as recorded rather than as law", () => {
    const limit = perPersonLimitMetric(DEMO_POLICY_SPEC);
    const grace = gracePeriodMetric(DEMO_POLICY_SPEC);
    if (!isMeasured(limit) || !isMeasured(grace)) throw new Error("expected measured");
    expect(limit.provenance).toBe("OBSERVED");
    expect(grace.provenance).toBe("OBSERVED");
    expect(limit.caveat).toContain("not a legal maximum");
  });
});
