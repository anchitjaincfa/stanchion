/**
 * The NFPA crowd-manager requirement and the security guidance range must never
 * be mistaken for each other.
 *
 * One is a standard that produces a required number. The other is vendor
 * practice that produces a range and a prompt for a named human. If these two
 * ever converge on the same shape and the same tag, the product is telling an
 * operator that a blog post is the fire code.
 */
import { describe, expect, it } from "vitest";
import {
  CROWD_MANAGER_ASSEMBLY_FLOOR,
  crowdManagerCount,
  crowdManagerRequirement,
  securityGuidanceRange,
} from "../../src/features/workforce/staffing";
import {
  CROWD_MANAGER_REQUIREMENT,
  NORMALISED_SECURITY_BANDS,
  SECURITY_GUIDANCE,
  hourlyBand,
  isSafetyRole,
  roleRef,
  securityGuidanceSpanLabel,
} from "../../src/features/workforce/reference";
import { measured, unavailable } from "../../src/kernel/ports/provenance";

describe("NFPA crowd managers", () => {
  it("applies one manager per 250 occupants once the load exceeds 250", () => {
    expect(CROWD_MANAGER_REQUIREMENT.ratio.perOccupants).toBe(250);
    expect(crowdManagerCount(250)).toBe(1);
    expect(crowdManagerCount(251)).toBe(2);
    expect(crowdManagerCount(500)).toBe(2);
    expect(crowdManagerCount(501)).toBe(3);
    expect(crowdManagerCount(520)).toBe(3);
  });

  it("keeps a floor of one for an indoor assembly of fifty or more", () => {
    expect(CROWD_MANAGER_ASSEMBLY_FLOOR).toBe(50);
    expect(crowdManagerCount(49)).toBe(0);
    expect(crowdManagerCount(50)).toBe(1);
    expect(crowdManagerCount(120)).toBe(1);
  });

  it("is tagged as a STANDARD and cites its section", () => {
    const metric = crowdManagerRequirement(measured(520, "ESTIMATE"));
    expect(metric.kind).toBe("measured");
    if (metric.kind !== "measured") return;
    expect(metric.value).toBe(3);
    expect(metric.provenance).toBe("STANDARD");
    expect(metric.source ?? "").toContain("NFPA");
    expect(metric.formula ?? "").toContain("250");
  });

  it("says so rather than guessing when no occupant load has been published", () => {
    const metric = crowdManagerRequirement(unavailable("not_measured"));
    expect(metric.kind).toBe("unavailable");
  });

  it("is a safety role, and a brand ambassador is not", () => {
    expect(isSafetyRole("crowd_manager")).toBe(true);
    expect(isSafetyRole("security")).toBe(true);
    expect(isSafetyRole("medic")).toBe(true);
    expect(isSafetyRole("brand_ambassador")).toBe(false);
    expect(roleRef("crowd_manager").description ?? "").toContain("NFPA");
  });
});

describe("security guidance", () => {
  it("is INDUSTRY-PRACTICE, never a statute or a standard", () => {
    expect(SECURITY_GUIDANCE.provenance).toBe("INDUSTRY-PRACTICE");
    expect(SECURITY_GUIDANCE.provenance).not.toBe(CROWD_MANAGER_REQUIREMENT.provenance);
    expect(SECURITY_GUIDANCE.requiresHumanSignOff).toBe(true);
    expect(SECURITY_GUIDANCE.caveat).toContain("NOT law");
  });

  it("yields a RANGE, not a headcount", () => {
    const metric = securityGuidanceRange("high", 400);
    expect(metric.kind).toBe("measured");
    if (metric.kind !== "measured") return;
    expect(metric.value.low).toBe(8);
    expect(metric.value.high).toBe(16);
    expect(metric.value.high).toBeGreaterThan(metric.value.low);
    expect(metric.provenance).toBe("INDUSTRY-PRACTICE");
    expect(metric.caveat ?? "").toContain("NOT law");
  });

  it("spans 1:100 at the light end to 1:10 at the heavy end", () => {
    expect(securityGuidanceSpanLabel()).toBe("1:100 to 1:10");
    const veryHigh = NORMALISED_SECURITY_BANDS.find((band) => band.risk === "very_high");
    expect(veryHigh?.attendeesPerGuardLight).toBe(20);
    expect(veryHigh?.attendeesPerGuardHeavy).toBe(10);
    const low = NORMALISED_SECURITY_BANDS.find((band) => band.risk === "low");
    expect(low?.attendeesPerGuardLight).toBe(100);
    expect(low?.attendeesPerGuardHeavy).toBe(100);
  });

  it("declines rather than guessing when no band has been chosen", () => {
    expect(securityGuidanceRange("catastrophic", 400).kind).toBe("unavailable");
    expect(securityGuidanceRange("high", 0).kind).toBe("unavailable");
  });

  it("stays a range even for a band quoted as a single ratio", () => {
    const metric = securityGuidanceRange("low", 400);
    if (metric.kind !== "measured") throw new Error("expected a measured range");
    expect(metric.value.low).toBe(4);
    expect(metric.value.high).toBe(4);
    expect(metric.caveat ?? "").toContain("sign off");
  });
});

describe("the two figures are structurally different things", () => {
  it("differ in provenance, in shape, and in what they claim", () => {
    const nfpa = crowdManagerRequirement(measured(520, "ESTIMATE"));
    const security = securityGuidanceRange("high", 400);
    if (nfpa.kind !== "measured" || security.kind !== "measured") {
      throw new Error("both should be measured for this fixture");
    }
    expect(nfpa.provenance).toBe("STANDARD");
    expect(security.provenance).toBe("INDUSTRY-PRACTICE");
    expect(typeof nfpa.value).toBe("number");
    expect(typeof security.value).toBe("object");
    expect(nfpa.caveat ?? "").toContain("legally distinct");
    expect(security.caveat ?? "").toContain("range");
  });
});

describe("day-rate bands", () => {
  it("prices safety-specialised roles above general crew and adds the lead premium", () => {
    expect(hourlyBand("security").low).toBe(50);
    expect(hourlyBand("brand_ambassador").low).toBe(25);
    expect(hourlyBand("line_captain").low).toBeCloseTo(31.25, 5);
    expect(hourlyBand("line_captain").high).toBeCloseTo(75, 5);
  });
});
