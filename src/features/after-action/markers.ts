/**
 * Named positions in the recorded stream.
 *
 * These are RECORDED SEQUENCES, not times. "Nine minutes past ten" is a device
 * clock claim; "sequence 455" is the position in the log the whole system
 * agrees on. Every marker below is a place a reader of the launch report is
 * likely to want to stand and ask "what was true here, and what had we
 * promised?".
 */
export interface ReplayMarker {
  readonly seq: number;
  readonly label: string;
  readonly detail: string;
}

export const REPLAY_MARKERS: readonly ReplayMarker[] = [
  {
    seq: 358,
    label: "Open baseline",
    detail:
      "Doors open, the line is moving, and every issued credential is contiguously backed. This is the state the crisis is measured against.",
  },
  {
    seq: 455,
    label: "Inventory crisis",
    detail:
      "The brand has withdrawn stock for a quality hold. The buffer that backed the tail of the line is gone and the required action is raised, but nothing has been decided yet.",
  },
  {
    seq: 471,
    label: "Response executed",
    detail:
      "Cutoff approved by a named authority, entry metered, the line briefed by hand after the dispatch failed. The response is complete but the report is not yet frozen.",
  },
  {
    seq: 473,
    label: "Frozen proof",
    detail:
      "Version 1 of the launch report is frozen at its basis sequence. From here the document is evidence: later events produce a new version, never an edit to this one.",
  },
];

export const DEFAULT_REPLAY_SEQ = 358;

export function markerAt(seq: number): ReplayMarker | null {
  for (const m of REPLAY_MARKERS) {
    if (m.seq === seq) return m;
  }
  return null;
}

/**
 * The ladder of sequences the frozen report samples to reconstruct a curve.
 *
 * It must be a pure function of (firstSeq, basisSeq) so that two freezes at the
 * same basis sample exactly the same points and digest identically. Sampling
 * "every N seconds" or "since the page loaded" would not be.
 */
export function sampleLadder(firstSeq: number, basisSeq: number, maxSamples = 24): number[] {
  if (basisSeq < firstSeq) return [];
  if (maxSamples < 2 || basisSeq === firstSeq) return [basisSeq];
  const span = basisSeq - firstSeq;
  const step = Math.max(1, Math.ceil(span / (maxSamples - 1)));
  const out: number[] = [];
  for (let s = firstSeq; s < basisSeq; s += step) out.push(s);
  out.push(basisSeq);
  return out;
}
