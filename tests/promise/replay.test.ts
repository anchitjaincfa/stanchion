/**
 * Replay. The ledger is a pure function of a prefix of the recorded stream, so
 * every frontier the demo ever showed can be recomputed from the events alone.
 */
import { describe, expect, it } from "vitest";
import { computeLedger, inspectLedger } from "../../src/features/promise/index";
import {
  BASELINE_NOW_ISO,
  BASELINE_SEQ,
  CLOSE_CUSHION_MIN,
  CLOSE_TIME_ISO,
  CRISIS_NOW_ISO,
  CRISIS_SEQ,
  baselineInput,
  crisisEvents,
  crisisInput,
} from "./fixture";

describe("replay by recorded sequence", () => {
  it("reproduces the baseline frontier from a prefix of the crisis stream", () => {
    const prefix = crisisEvents().filter((e) => e.seq <= BASELINE_SEQ);
    const replayed = computeLedger({
      events: prefix,
      nowIso: BASELINE_NOW_ISO,
      closeTimeIso: CLOSE_TIME_ISO,
      closeCushionMin: CLOSE_CUSHION_MIN,
    });
    expect(replayed).toEqual(computeLedger(baselineInput()));
    expect(replayed.contiguousFirmThrough).toBe("CR-0340");
    expect(replayed.forecast.basisSeq).toBe(BASELINE_SEQ);
  });

  it("orders by recorded seq, not by the array it was handed", () => {
    const forwards = computeLedger(crisisInput());
    const backwards = computeLedger({
      events: crisisEvents().slice().reverse(),
      nowIso: CRISIS_NOW_ISO,
      closeTimeIso: CLOSE_TIME_ISO,
      closeCushionMin: CLOSE_CUSHION_MIN,
    });
    expect(backwards).toEqual(forwards);
  });

  it("orders by recorded seq, not by device clocks", () => {
    // occurredAt is deliberately shuffled; the projection must not move.
    const scrambled = crisisEvents().map((e, i) => ({
      ...e,
      occurredAt: "2026-08-29T12:" + String(i % 60).padStart(2, "0") + ":00.000Z",
    }));
    const projection = computeLedger({
      events: scrambled,
      nowIso: CRISIS_NOW_ISO,
      closeTimeIso: CLOSE_TIME_ISO,
      closeCushionMin: CLOSE_CUSHION_MIN,
    });
    expect(projection).toEqual(computeLedger(crisisInput()));
  });

  it("is deterministic: the same input yields the same projection twice", () => {
    expect(computeLedger(crisisInput())).toEqual(computeLedger(crisisInput()));
  });

  it("moves the frontier only when a recorded event actually moves it", () => {
    const all = crisisEvents();
    const frontiers: (string | null)[] = [];
    for (let seq = BASELINE_SEQ; seq <= CRISIS_SEQ; seq += 1) {
      const projection = computeLedger({
        events: all.filter((e) => e.seq <= seq),
        nowIso: CRISIS_NOW_ISO,
        closeTimeIso: CLOSE_TIME_ISO,
        closeCushionMin: CLOSE_CUSHION_MIN,
      });
      frontiers.push(projection.contiguousFirmThrough);
    }
    // Held at 15:32, remaining throughput is 292 people, so the frontier sits
    // at CR-0292 for the whole stretch: the 82 unrelated events do not touch
    // it, and only the withdrawal recorded at seq 455 pulls it back to
    // CR-0248. Two independent constraints, each visible on its own.
    expect(frontiers[0]).toBe("CR-0292");
    expect(frontiers[frontiers.length - 2]).toBe("CR-0292");
    expect(frontiers[frontiers.length - 1]).toBe("CR-0248");
    for (let i = 1; i < frontiers.length; i += 1) {
      expect(frontiers[i] === "CR-0292" || frontiers[i] === "CR-0248").toBe(true);
    }
  });

  it("never emits a value the projection cannot explain", () => {
    const computed = inspectLedger(crisisInput());
    expect(computed.diagnostics.remainingPeopleCapacity.kind).toBe("measured");
    const capacity = computed.diagnostics.remainingPeopleCapacity;
    if (capacity.kind === "measured") {
      expect(capacity.provenance).toBe("DERIVED");
      expect(typeof capacity.formula).toBe("string");
    }
    const buffer = computed.projection.safetyBuffer;
    if (buffer.kind === "measured") {
      expect(buffer.provenance).toBe("DERIVED");
      expect(typeof buffer.formula).toBe("string");
      expect(typeof buffer.caveat).toBe("string");
    }
  });
});
