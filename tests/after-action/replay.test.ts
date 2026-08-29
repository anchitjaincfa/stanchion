/**
 * Replay ordering and state handling.
 *
 * Two properties are non-negotiable: replay orders by RECORDED SEQUENCE and
 * never by device time, and a projector-version change throws local state away
 * rather than merging it.
 */
import { describe, expect, it } from "vitest";
import {
  displayedEnvelope,
  initialReplayState,
  replayReducer,
} from "../../src/features/after-action/replay-state";
import type { ReplayState } from "../../src/features/after-action/replay-state";
import { DEFAULT_REPLAY_SEQ, REPLAY_MARKERS, markerAt, sampleLadder } from "../../src/features/after-action/markers";
import { createFixtureSource } from "../../src/features/after-action/fixture/source";
import {
  FIXTURE_LAUNCH_ID,
  HEAD_SEQ,
  OFFLINE_ACTIVITY_OCCURRED_AT_SEQ,
  SEQ,
  goldenConsoleAsOf,
} from "../../src/features/after-action/fixture/timeline";
import { deriveTimeline } from "../../src/features/after-action/aar-model";
import type { SnapshotEnvelope } from "../../src/features/after-action/projection-source";

function envelope(seq: number, projectorVersion: number): SnapshotEnvelope {
  return {
    projectorVersion,
    throughSeq: seq,
    requestedSeq: seq,
    snapshot: { kind: "console", audience: "operator", state: goldenConsoleAsOf(seq) },
    origin: "local-fixture",
  };
}

function ready(seq: number, projectorVersion = 1): ReplayState {
  let state = initialReplayState("operator", DEFAULT_REPLAY_SEQ);
  state = replayReducer(state, { type: "boundsLoaded", firstSeq: 1, headSeq: HEAD_SEQ });
  state = replayReducer(state, { type: "scrub", seq });
  state = replayReducer(state, { type: "loadStarted", seq });
  state = replayReducer(state, { type: "loadSucceeded", envelope: envelope(seq, projectorVersion) });
  return state;
}

describe("the scrubber moves over recorded sequence", () => {
  it("clamps to the recorded bounds of the stream", () => {
    let state = initialReplayState();
    state = replayReducer(state, { type: "boundsLoaded", firstSeq: 1, headSeq: HEAD_SEQ });
    expect(replayReducer(state, { type: "scrub", seq: -50 }).requestedSeq).toBe(1);
    expect(replayReducer(state, { type: "scrub", seq: 99999 }).requestedSeq).toBe(HEAD_SEQ);
    expect(replayReducer(state, { type: "scrub", seq: 358.7 }).requestedSeq).toBe(358);
  });

  it("carries no notion of wall-clock time at all", () => {
    const state = ready(471);
    const keys = Object.keys(state);
    for (const key of keys) {
      expect(key.toLowerCase()).not.toContain("time");
      expect(key.toLowerCase()).not.toContain("clock");
      expect(key.toLowerCase()).not.toContain("occurred");
    }
    expect(keys).toContain("requestedSeq");
  });

  it("ignores a response for a sequence the scrubber has already left", () => {
    let state = ready(455);
    state = replayReducer(state, { type: "scrub", seq: 471 });
    const stale = replayReducer(state, { type: "loadSucceeded", envelope: envelope(455, 1) });
    expect(stale.requestedSeq).toBe(471);
    // Nothing may be rendered: the only snapshot in hand is for a position the
    // scrubber has left, and showing it under the 471 label would be a lie.
    expect(displayedEnvelope(stale)).toBeNull();
  });

  it("drops what is on screen the moment the audience changes", () => {
    let state = ready(471);
    expect(displayedEnvelope(state)).not.toBeNull();
    state = replayReducer(state, { type: "setAudience", audience: "client" });
    expect(state.envelope).toBeNull();
    expect(displayedEnvelope(state)).toBeNull();
    expect(state.status).toBe("idle");
  });

  it("reports a load failure without leaving stale data on screen", () => {
    let state = ready(471);
    state = replayReducer(state, { type: "loadFailed", seq: 471, message: "network down" });
    expect(state.status).toBe("error");
    expect(state.error).toBe("network down");
    expect(state.envelope).toBeNull();
  });
});

describe("a projector-version change discards local replay state", () => {
  it("throws the snapshot away and returns to the baseline marker", () => {
    let state = ready(471, 1);
    expect(state.projectorVersion).toBe(1);
    expect(displayedEnvelope(state)).not.toBeNull();

    state = replayReducer(state, { type: "loadSucceeded", envelope: envelope(471, 2) });

    expect(state.discardedForProjectorChange).toBe(true);
    expect(state.envelope).toBeNull();
    expect(displayedEnvelope(state)).toBeNull();
    expect(state.status).toBe("idle");
    expect(state.projectorVersion).toBe(2);
    expect(state.requestedSeq).toBe(DEFAULT_REPLAY_SEQ);
    // Bounds survive: they are a property of the stream, not of the projector.
    expect(state.headSeq).toBe(HEAD_SEQ);
  });

  it("does not discard on the first load, when there is no previous version to conflict with", () => {
    const state = ready(471, 7);
    expect(state.discardedForProjectorChange).toBe(false);
    expect(state.projectorVersion).toBe(7);
    expect(displayedEnvelope(state)).not.toBeNull();
  });
});

describe("ordering is by recorded sequence, never by device clock", () => {
  it("keeps an entry recorded late in its recorded position and flags the clock", () => {
    const state = goldenConsoleAsOf(471);
    const timeline = deriveTimeline(state);

    const seqs = timeline.map((r) => r.seq);
    const sorted = seqs.slice().sort((a, b) => a - b);
    expect(seqs).toEqual(sorted);

    const late = timeline.find((r) => r.seq === SEQ.incidentActivityOffline);
    expect(late).toBeDefined();
    if (!late) return;
    expect(late.clockPrecedesEarlierEntry).toBe(true);

    // Sorting the same rows by device clock would produce a different order.
    const clocked = timeline.filter((r) => r.occurredAt !== null);
    const byClock = clocked
      .slice()
      .sort((a, b) => Date.parse(a.occurredAt ?? "") - Date.parse(b.occurredAt ?? ""));
    expect(byClock.map((r) => r.seq)).not.toEqual(clocked.map((r) => r.seq));

    // And the device clock on the late row really does precede its neighbours.
    expect(OFFLINE_ACTIVITY_OCCURRED_AT_SEQ).toBeLessThan(SEQ.incidentActivityOffline);
  });

  it("orders the incident activity log by sequence in the projection itself", () => {
    const state = goldenConsoleAsOf(471);
    for (const incident of state.incidents) {
      const seqs = incident.activities.map((a) => a.seq);
      expect(seqs).toEqual(seqs.slice().sort((a, b) => a - b));
    }
  });
});

describe("the named markers", () => {
  it("are exactly the four positions the demo narrates", () => {
    expect(REPLAY_MARKERS.map((m) => m.seq)).toEqual([358, 455, 471, 473]);
    expect(REPLAY_MARKERS.map((m) => m.label)).toEqual([
      "Open baseline",
      "Inventory crisis",
      "Response executed",
      "Frozen proof",
    ]);
    expect(markerAt(455)?.label).toBe("Inventory crisis");
    expect(markerAt(456)).toBeNull();
  });

  it("are all reachable inside the recorded stream", async () => {
    const source = createFixtureSource();
    const head = await source.headSeq(FIXTURE_LAUNCH_ID);
    for (const marker of REPLAY_MARKERS) {
      expect(marker.seq).toBeLessThanOrEqual(head);
      const envelopeAt = await source.asOf({
        launchId: FIXTURE_LAUNCH_ID,
        audience: "operator",
        seq: marker.seq,
      });
      expect(envelopeAt.requestedSeq).toBe(marker.seq);
      expect(envelopeAt.throughSeq).toBe(marker.seq);
    }
  });

  it("samples the attendance ladder only at sequences at or before the basis", () => {
    const ladder = sampleLadder(1, 471);
    expect(ladder.every((s) => s >= 1 && s <= 471)).toBe(true);
  });
});
