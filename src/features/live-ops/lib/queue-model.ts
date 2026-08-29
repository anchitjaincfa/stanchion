/**
 * A queue-position model derived from the console projection.
 *
 * `ConsoleProjection` publishes the ledger frontiers and the checked-in count
 * but no per-party queue view, so the line-cut calculator reconstructs the
 * ordered positions from what it does publish plus ONE declared assumption:
 * an average party size. That assumption is carried through to the result and
 * labelled, rather than quietly baked into a number that looks observed.
 *
 * Pure, so the reconstruction is testable and cannot drift from the calculator.
 */
import type { QueuePosition } from "./cutoff";
import { credentialCode } from "./credential";

export interface QueueModelInputs {
  readonly codePrefix: string;
  readonly firstCounter: number;
  readonly lastCounter: number;
  readonly codeWidth: number;
  /** Ledger frontier: every active party at or before this is physically backed. */
  readonly contiguousFirmThrough: string | null;
  /** Approved overrides. They hold promises but never extend the frontier. */
  readonly firmExceptions: readonly string[];
  /** Impaired backing. The promise still exists and is still protected. */
  readonly atRisk: readonly string[];
  /** Declared assumption, not an observation. */
  readonly assumedPartySize: number;
}

export function counterFromCode(code: string): number | null {
  const match = /-(\d+)$/.exec(code.trim());
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

export interface QueueModel {
  readonly positions: readonly QueuePosition[];
  readonly firmThroughCounter: number | null;
  readonly assumption: string;
}

export function buildQueueModel(inputs: QueueModelInputs): QueueModel {
  const firmThroughCounter =
    inputs.contiguousFirmThrough === null ? null : counterFromCode(inputs.contiguousFirmThrough);
  const exceptions = new Set(inputs.firmExceptions);
  const atRisk = new Set(inputs.atRisk);
  const size = Math.max(1, Math.floor(inputs.assumedPartySize));

  const positions: QueuePosition[] = [];
  const first = Math.max(0, Math.floor(inputs.firstCounter));
  const last = Math.max(first, Math.floor(inputs.lastCounter));

  for (let counter = first; counter <= last; counter += 1) {
    const code = credentialCode(inputs.codePrefix, counter, inputs.codeWidth);
    const withinFrontier = firmThroughCounter !== null && counter <= firmThroughCounter;
    positions.push({
      credentialCode: code,
      partySize: size,
      // An at-risk promise still exists and its units are still reserved; the
      // cutoff must not touch it either.
      holdsFirmPromise: withinFrontier || exceptions.has(code) || atRisk.has(code),
      active: true,
    });
  }

  return {
    positions,
    firmThroughCounter,
    assumption:
      "Party size assumed at " +
      String(size) +
      " per credential. ConsoleProjection publishes no per-party queue view, so positions are " +
      "reconstructed from the ledger frontier, the firm exceptions and the at-risk list.",
  };
}
