/**
 * Counter corrections.
 *
 * The whole point of the record is that the prior value, the actor who recorded
 * it and the reason survive the correction. A headcount that can be silently
 * rewritten is not evidence of anything.
 */
import { describe, expect, it } from "vitest";
import {
  buildCounterCorrection,
  netCounts,
  type CounterEntry,
} from "../../src/features/live-ops/lib/counters";

const entry: CounterEntry = {
  localId: "local-1",
  recordedSeq: 412,
  zoneId: "zone-entry",
  direction: "in",
  count: 40,
  actorId: "A. Ruiz",
};

describe("buildCounterCorrection", () => {
  it("retains the prior value, the prior actor and the reason", () => {
    const result = buildCounterCorrection({
      entry,
      correctedCount: 37,
      reason: "Clicker double-counted a group re-entering through the accessible lane.",
      correctedByActorId: "R. Okafor",
      localId: "local-2",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.correction.priorCount).toBe(40);
    expect(result.correction.priorActorId).toBe("A. Ruiz");
    expect(result.correction.correctedCount).toBe(37);
    expect(result.correction.delta).toBe(-3);
    expect(result.correction.reason).toBe(
      "Clicker double-counted a group re-entering through the accessible lane.",
    );
    expect(result.correction.correctedByActorId).toBe("R. Okafor");
    expect(result.correction.counterEventSeq).toBe(412);
    expect(result.correction.compensating).toBe(true);
    // The correction never carries the original's identity: it points at it.
    expect(result.correction.localId).not.toBe(entry.localId);
  });

  it("refuses a correction with no reason", () => {
    const result = buildCounterCorrection({
      entry,
      correctedCount: 37,
      reason: "   ",
      correctedByActorId: "R. Okafor",
      localId: "local-2",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem).toBe("empty_reason");
  });

  it("refuses a correction that changes nothing", () => {
    const result = buildCounterCorrection({
      entry,
      correctedCount: 40,
      reason: "typo",
      correctedByActorId: "R. Okafor",
      localId: "local-2",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem).toBe("no_change");
  });

  it("refuses to correct an entry that has no recorded sequence yet", () => {
    const result = buildCounterCorrection({
      entry: { ...entry, recordedSeq: null },
      correctedCount: 37,
      reason: "miscount",
      correctedByActorId: "R. Okafor",
      localId: "local-2",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem).toBe("missing_seq");
  });

  it("refuses a negative or fractional corrected count", () => {
    for (const bad of [-1, 2.5]) {
      const result = buildCounterCorrection({
        entry,
        correctedCount: bad,
        reason: "miscount",
        correctedByActorId: "R. Okafor",
        localId: "local-2",
      });
      expect(result.ok).toBe(false);
    }
  });

  it("requires the entry being corrected to be named", () => {
    const result = buildCounterCorrection({
      entry: null,
      correctedCount: 37,
      reason: "miscount",
      correctedByActorId: "R. Okafor",
      localId: "local-2",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem).toBe("unknown_entry");
  });
});

describe("netCounts", () => {
  it("applies a correction as a compensating delta, keeping the original in the sum", () => {
    const out: CounterEntry = {
      localId: "local-3",
      recordedSeq: 413,
      zoneId: "zone-entry",
      direction: "out",
      count: 5,
      actorId: "A. Ruiz",
    };
    const correction = buildCounterCorrection({
      entry,
      correctedCount: 37,
      reason: "double count",
      correctedByActorId: "R. Okafor",
      localId: "local-4",
    });
    expect(correction.ok).toBe(true);
    if (!correction.ok) return;

    const totals = netCounts([entry, out], [correction.correction]);
    expect(totals.in).toBe(37);
    expect(totals.out).toBe(5);
    expect(totals.occupancy).toBe(32);
    expect(totals.correctionCount).toBe(1);
  });

  it("scopes totals to one zone when asked", () => {
    const other: CounterEntry = { ...entry, localId: "local-9", zoneId: "zone-overflow", count: 11 };
    const totals = netCounts([entry, other], [], "zone-overflow");
    expect(totals.in).toBe(11);
  });
});
