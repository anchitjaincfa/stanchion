/**
 * The line-cut calculator.
 *
 * The cases that matter are the two constraints binding independently, and the
 * refusal to count a party that already holds a firm promise as somebody whose
 * status the cutoff changes.
 *
 * Imports are relative on purpose: there is no vitest config in this repository
 * and the `@/` path alias is a tsconfig/Next concern, not a vitest one.
 */
import { describe, expect, it } from "vitest";
import { computeCutoff, computePeopleCapacity, type QueuePosition } from "../../src/features/live-ops/lib/cutoff";
import { credentialCode } from "../../src/features/live-ops/lib/credential";

function positions(count: number, options?: { firmFrom?: number; partySize?: number }): QueuePosition[] {
  const size = options?.partySize ?? 1;
  const firmFrom = options?.firmFrom ?? Number.POSITIVE_INFINITY;
  const rows: QueuePosition[] = [];
  for (let i = 0; i < count; i += 1) {
    rows.push({
      credentialCode: credentialCode("CR", i + 1),
      partySize: size,
      holdsFirmPromise: i >= firmFrom,
      active: true,
    });
  }
  return rows;
}

describe("computePeopleCapacity", () => {
  it("floors the product of the bottleneck rate and the service window", () => {
    expect(computePeopleCapacity(2.75, 60)).toBe(165);
  });

  it("returns zero rather than a negative capacity once the window has closed", () => {
    expect(computePeopleCapacity(2.75, -5)).toBe(0);
    expect(computePeopleCapacity(0, 60)).toBe(0);
  });
});

describe("computeCutoff", () => {
  it("cuts where inventory binds", () => {
    const result = computeCutoff({
      positions: positions(10),
      unitsAvailableForNewPromises: 4,
      bottleneckPeoplePerMinute: 2,
      serviceMinutes: 10,
      perPersonLimit: 1,
      basisSeq: 455,
    });

    expect(result.servedThrough).toBe("CR-0004");
    expect(result.bindingConstraint).toBe("inventory");
    expect(result.unitsCommitted).toBe(4);
    expect(result.peopleCapacity).toBe(20);
    expect(result.affectedPartyCount).toBe(6);
    expect(result.affectedBandLabel).toBe("CR-0005 – CR-0010");
    expect(result.basisSeq).toBe(455);
  });

  it("cuts where throughput binds, without ever multiplying units by rate", () => {
    const result = computeCutoff({
      positions: positions(10),
      unitsAvailableForNewPromises: 100,
      bottleneckPeoplePerMinute: 1,
      serviceMinutes: 3,
      perPersonLimit: 1,
      basisSeq: 12,
    });

    expect(result.servedThrough).toBe("CR-0003");
    expect(result.bindingConstraint).toBe("throughput");
    expect(result.peopleCommitted).toBe(3);
    expect(result.unitsCommitted).toBe(3);
  });

  it("reports both when the two constraints run out at the same position", () => {
    const result = computeCutoff({
      positions: positions(10),
      unitsAvailableForNewPromises: 3,
      bottleneckPeoplePerMinute: 1,
      serviceMinutes: 3,
      perPersonLimit: 1,
      basisSeq: 1,
    });
    expect(result.bindingConstraint).toBe("both");
    expect(result.servedThrough).toBe("CR-0003");
  });

  it("never counts a party that already holds a firm promise as a status change", () => {
    const result = computeCutoff({
      positions: positions(6, { firmFrom: 4 }),
      unitsAvailableForNewPromises: 2,
      bottleneckPeoplePerMinute: 100,
      serviceMinutes: 100,
      perPersonLimit: 1,
      basisSeq: 7,
    });

    expect(result.servedThrough).toBe("CR-0002");
    expect(result.affectedPartyCount).toBe(4);
    expect(result.promisedBeyondCutoff).toEqual(["CR-0005", "CR-0006"]);
    // Four parties fall beyond the cut, but two of them hold promises the
    // cutoff does not touch, so only two change status.
    expect(result.statusChangePartyCount).toBe(2);
    expect(result.statusChangeGuestCount).toBe(2);
  });

  it("charges a firm-promise holder no new units, because its units are already reserved", () => {
    const allPromised = computeCutoff({
      positions: positions(5, { firmFrom: 0 }),
      unitsAvailableForNewPromises: 0,
      bottleneckPeoplePerMinute: 100,
      serviceMinutes: 100,
      perPersonLimit: 1,
      basisSeq: 1,
    });
    expect(allPromised.servedThrough).toBe("CR-0005");
    expect(allPromised.unitsCommitted).toBe(0);
    expect(allPromised.bindingConstraint).toBe("none");
  });

  it("caps a party's unit draw at the per-person limit", () => {
    const result = computeCutoff({
      positions: positions(4, { partySize: 5 }),
      unitsAvailableForNewPromises: 4,
      bottleneckPeoplePerMinute: 100,
      serviceMinutes: 100,
      perPersonLimit: 2,
      basisSeq: 1,
    });
    // Two parties draw two units each; the third would need a fifth unit.
    expect(result.servedThrough).toBe("CR-0002");
    expect(result.unitsCommitted).toBe(4);
    expect(result.affectedGuestCount).toBe(10);
  });

  it("serves nobody rather than inventing a frontier when nothing fits", () => {
    const result = computeCutoff({
      positions: positions(3),
      unitsAvailableForNewPromises: 0,
      bottleneckPeoplePerMinute: 5,
      serviceMinutes: 5,
      perPersonLimit: 1,
      basisSeq: 1,
    });
    expect(result.servedThrough).toBeNull();
    expect(result.servedThroughIndex).toBe(-1);
    expect(result.affectedPartyCount).toBe(3);
  });

  it("ignores inactive parties without shifting anyone else's position", () => {
    const rows = positions(4);
    rows[1] = { ...rows[1], active: false };
    const result = computeCutoff({
      positions: rows,
      unitsAvailableForNewPromises: 2,
      bottleneckPeoplePerMinute: 100,
      serviceMinutes: 100,
      perPersonLimit: 1,
      basisSeq: 1,
    });
    // CR-0002 is inactive, so CR-0001 and CR-0003 take the two units.
    expect(result.servedThrough).toBe("CR-0003");
    expect(result.affectedCodes).toEqual(["CR-0004"]);
  });
});
