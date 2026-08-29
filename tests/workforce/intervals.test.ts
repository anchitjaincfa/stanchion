/**
 * Half-open intervals.
 *
 * This is the correctness requirement the roster stands on. A shift ending at
 * 14:00 and one starting at 14:00 are a handover. If the interval is closed at
 * both ends, every clean handover on the sheet raises a conflict, the operator
 * learns that the warnings are noise, and the one real double booking goes past
 * them.
 */
import { describe, expect, it } from "vitest";
import {
  buildHourBuckets,
  containsHalfOpen,
  durationHours,
  floorToHour,
  hourLabel,
  isoWithOffset,
  minutesBetween,
  overlapMs,
  overlapsHalfOpen,
  toInterval,
} from "../../src/features/workforce/time";

const OFFSET = -420;
const day = (hhmm: string) => "2026-09-19T" + hhmm + "-07:00";

describe("half-open intervals", () => {
  it("does NOT treat adjacent shifts as conflicting", () => {
    const first = toInterval(day("09:00"), day("14:00"));
    const second = toInterval(day("14:00"), day("19:00"));
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    if (first === null || second === null) return;
    expect(overlapsHalfOpen(first, second)).toBe(false);
    expect(overlapsHalfOpen(second, first)).toBe(false);
    expect(overlapMs(first, second)).toBe(0);
  });

  it("does treat genuinely overlapping shifts as conflicting", () => {
    const first = toInterval(day("10:00"), day("19:00"));
    const second = toInterval(day("10:00"), day("16:00"));
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    if (first === null || second === null) return;
    expect(overlapsHalfOpen(first, second)).toBe(true);
    expect(overlapsHalfOpen(second, first)).toBe(true);
    expect(overlapMs(first, second)).toBeGreaterThan(0);
  });

  it("flags an overlap of a single minute", () => {
    const first = toInterval(day("09:00"), day("14:01"));
    const second = toInterval(day("14:00"), day("19:00"));
    if (first === null || second === null) throw new Error("interval should parse");
    expect(overlapsHalfOpen(first, second)).toBe(true);
  });

  it("excludes the end instant from containment", () => {
    const window = toInterval(day("09:00"), day("14:00"));
    if (window === null) throw new Error("interval should parse");
    expect(containsHalfOpen(window, Date.parse(day("09:00")))).toBe(true);
    expect(containsHalfOpen(window, Date.parse(day("13:59")))).toBe(true);
    expect(containsHalfOpen(window, Date.parse(day("14:00")))).toBe(false);
  });

  it("rejects zero-length and inverted windows", () => {
    expect(toInterval(day("14:00"), day("14:00"))).toBeNull();
    expect(toInterval(day("15:00"), day("14:00"))).toBeNull();
    expect(toInterval("not a time", day("14:00"))).toBeNull();
  });

  it("measures duration in hours", () => {
    const window = toInterval(day("07:00"), day("20:00"));
    if (window === null) throw new Error("interval should parse");
    expect(durationHours(window)).toBe(13);
  });
});

describe("clock-face formatting", () => {
  it("formats an instant against a fixed offset without touching the host locale", () => {
    const ms = Date.parse("2026-09-19T16:00:00Z");
    expect(isoWithOffset(ms, OFFSET)).toBe("2026-09-19T09:00-07:00");
    expect(isoWithOffset(ms, 0)).toBe("2026-09-19T16:00+00:00");
    expect(isoWithOffset(ms, 60)).toBe("2026-09-19T17:00+01:00");
  });

  it("reads the clock face straight off the string", () => {
    expect(hourLabel(day("07:00"))).toBe("07:00");
    expect(hourLabel(day("19:30"))).toBe("19:30");
  });

  it("floors to the top of the hour in the plan offset", () => {
    const ms = Date.parse(day("09:37"));
    expect(isoWithOffset(floorToHour(ms, OFFSET), OFFSET)).toBe(day("09:00"));
  });

  it("computes signed minute drift", () => {
    expect(minutesBetween(day("10:00"), day("10:07"))).toBe(7);
    expect(minutesBetween(day("10:00"), day("09:52"))).toBe(-8);
    expect(minutesBetween("nonsense", day("10:00"))).toBeNull();
  });
});

describe("hour buckets", () => {
  it("produces contiguous half-open hours across the span", () => {
    const buckets = buildHourBuckets(Date.parse(day("07:00")), Date.parse(day("20:00")), OFFSET);
    expect(buckets).toHaveLength(13);
    expect(buckets[0].fromHour).toBe(day("07:00"));
    expect(buckets[0].toHour).toBe(day("08:00"));
    expect(buckets[12].fromHour).toBe(day("19:00"));
    expect(buckets[12].toHour).toBe(day("20:00"));
    for (let index = 1; index < buckets.length; index += 1) {
      expect(buckets[index].startMs).toBe(buckets[index - 1].endMs);
    }
  });

  it("snaps a ragged span outwards to whole hours", () => {
    const buckets = buildHourBuckets(Date.parse(day("07:20")), Date.parse(day("09:10")), OFFSET);
    expect(buckets.map((bucket) => bucket.fromHour)).toEqual([day("07:00"), day("08:00"), day("09:00")]);
  });

  it("returns nothing for an empty or inverted span", () => {
    expect(buildHourBuckets(Date.parse(day("09:00")), Date.parse(day("09:00")), OFFSET)).toHaveLength(0);
    expect(buildHourBuckets(Date.parse(day("10:00")), Date.parse(day("09:00")), OFFSET)).toHaveLength(0);
  });
});
