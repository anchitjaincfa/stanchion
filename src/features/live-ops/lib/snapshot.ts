/**
 * Shape guards for the projections a live-ops surface renders.
 *
 * These are guards, not redaction and not validation of meaning. The server
 * materialises one pre-redacted projection per audience class; all this does is
 * refuse to hand a half-formed object to a render tree, so a malformed response
 * shows as "waiting for the projection" rather than a blank control room.
 */
import type { ConsoleProjection, StationProjection } from "../../../contracts/projections";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readConsoleSnapshot(candidate: unknown): ConsoleProjection | null {
  if (!isRecord(candidate)) return null;
  if (typeof candidate.launchId !== "string") return null;
  if (typeof candidate.throughSeq !== "number") return null;
  if (!isRecord(candidate.ledger)) return null;
  if (!isRecord(candidate.inventory)) return null;
  if (!Array.isArray(candidate.zones)) return null;
  return candidate as unknown as ConsoleProjection;
}

export function readStationSnapshot(candidate: unknown): StationProjection | null {
  if (!isRecord(candidate)) return null;
  if (typeof candidate.launchId !== "string") return null;
  if (typeof candidate.station !== "string") return null;
  if (typeof candidate.zoneState !== "string") return null;
  if (!Array.isArray(candidate.script)) return null;
  return candidate as unknown as StationProjection;
}
