/**
 * The polling contract, tested as arithmetic.
 *
 * Imports are relative rather than aliased: there is no vitest config in this
 * repository, so `@/` does not resolve inside the test runner even though it
 * resolves for tsc and Next.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_RETRY_AFTER_MS, MAX_DELTA_SPAN } from "../../src/kernel/ports/projection-reader";
import { parseOptionalInt, parseSince, planCursor, retryAfterMsFor } from "../../src/server/cursor";

const base = {
  serverProjectorVersion: 1,
  serverFixtureGeneration: 1,
  clientProjectorVersion: null,
  clientFixtureGeneration: null,
} as const;

describe("planCursor", () => {
  it("answers a cursor ahead of the stream with the ahead plan (400)", () => {
    const plan = planCursor({ ...base, since: 500, highWatermark: 471 });
    expect(plan.kind).toBe("ahead");
    if (plan.kind === "ahead") {
      expect(plan.highWatermark).toBe(471);
      expect(plan.since).toBe(500);
    }
  });

  it("answers a caught-up cursor with the caught_up plan (304)", () => {
    const plan = planCursor({ ...base, since: 471, highWatermark: 471 });
    expect(plan.kind).toBe("caught_up");
  });

  it("treats since as exclusive and advances to the high watermark", () => {
    const plan = planCursor({ ...base, since: 470, highWatermark: 471 });
    expect(plan).toEqual({
      kind: "delta",
      fromExclusive: 470,
      throughSeq: 471,
      truncated: false,
    });
  });

  it("truncates a span wider than MAX_DELTA_SPAN", () => {
    const plan = planCursor({ ...base, since: 0, highWatermark: 1000 });
    expect(plan.kind).toBe("delta");
    if (plan.kind === "delta") {
      expect(plan.throughSeq).toBe(MAX_DELTA_SPAN);
      expect(plan.throughSeq - plan.fromExclusive).toBe(MAX_DELTA_SPAN);
      expect(plan.truncated).toBe(true);
    }
  });

  it("does not truncate a span of exactly MAX_DELTA_SPAN", () => {
    const plan = planCursor({ ...base, since: 0, highWatermark: MAX_DELTA_SPAN });
    expect(plan.kind).toBe("delta");
    if (plan.kind === "delta") {
      expect(plan.throughSeq).toBe(MAX_DELTA_SPAN);
      expect(plan.truncated).toBe(false);
    }
  });

  it("starts from zero exclusive when the client has no cursor", () => {
    const plan = planCursor({ ...base, since: 0, highWatermark: 3 });
    expect(plan).toEqual({ kind: "delta", fromExclusive: 0, throughSeq: 3, truncated: false });
  });

  it("resets on a projectorVersion mismatch", () => {
    const plan = planCursor({
      ...base,
      since: 10,
      highWatermark: 471,
      clientProjectorVersion: 0,
    });
    expect(plan.kind).toBe("reset");
  });

  it("resets on a fixtureGeneration mismatch", () => {
    const plan = planCursor({
      ...base,
      since: 10,
      highWatermark: 471,
      clientFixtureGeneration: 4,
    });
    expect(plan.kind).toBe("reset");
  });

  it("prefers reset over ahead so a regenerated fixture is recoverable", () => {
    // The fixture was rebuilt and the stream is now shorter than the cursor.
    // Answering 400 here would strand the client on a permanent error.
    const plan = planCursor({
      ...base,
      since: 900,
      highWatermark: 12,
      clientFixtureGeneration: 1,
      serverFixtureGeneration: 2,
    });
    expect(plan.kind).toBe("reset");
  });

  it("rejects a negative or non-integer cursor", () => {
    expect(planCursor({ ...base, since: -1, highWatermark: 5 }).kind).toBe("invalid");
    expect(planCursor({ ...base, since: 1.5, highWatermark: 5 }).kind).toBe("invalid");
  });
});

describe("retryAfterMsFor", () => {
  it("tells a truncated client to poll immediately", () => {
    const plan = planCursor({ ...base, since: 0, highWatermark: 1000 });
    expect(retryAfterMsFor(plan)).toBe(0);
  });

  it("uses the default backoff otherwise", () => {
    const plan = planCursor({ ...base, since: 5, highWatermark: 5 });
    expect(retryAfterMsFor(plan)).toBe(DEFAULT_RETRY_AFTER_MS);
  });
});

describe("query parsing", () => {
  it("treats an absent since as zero", () => {
    expect(parseSince(null)).toBe(0);
    expect(parseSince("")).toBe(0);
  });

  it("rejects a non-numeric since rather than coercing it", () => {
    expect(parseSince("abc")).toBeNull();
    expect(parseSince("-4")).toBeNull();
    expect(parseSince("4.2")).toBeNull();
  });

  it("returns null for an absent optional integer", () => {
    expect(parseOptionalInt(null)).toBeNull();
    expect(parseOptionalInt("7")).toBe(7);
  });
});
