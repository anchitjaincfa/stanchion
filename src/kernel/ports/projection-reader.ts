/**
 * The single read path.
 *
 * Raw operational events never reach a browser. The server materialises one
 * pre-redacted projection per audience class, so a client view cannot
 * reconstruct restricted data by inspecting a payload it was not meant to see.
 */
import type { AudienceClass } from "./command-bus";

export interface ProjectionQuery {
  readonly launchId: string;
  readonly audience: AudienceClass;
  readonly view: string;
}

export interface AsOfQuery extends ProjectionQuery {
  /** Recorded launch sequence. Never a wall-clock timestamp. */
  readonly seq: number;
}

export interface ProjectionResult<T = unknown> {
  readonly projectorVersion: number;
  readonly throughSeq: number;
  readonly state: T;
}

export interface ProjectionReader {
  current<T>(q: ProjectionQuery): Promise<ProjectionResult<T>>;
  asOf<T>(q: AsOfQuery): Promise<ProjectionResult<T>>;
}

/**
 * Polling contract. There is no SSE: long-lived streams pin serverless
 * executions and Postgres is not a broadcast bus.
 *
 *   GET /api/launches/{id}/console?since=N     (since is EXCLUSIVE)
 *
 * - advances at most 200 sequences per response
 * - 304 when caught up and unchanged
 * - 400 when the cursor is ahead of the stream
 * - { reset: true } plus a full authorised snapshot when projectorVersion changed
 * - clients MUST discard local state on a projectorVersion mismatch
 */
export interface ConsoleDelta<T = unknown> {
  readonly projectorVersion: number;
  readonly fixtureGeneration: number;
  readonly fromExclusive: number;
  readonly throughSeq: number;
  readonly highWatermark: number;
  readonly changes: readonly T[];
  readonly caughtUp: boolean;
  readonly nextSince: number;
  readonly retryAfterMs: number;
  readonly reset?: boolean;
  readonly snapshot?: unknown;
}

export const MAX_DELTA_SPAN = 200;
export const DEFAULT_RETRY_AFTER_MS = 1500;
