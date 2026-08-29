/**
 * The polling cursor reducer.
 *
 * 304, 400 and reset are the three responses that decide whether a control room
 * keeps rendering state the server has disowned.
 */
import { describe, expect, it } from "vitest";
import {
  applyPollResponse,
  clampRetry,
  initialPollState,
  normalizeConsoleResponse,
  type ConsoleDeltaEnvelope,
  type PollState,
} from "../../src/features/live-ops/lib/polling";

interface Snap {
  readonly id: string;
  readonly throughSeq: number;
}

const readSnapshot = (candidate: unknown): Snap | null => {
  if (typeof candidate !== "object" || candidate === null) return null;
  const record = candidate as Record<string, unknown>;
  if (typeof record.id !== "string") return null;
  return { id: record.id, throughSeq: typeof record.throughSeq === "number" ? record.throughSeq : 0 };
};

function delta(overrides: Partial<ConsoleDeltaEnvelope> = {}): ConsoleDeltaEnvelope {
  return {
    projectorVersion: 1,
    fixtureGeneration: 7,
    fromExclusive: 0,
    throughSeq: 100,
    highWatermark: 100,
    changes: [],
    caughtUp: true,
    nextSince: 100,
    retryAfterMs: 1500,
    snapshot: { id: "a", throughSeq: 100 },
    ...overrides,
  };
}

function seeded(): PollState<Snap> {
  return applyPollResponse(initialPollState<Snap>(), { kind: "delta", delta: delta() }, readSnapshot);
}

describe("initial poll", () => {
  it("starts the cursor at zero and holds no projection", () => {
    const state = initialPollState<Snap>();
    expect(state.since).toBe(0);
    expect(state.snapshot).toBeNull();
    expect(state.projectorVersion).toBeNull();
  });

  it("takes the first snapshot and advances the exclusive cursor", () => {
    const state = seeded();
    expect(state.snapshot).toEqual({ id: "a", throughSeq: 100 });
    expect(state.since).toBe(100);
    expect(state.projectorVersion).toBe(1);
    expect(state.fixtureGeneration).toBe(7);
    expect(state.outcome).toBe("advanced");
  });
});

describe("304 not modified", () => {
  it("changes nothing except the outcome", () => {
    const before = seeded();
    const after = applyPollResponse(before, { kind: "not_modified" }, readSnapshot);
    expect(after.since).toBe(before.since);
    expect(after.snapshot).toBe(before.snapshot);
    expect(after.throughSeq).toBe(before.throughSeq);
    expect(after.outcome).toBe("unchanged");
    expect(after.caughtUp).toBe(true);
    expect(after.discardCount).toBe(before.discardCount);
  });

  it("honours a retry hint from the response", () => {
    const after = applyPollResponse(seeded(), { kind: "not_modified", retryAfterMs: 4000 }, readSnapshot);
    expect(after.retryAfterMs).toBe(4000);
  });
});

describe("400 cursor ahead", () => {
  it("discards every byte of local state and restarts from zero", () => {
    const before = seeded();
    const after = applyPollResponse(before, { kind: "cursor_ahead", message: "since=999 > 100" }, readSnapshot);
    expect(after.since).toBe(0);
    expect(after.snapshot).toBeNull();
    expect(after.projectorVersion).toBeNull();
    expect(after.fixtureGeneration).toBeNull();
    expect(after.throughSeq).toBe(0);
    expect(after.outcome).toBe("resync");
    expect(after.discardCount).toBe(before.discardCount + 1);
    expect(after.discardReason).toContain("ahead of the stream");
  });
});

describe("reset", () => {
  it("discards local state and takes the snapshot", () => {
    const before = seeded();
    const after = applyPollResponse(
      before,
      { kind: "delta", delta: delta({ reset: true, snapshot: { id: "b", throughSeq: 200 }, throughSeq: 200, nextSince: 200, highWatermark: 200 }) },
      readSnapshot,
    );
    expect(after.snapshot).toEqual({ id: "b", throughSeq: 200 });
    expect(after.outcome).toBe("reset");
    expect(after.discardCount).toBe(before.discardCount + 1);
    expect(after.since).toBe(200);
  });

  it("resyncs from zero when a reset arrives with no usable snapshot", () => {
    const after = applyPollResponse(
      seeded(),
      { kind: "delta", delta: delta({ reset: true, snapshot: undefined, changes: [] }) },
      readSnapshot,
    );
    expect(after.snapshot).toBeNull();
    expect(after.since).toBe(0);
    expect(after.outcome).toBe("resync");
  });
});

describe("projector and fixture generation changes", () => {
  it("discards local state when the projector version changes", () => {
    const before = seeded();
    const after = applyPollResponse(
      before,
      { kind: "delta", delta: delta({ projectorVersion: 2, snapshot: { id: "c", throughSeq: 50 }, throughSeq: 50, nextSince: 50, highWatermark: 50 }) },
      readSnapshot,
    );
    expect(after.outcome).toBe("reset");
    expect(after.snapshot).toEqual({ id: "c", throughSeq: 50 });
    expect(after.projectorVersion).toBe(2);
    expect(after.discardReason).toContain("Projector version");
  });

  it("discards local state when the fixture generation changes", () => {
    const after = applyPollResponse(
      seeded(),
      { kind: "delta", delta: delta({ fixtureGeneration: 8, snapshot: undefined }) },
      readSnapshot,
    );
    // No snapshot came with it, so there is nothing to render and the cursor
    // restarts rather than keeping a projection from the old generation.
    expect(after.snapshot).toBeNull();
    expect(after.since).toBe(0);
    expect(after.outcome).toBe("resync");
  });

  it("does not treat the first response as a version change", () => {
    const first = applyPollResponse(
      initialPollState<Snap>(),
      { kind: "delta", delta: delta({ projectorVersion: 9, fixtureGeneration: 3 }) },
      readSnapshot,
    );
    expect(first.outcome).toBe("advanced");
    expect(first.discardCount).toBe(0);
  });
});

describe("errors", () => {
  it("keeps the cursor and backs off", () => {
    const before = seeded();
    const after = applyPollResponse(before, { kind: "error", message: "Network error." }, readSnapshot);
    expect(after.since).toBe(before.since);
    expect(after.snapshot).toBe(before.snapshot);
    expect(after.error).toBe("Network error.");
    expect(after.retryAfterMs).toBeGreaterThan(before.retryAfterMs);
  });
});

describe("cursor hygiene", () => {
  it("never advances past the high watermark", () => {
    const after = applyPollResponse(
      seeded(),
      { kind: "delta", delta: delta({ nextSince: 9999, throughSeq: 120, highWatermark: 120 }) },
      readSnapshot,
    );
    expect(after.since).toBe(120);
  });

  it("warns when the server answers from a different cursor", () => {
    const after = applyPollResponse(
      seeded(),
      { kind: "delta", delta: delta({ fromExclusive: 55, throughSeq: 130, nextSince: 130, highWatermark: 130 }) },
      readSnapshot,
    );
    expect(after.warnings.join(" ")).toContain("but the cursor asked for");
  });

  it("clamps a nonsensical retry interval", () => {
    expect(clampRetry(0)).toBe(1500);
    expect(clampRetry(-9)).toBe(1500);
    expect(clampRetry(10)).toBe(250);
    expect(clampRetry(10 ** 9)).toBe(30000);
  });
});

describe("rawSnapshot", () => {
  // CONFIRMED #6: a wrong-audience payload fails `readSnapshot`'s shape guard,
  // and before this the reducer discarded it entirely on every resync — the
  // station screen retried forever and never showed *why*. A caller with its
  // own tripwire (the station audience-leak check) needs the raw payload.
  it("keeps the raw payload from a reset even when it fails to parse", () => {
    const badPayload = { launchId: "x", throughSeq: 5, ledger: { contiguousFirmThrough: "CR-1" } };
    const after = applyPollResponse(
      initialPollState<Snap>(),
      { kind: "delta", delta: delta({ reset: true, snapshot: badPayload }) },
      readSnapshot,
    );
    expect(after.snapshot).toBeNull();
    expect(after.outcome).toBe("resync");
    expect(after.rawSnapshot).toEqual(badPayload);
  });

  it("keeps the raw payload on an ordinary (non-reset) response that fails to parse", () => {
    const badPayload = { nope: true };
    const after = applyPollResponse(seeded(), { kind: "delta", delta: delta({ snapshot: badPayload }) }, readSnapshot);
    // A valid snapshot from an earlier poll is not thrown away by a later
    // response that fails to parse.
    expect(after.snapshot).toEqual({ id: "a", throughSeq: 100 });
    expect(after.rawSnapshot).toEqual(badPayload);
  });

  it("records a successfully parsed snapshot as its own raw payload", () => {
    const after = seeded();
    expect(after.rawSnapshot).toEqual({ id: "a", throughSeq: 100 });
  });

  it("clears the raw payload on a resync (cursor ahead)", () => {
    const after = applyPollResponse(seeded(), { kind: "cursor_ahead" }, readSnapshot);
    expect(after.rawSnapshot).toBeNull();
  });

  it("starts with no raw payload", () => {
    expect(initialPollState<Snap>().rawSnapshot).toBeNull();
  });
});

describe("normalizeConsoleResponse", () => {
  it("passes a well-formed envelope through", () => {
    const normalized = normalizeConsoleResponse(delta({ fromExclusive: 40 }), 40);
    expect(normalized).not.toBeNull();
    expect(normalized?.delta.nextSince).toBe(100);
    expect(normalized?.warnings).toEqual([]);
  });

  it("unwraps an envelope nested under delta", () => {
    const normalized = normalizeConsoleResponse({ delta: delta() }, 0);
    expect(normalized?.delta.throughSeq).toBe(100);
  });

  it("tolerates a bare projection and says so", () => {
    const normalized = normalizeConsoleResponse({ id: "a", throughSeq: 44, projectorVersion: 1 }, 0);
    expect(normalized).not.toBeNull();
    expect(normalized?.delta.caughtUp).toBe(true);
    expect(normalized?.delta.nextSince).toBe(44);
    expect(normalized?.warnings.join(" ")).toContain("bare projection");
  });

  it("flags a delta that advanced further than the contract allows", () => {
    const normalized = normalizeConsoleResponse(
      delta({ fromExclusive: 0, throughSeq: 900, nextSince: 900, highWatermark: 900 }),
      0,
    );
    expect(normalized?.warnings.join(" ")).toContain("more than 200 sequences");
  });

  it("returns null for something that is not a response at all", () => {
    expect(normalizeConsoleResponse(null, 0)).toBeNull();
    expect(normalizeConsoleResponse("nope", 0)).toBeNull();
    expect(normalizeConsoleResponse({ hello: "world" }, 0)).toBeNull();
  });
});
