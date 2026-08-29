/**
 * Two generations of the fixture must be indistinguishable.
 *
 * If this fails, the demo has become a thing that looks different every time
 * someone opens it, and every screenshot, test and report built on it is
 * describing a launch that no longer exists.
 */
import { describe, expect, it } from "vitest";
import { generateFixture } from "../../src/demo/fixture";
import { digest } from "../../src/demo/hash";
import { FIXTURE_THROUGH_SEQ, MARKER_SEQS } from "../../src/demo/constants";
import { demoFixtureDigest, demoMarkerDigest } from "../../src/demo/seed";

const promiseIds = (events: ReturnType<typeof generateFixture>): string[] =>
  events
    .filter((event) => event.type === "PromiseIssued")
    .map((event) => String(event.payload["promiseId"]));

describe("fixture determinism", () => {
  it("produces field-for-field identical events on two consecutive generations", () => {
    const first = generateFixture();
    const second = generateFixture();
    expect(second).toEqual(first);
    expect(digest(second)).toBe(digest(first));
  });

  it("produces identical digests through the exported reset helpers", () => {
    expect(demoFixtureDigest()).toBe(demoFixtureDigest());
    expect(demoMarkerDigest()).toBe(demoMarkerDigest());
  });

  it("numbers sequences 1..473 with no gap and no repeat", () => {
    const events = generateFixture();
    expect(events).toHaveLength(FIXTURE_THROUGH_SEQ);
    events.forEach((event, index) => {
      expect(event.seq).toBe(index + 1);
    });
    expect(events[events.length - 1].seq).toBe(MARKER_SEQS.frozen);
  });

  it("issues deterministic, monotonic promise ids", () => {
    const first = promiseIds(generateFixture());
    const second = promiseIds(generateFixture());
    expect(first).toEqual(second);
    expect(first).toHaveLength(340);
    expect(first[0]).toBe("promise_000001");
    expect(first[339]).toBe("promise_000340");
  });

  it("pins the crisis to the exact instant the brief names", () => {
    const events = generateFixture();
    const withdrawal = events[358];
    expect(withdrawal.seq).toBe(359);
    expect(withdrawal.type).toBe("InventoryWithdrawn");
    expect(withdrawal.occurredAt).toBe("2026-08-29T17:17:00.000Z");
  });

  it("keeps every instant a UTC ISO string", () => {
    for (const event of generateFixture()) {
      expect(event.occurredAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(event.recordedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
  });

  it("carries one event whose device clock precedes the event before it", () => {
    // Sequence 355 was taken offline at 16:58 and submitted at 17:02. Anything
    // that orders this stream by occurredAt will render a launch that never
    // happened, so the fixture keeps a case that catches it.
    const events = generateFixture();
    const offline = events[354];
    const previous = events[353];
    expect(offline.seq).toBeGreaterThan(previous.seq);
    expect(Date.parse(offline.occurredAt)).toBeLessThan(Date.parse(previous.occurredAt));
    expect(Date.parse(offline.recordedAt)).toBeGreaterThan(Date.parse(previous.recordedAt));
  });
});
