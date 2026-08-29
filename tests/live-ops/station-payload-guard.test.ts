/**
 * End-to-end regression for CONFIRMED #6: if a wrong-audience response ever
 * reaches the station screen again — the read endpoint's problem, not this
 * one's — the client-side chain must still fail loudly:
 *
 *   1. `readStationSnapshot` refuses the operator shape (`snapshot` stays null).
 *   2. `applyPollResponse` keeps the raw payload in `rawSnapshot` instead of
 *      discarding it into an endless, silent resync loop.
 *   3. `inspectStationPayload` on that raw payload reports the operator-only
 *      keys, which is exactly the tripwire `station-view.tsx` renders instead
 *      of "Waiting for the station projection."
 *
 * This is the seam the two workstreams share — one materialises the wrong
 * projection, the other must refuse to render it — so it lives in
 * tests/live-ops rather than inside either module's own suite.
 */
import { describe, expect, it } from "vitest";
import type { StationProjection } from "../../src/contracts/projections";
import { applyPollResponse, initialPollState, type ConsoleDeltaEnvelope } from "../../src/features/live-ops/lib/polling";
import { readStationSnapshot } from "../../src/features/live-ops/lib/snapshot";
import { inspectStationPayload } from "../../src/features/live-ops/lib/station-redaction";

// A full OPERATOR projection — the shape CONFIRMED #6 says the endpoint
// returns to a station's `audience=station` request when it defaults wrong.
const operatorPayload = {
  launchId: "cinder-rook-la",
  throughSeq: 471,
  projectorVersion: 1,
  ledger: { contiguousFirmThrough: "CR-0264", atRiskCount: 92, firmExceptions: [] },
  inventory: { byState: { received: 386 } },
  zones: [{ zoneState: "hold" }],
  staffing: { onShift: 12 },
  comms: { broadcasts: [] },
};

function delta(overrides: Partial<ConsoleDeltaEnvelope> = {}): ConsoleDeltaEnvelope {
  return {
    projectorVersion: 1,
    fixtureGeneration: 1,
    fromExclusive: 0,
    throughSeq: 471,
    highWatermark: 471,
    changes: [],
    caughtUp: true,
    nextSince: 471,
    retryAfterMs: 1500,
    reset: true,
    snapshot: operatorPayload,
    ...overrides,
  };
}

describe("station payload guard (CONFIRMED #6)", () => {
  it("a well-formed station payload parses clean through the whole chain", () => {
    const stationPayload = {
      launchId: "cinder-rook-la",
      throughSeq: 471,
      projectorVersion: 1,
      station: "ENTRY-1",
      zoneState: "hold",
      script: ["We are holding entry while the front of the line clears."],
      scriptVersion: 2,
      acknowledged: false,
      cutoffThrough: "CR-0264",
      unitsRemainingLabel: "a limited number remain",
      openActions: [],
    };
    const state = applyPollResponse(
      initialPollState<StationProjection>(),
      { kind: "delta", delta: delta({ snapshot: stationPayload }) },
      readStationSnapshot,
    );
    expect(state.snapshot).not.toBeNull();
    const leak = state.snapshot !== null ? inspectStationPayload(state.snapshot) : null;
    expect(leak?.clean).toBe(true);
  });

  it("an operator payload fails the shape guard but is not lost — the tripwire still fires", () => {
    const state = applyPollResponse(
      initialPollState<StationProjection>(),
      { kind: "delta", delta: delta() },
      readStationSnapshot,
    );

    // Step 1: rejected as a StationProjection.
    expect(state.snapshot).toBeNull();

    // Step 2: not silently thrown away — the raw payload survives the resync.
    expect(state.rawSnapshot).toEqual(operatorPayload);

    // Step 3: the tripwire station-view.tsx runs on `rawSnapshot` when
    // `snapshot` is null fires, and names exactly the operator-only keys.
    const leak = inspectStationPayload(state.rawSnapshot);
    expect(leak.clean).toBe(false);
    expect(leak.forbidden).toEqual(
      expect.arrayContaining([
        "ledger",
        "ledger.atRiskCount",
        "ledger.firmExceptions",
        "inventory",
        "zones",
        "staffing",
        "comms",
      ]),
    );
    expect(leak.unexpectedTopLevel).toEqual(expect.arrayContaining(["ledger", "inventory", "zones", "staffing", "comms"]));
  });

  it("before this reducer carried a raw payload, the same case looked identical to 'still loading'", () => {
    // Historical guard: if `rawSnapshot` regresses to null on a failed parse,
    // the tripwire has nothing to inspect and the UI falls back to "Waiting
    // for the station projection" forever — the exact bug in CONFIRMED #6.
    const state = applyPollResponse(
      initialPollState<StationProjection>(),
      { kind: "delta", delta: delta() },
      readStationSnapshot,
    );
    expect(state.rawSnapshot).not.toBeNull();
  });
});
