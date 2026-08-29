/**
 * Step 3, in isolation. The rate that backs a commitment is deliberately the
 * pessimistic one, and where a slower mandatory station exists it is the one
 * that counts.
 */
import { describe, expect, it } from "vitest";
import { inspectLedger, percentile } from "../../src/features/promise/index";
import type { LedgerInput } from "../../src/features/promise/index";
import type { OperationalEvent } from "../../src/contracts/events";
import { MINI_CLOSE, MINI_NOW, MiniStream, BUCKET_COUNTS } from "./fixture";

function input(events: OperationalEvent[]): LedgerInput {
  return { events, nowIso: MINI_NOW, closeTimeIso: MINI_CLOSE, closeCushionMin: 15 };
}

function station(stations: Record<string, unknown>[]): MiniStream {
  return new MiniStream().add("LaunchBriefPublished", { throughput: { stations } }, {}, "2026-08-29T14:50:00.000Z");
}

function bucket(s: MiniStream, stationId: string, count: number, endAt: string): MiniStream {
  return s.add("CounterRecorded", { stationId, direction: "in", count, windowMin: 5, bucketEndAt: endAt }, {}, endAt);
}

describe("percentile", () => {
  it("interpolates linearly across the sample", () => {
    const rates = BUCKET_COUNTS.map((c) => c / 5).sort((a, b) => a - b);
    expect(percentile(rates, 0.2)).toBe(4);
    expect(percentile(rates, 0.8)).toBe(5);
    expect(percentile([], 0.5)).toBe(0);
    expect(percentile([7], 0.2)).toBe(7);
  });
});

describe("the committed rate", () => {
  it("takes the lower of the configured bound and the observed p20", () => {
    let s = station([{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }]);
    const ends = ["14:35", "14:40", "14:45", "14:50", "14:55", "15:00"];
    for (let i = 0; i < 6; i += 1) {
      s = bucket(s, "entry", BUCKET_COUNTS[i], "2026-08-29T" + ends[i] + ":00.000Z");
    }
    const t = inspectLedger(input(s.events)).throughput;
    expect(t.committedRatePerMin).toBe(4);
    expect(t.remainingPeopleCapacity).toBe(420); // floor(4 * 105)
    expect(t.observationAgeSec).toBe(0);
  });

  it("falls back to the configured lower bound below three valid buckets", () => {
    let s = station([{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }]);
    s = bucket(s, "entry", 40, "2026-08-29T14:50:00.000Z");
    s = bucket(s, "entry", 40, "2026-08-29T14:55:00.000Z");
    const t = inspectLedger(input(s.events)).throughput;
    expect(t.stations[0].usedFallback).toBe(true);
    expect(t.committedRatePerMin).toBe(5);
    expect(t.remainingPeopleCapacity).toBe(525);
  });

  it("ignores buckets marked invalid", () => {
    let s = station([{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }]);
    s = bucket(s, "entry", 20, "2026-08-29T14:45:00.000Z");
    s = bucket(s, "entry", 20, "2026-08-29T14:50:00.000Z");
    s = s.add("CounterRecorded", {
      stationId: "entry", direction: "in", count: 5, windowMin: 5,
      bucketEndAt: "2026-08-29T14:55:00.000Z", valid: false,
    });
    const t = inspectLedger(input(s.events)).throughput;
    expect(t.stations[0].bucketsUsed).toBe(2);
    expect(t.committedRatePerMin).toBe(5);
  });

  it("uses the bottleneck when a slower mandatory station sits in the path", () => {
    let s = station([
      { id: "entry", mandatory: true, lowerBoundPerMin: 20 },
      { id: "bag_check", mandatory: true, lowerBoundPerMin: 3.3 },
    ]);
    const ends = ["14:35", "14:40", "14:45", "14:50", "14:55", "15:00"];
    for (const end of ends) s = bucket(s, "entry", 100, "2026-08-29T" + end + ":00.000Z");
    const t = inspectLedger(input(s.events)).throughput;
    expect(t.bottleneckStationId).toBe("bag_check");
    expect(t.committedRatePerMin).toBe(3.3);
    expect(t.remainingPeopleCapacity).toBe(346); // floor(3.3 * 105)
  });

  it("reports nothing rather than a guess when no station is configured", () => {
    const s = new MiniStream().add("LaunchCreated", { name: "x" });
    const computed = inspectLedger(input(s.events));
    expect(computed.throughput.known).toBe(false);
    expect(computed.throughput.remainingPeopleCapacity).toBe(0);
    expect(computed.diagnostics.remainingPeopleCapacity.kind).toBe("unavailable");
  });

  it("counts a correction without losing the value it replaced", () => {
    let s = station([{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }]);
    const ends = ["14:35", "14:40", "14:45", "14:50", "14:55", "15:00"];
    for (const end of ends) s = bucket(s, "entry", 20, "2026-08-29T" + end + ":00.000Z");
    const correctedSeq = s.seq; // the last bucket
    s = s.add("CounterCorrected", { counterEventSeq: correctedSeq, correctedCount: 10, reason: "double count" });
    const computed = inspectLedger(input(s.events));
    const corrected = computed.state.buckets.find((b) => b.seq === correctedSeq);
    expect(corrected ? corrected.correctedFrom : null).toBe(20);
    expect(corrected ? corrected.count : 0).toBe(10);
    // p20 over six buckets is the second-lowest value, so one corrected bucket
    // does not drag the committed rate down on its own. That robustness is the
    // reason a percentile is used rather than a minimum.
    expect(computed.throughput.committedRatePerMin).toBe(4);
  });

  it("never multiplies inventory by throughput", () => {
    // 105 service minutes at 4/min is 420 people of capacity while only 10
    // units exist. The two constraints stay separate and the smaller binds.
    let s = station([{ id: "entry", mandatory: true, lowerBoundPerMin: 5 }]);
    const ends = ["14:35", "14:40", "14:45", "14:50", "14:55", "15:00"];
    for (let i = 0; i < 6; i += 1) s = bucket(s, "entry", BUCKET_COUNTS[i], "2026-08-29T" + ends[i] + ":00.000Z");
    const t = inspectLedger(input(s.events)).throughput;
    expect(t.remainingPeopleCapacity).toBe(420);
    expect(t.remainingPeopleCapacity).not.toBe(4200);
  });
});
