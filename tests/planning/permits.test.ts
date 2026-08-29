/**
 * Permits are a checklist with dates and sources attached. Anything research
 * could not verify renders as UNVERIFIED, never as law.
 */
import { describe, expect, it } from "vitest";
import { isMeasured } from "../../src/kernel/ports/provenance";
import {
  COMPLIANCE_ITEMS,
  GUARD_LICENSING_ITEMS,
  PERMIT_CITIES,
  permitItemsForCity,
} from "../../src/features/planning/permits";
import { REFERENCE_VERIFIED_AS_OF } from "../../src/features/planning/reference";

const ALL_ITEMS = PERMIT_CITIES.flatMap((c) => permitItemsForCity(c.id));

describe("every permit entry is attributable", () => {
  it("covers the four seeded cities", () => {
    expect(PERMIT_CITIES.map((c) => c.id).sort()).toEqual(["chicago", "la", "miami", "nyc"]);
    for (const city of PERMIT_CITIES) {
      expect(permitItemsForCity(city.id).length).toBeGreaterThan(0);
    }
  });

  it("carries a city, an authority, a source and a verification date on every item", () => {
    expect(ALL_ITEMS.length).toBeGreaterThan(30);
    for (const item of ALL_ITEMS) {
      expect(item.cityId.length).toBeGreaterThan(0);
      expect(item.cityLabel.length).toBeGreaterThan(0);
      expect(item.authority.length).toBeGreaterThan(0);
      expect(item.source.length).toBeGreaterThan(0);
      expect(item.verifiedAsOf).toBe(REFERENCE_VERIFIED_AS_OF);
      expect(item.confirmation).toContain("confirm with the authority");
      expect(item.confirmation).toContain(REFERENCE_VERIFIED_AS_OF);
    }
  });

  it("returns nothing for a city that is not seeded, rather than guessing", () => {
    expect(permitItemsForCity("austin")).toEqual([]);
  });
});

describe("unverified figures never render as fact", () => {
  function find(cityId: string, suffix: string) {
    const item = permitItemsForCity(cityId).find((i) => i.id === cityId + ":" + suffix);
    if (item === undefined) throw new Error("missing item " + cityId + ":" + suffix);
    return item;
  }

  it("marks the LA sidewalk occupancy fee UNVERIFIED", () => {
    const item = find("la", "sidewalk-fee");
    if (!isMeasured(item.figure)) throw new Error("expected a measured figure");
    expect(item.figure.provenance).toBe("UNVERIFIED");
    expect(item.figure.value.kind).toBe("text");
    expect(item.figure.caveat).toContain("Request a written quote");
  });

  it("marks the Miami application fee UNVERIFIED because the formula is not published", () => {
    const item = find("miami", "application-fee");
    if (!isMeasured(item.figure)) throw new Error("expected a measured figure");
    expect(item.figure.provenance).toBe("UNVERIFIED");
    expect(item.figure.caveat).toContain("do not budget from a guess");
  });

  it("debunks the NYPD attendee-threshold myth instead of repeating it", () => {
    const item = find("nyc", "police-threshold");
    if (!isMeasured(item.figure)) throw new Error("expected a measured figure");
    expect(item.figure.provenance).toBe("UNVERIFIED");
    expect(item.figure.caveat).toContain("74 people");
    expect(item.figure.caveat).toContain("not a real NYC rule");
  });

  it("keeps verified statutory figures tagged STATUTE", () => {
    const nycFee = find("nyc", "application-fee");
    if (!isMeasured(nycFee.figure)) throw new Error("expected a measured figure");
    expect(nycFee.figure.provenance).toBe("STATUTE");
    expect(nycFee.figure.value).toEqual({ kind: "usd", amount: 25 });
  });
});

describe("compliance reference", () => {
  it("tags Cal/OSHA as binding and the federal heat rule as proposed", () => {
    const ca = COMPLIANCE_ITEMS.find((c) => c.id === "heat-ca");
    const federal = COMPLIANCE_ITEMS.find((c) => c.id === "heat-federal");
    expect(ca?.provenance).toBe("STATUTE");
    expect(federal?.provenance).toBe("PROPOSED");
    expect(federal?.body).toContain("NOT binding");
  });

  it("keeps the 36 inch queue width as industry practice, not statute", () => {
    const ada = COMPLIANCE_ITEMS.find((c) => c.id === "ada-queue-width");
    expect(ada?.provenance).toBe("INDUSTRY-PRACTICE");
    expect(ada?.title).toContain("not statute");
    if (ada === undefined || ada.figure === null || !isMeasured(ada.figure)) {
      throw new Error("expected a measured ADA figure");
    }
    expect(ada.figure.caveat).toContain("NOT verified as ADA Standards text");
  });

  it("carries a verification date on every compliance item", () => {
    for (const item of COMPLIANCE_ITEMS) {
      expect(item.verifiedAsOf.length).toBeGreaterThan(0);
      expect(item.source.length).toBeGreaterThan(0);
    }
  });
});

describe("guard licensing", () => {
  it("keeps NY and CA verified and IL and FL unverified", () => {
    const byState: Record<string, string> = {};
    for (const g of GUARD_LICENSING_ITEMS) {
      if (!isMeasured(g.figure)) throw new Error("expected a measured figure");
      byState[g.state] = g.figure.provenance;
    }
    expect(byState.NY).toBe("STATUTE");
    expect(byState.CA).toBe("STATUTE");
    expect(byState.IL).toBe("UNVERIFIED");
    expect(byState.FL).toBe("UNVERIFIED");
  });

  it("tells the operator not to staff against an unverified line", () => {
    for (const g of GUARD_LICENSING_ITEMS) {
      if (!isMeasured(g.figure)) throw new Error("expected a measured figure");
      if (g.figure.provenance === "UNVERIFIED") {
        expect(g.figure.caveat).toContain("Do not staff against this line");
      }
    }
  });
});
