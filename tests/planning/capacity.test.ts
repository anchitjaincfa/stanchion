/**
 * Capacity comes from the ONE selected method. These tests exist to make that
 * a property of the build rather than a comment.
 *
 * Imports are relative on purpose: there is no vitest config in this repo (the
 * root config files are frozen), so the `@/` path alias is not available to the
 * test runner.
 */
import { describe, expect, it } from "vitest";
import type { ZoneSpec } from "../../src/contracts/commands";
import { isMeasured } from "../../src/kernel/ports/provenance";
import {
  CAPACITY_METHOD_IDS,
  computeSegmentCapacity,
  methodPresentation,
} from "../../src/features/planning/capacity";
import { SQ_FT_PER_SQ_M } from "../../src/features/planning/units";

const BASE: ZoneSpec = {
  id: "z-test",
  label: "Test segment",
  type: "switchback",
  areaSqFt: 2400,
  lengthFt: 420,
  capacityMethod: "fruin_sq_ft_per_person",
  capacityParam: 7,
  requiresAttendant: true,
  downstream: ["z-entry"],
};

function value(spec: ZoneSpec): number {
  const result = computeSegmentCapacity(spec);
  if (!isMeasured(result.capacity)) throw new Error("expected a measured capacity");
  return result.capacity.value;
}

describe("capacity uses exactly one method", () => {
  it("computes Fruin as floor(area / sq ft per person)", () => {
    expect(value({ ...BASE, capacityMethod: "fruin_sq_ft_per_person", capacityParam: 7 })).toBe(
      Math.floor(2400 / 7),
    );
  });

  it("computes NFPA as floor(net area / occupant load factor)", () => {
    expect(value({ ...BASE, capacityMethod: "nfpa_occupant_load", capacityParam: 7 })).toBe(
      Math.floor(2400 / 7),
    );
  });

  it("computes Still by converting square feet to square metres first", () => {
    expect(value({ ...BASE, capacityMethod: "still_persons_per_sq_m", capacityParam: 2 })).toBe(
      Math.floor((2400 / SQ_FT_PER_SQ_M) * 2),
    );
  });

  it("never averages or blends the three methods", () => {
    const fruin = value({ ...BASE, capacityMethod: "fruin_sq_ft_per_person", capacityParam: 7 });
    const nfpa = value({ ...BASE, capacityMethod: "nfpa_occupant_load", capacityParam: 15 });
    const still = value({ ...BASE, capacityMethod: "still_persons_per_sq_m", capacityParam: 4 });

    // The three answer different questions, so they disagree. That is the point.
    expect(new Set([fruin, nfpa, still]).size).toBe(3);

    const mean = (fruin + nfpa + still) / 3;
    for (const method of CAPACITY_METHOD_IDS) {
      const param = method === "still_persons_per_sq_m" ? 4 : method === "nfpa_occupant_load" ? 15 : 7;
      const selected = value({ ...BASE, capacityMethod: method, capacityParam: param });
      expect(selected).not.toBe(Math.round(mean));
      expect([fruin, nfpa, still]).toContain(selected);
    }
  });

  it("names the selected method and its formula on the result", () => {
    const result = computeSegmentCapacity({ ...BASE, capacityMethod: "still_persons_per_sq_m", capacityParam: 2 });
    expect(result.method).toBe("still_persons_per_sq_m");
    expect(result.methodLabel).toBe(methodPresentation("still_persons_per_sq_m").label);
    if (!isMeasured(result.capacity)) throw new Error("expected measured");
    expect(result.capacity.provenance).toBe("DERIVED");
    expect(result.capacity.formula).toContain("persons_per_sq_m");
    expect(result.capacity.caveat).toContain("never averages");
  });

  it("resolves the selected value to a published band where one exists", () => {
    const result = computeSegmentCapacity({ ...BASE, capacityMethod: "fruin_sq_ft_per_person", capacityParam: 7 });
    expect(result.exactBand).not.toBeNull();
    expect(result.exactBand?.label).toContain("shuffling");
  });
});

describe("a missing dimension is unavailable, never zero", () => {
  it("returns unavailable when the usable area is absent", () => {
    const result = computeSegmentCapacity({ ...BASE, areaSqFt: Number.NaN });
    expect(isMeasured(result.capacity)).toBe(false);
    if (isMeasured(result.capacity)) throw new Error("unreachable");
    expect(result.capacity.reason).toBe("insufficient_data");
    expect(result.capacity.note).toContain("not zero");
  });

  it("returns unavailable when no capacity parameter was selected", () => {
    const result = computeSegmentCapacity({ ...BASE, capacityParam: Number.NaN });
    expect(isMeasured(result.capacity)).toBe(false);
  });

  it("does not substitute zero for a missing area", () => {
    const result = computeSegmentCapacity({ ...BASE, areaSqFt: 0 });
    expect(isMeasured(result.capacity)).toBe(false);
  });
});
