/**
 * Interval and clock-face helpers.
 *
 * Two rules hold this file together.
 *
 * 1. Shift and requirement windows are HALF-OPEN, [start, end). A shift ending
 *    at 14:00 and one beginning at 14:00 are adjacent, not concurrent. Using a
 *    closed interval here manufactures a conflict on every clean handover, and
 *    an operator who is warned about forty handovers stops reading warnings.
 *
 * 2. No wall-clock reads. Every instant is supplied by the caller. Labels are
 *    formatted from the offset carried in the ISO string, never through a locale
 *    formatter, so the server and the browser render identical text.
 */
export const HOUR_MS = 3600000;
export const MINUTE_MS = 60000;

export interface Interval {
  readonly startMs: number;
  readonly endMs: number;
}

export function parseInstant(iso: string): number {
  return Date.parse(iso);
}

export function isValidInstant(ms: number): boolean {
  return Number.isFinite(ms);
}

/** Null when either endpoint is unparseable or the window is not strictly positive. */
export function toInterval(startIso: string, endIso: string): Interval | null {
  const startMs = parseInstant(startIso);
  const endMs = parseInstant(endIso);
  if (!isValidInstant(startMs) || !isValidInstant(endMs)) return null;
  if (endMs <= startMs) return null;
  return { startMs, endMs };
}

/**
 * Half-open overlap. [10:00, 12:00) and [12:00, 14:00) do NOT overlap.
 * [10:00, 12:00) and [11:59, 14:00) do.
 */
export function overlapsHalfOpen(a: Interval, b: Interval): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

/** Half-open containment: the end instant is outside the interval. */
export function containsHalfOpen(a: Interval, ms: number): boolean {
  return ms >= a.startMs && ms < a.endMs;
}

export function overlapMs(a: Interval, b: Interval): number {
  const start = Math.max(a.startMs, b.startMs);
  const end = Math.min(a.endMs, b.endMs);
  return end > start ? end - start : 0;
}

export function durationHours(a: Interval): number {
  return (a.endMs - a.startMs) / HOUR_MS;
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

/**
 * Format an instant as an ISO-8601 string carrying a fixed UTC offset.
 * Only getUTC* accessors are used, so the host timezone cannot change the output.
 */
export function isoWithOffset(ms: number, offsetMinutes: number): string {
  const shifted = new Date(ms + offsetMinutes * MINUTE_MS);
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  return (
    String(shifted.getUTCFullYear()) +
    "-" +
    pad(shifted.getUTCMonth() + 1) +
    "-" +
    pad(shifted.getUTCDate()) +
    "T" +
    pad(shifted.getUTCHours()) +
    ":" +
    pad(shifted.getUTCMinutes()) +
    sign +
    pad(Math.floor(abs / 60)) +
    ":" +
    pad(abs % 60)
  );
}

/** "2026-09-19T09:00-07:00" to "09:00". Text slicing, never a locale formatter. */
export function hourLabel(iso: string): string {
  if (iso.length < 16) return iso;
  return iso.slice(11, 16);
}

export function dayLabel(iso: string): string {
  if (iso.length < 10) return iso;
  return iso.slice(0, 10);
}

export function offsetLabel(iso: string): string {
  const tail = iso.slice(16);
  if (tail.startsWith("+") || tail.startsWith("-")) return tail;
  const zulu = iso.slice(-1);
  return zulu === "Z" ? "Z" : "";
}

export interface HourBucket {
  readonly index: number;
  readonly fromHour: string;
  readonly toHour: string;
  readonly startMs: number;
  readonly endMs: number;
}

/** Floor an instant to the top of its hour in the given offset. */
export function floorToHour(ms: number, offsetMinutes: number): number {
  const shifted = ms + offsetMinutes * MINUTE_MS;
  const floored = Math.floor(shifted / HOUR_MS) * HOUR_MS;
  return floored - offsetMinutes * MINUTE_MS;
}

export function ceilToHour(ms: number, offsetMinutes: number): number {
  const shifted = ms + offsetMinutes * MINUTE_MS;
  const ceiled = Math.ceil(shifted / HOUR_MS) * HOUR_MS;
  return ceiled - offsetMinutes * MINUTE_MS;
}

/**
 * Contiguous one-hour half-open buckets spanning [startMs, endMs), snapped
 * outwards to whole hours. Capped so a malformed window cannot spin the render.
 */
export function buildHourBuckets(
  startMs: number,
  endMs: number,
  offsetMinutes: number,
  maxBuckets = 48,
): readonly HourBucket[] {
  if (!isValidInstant(startMs) || !isValidInstant(endMs) || endMs <= startMs) return [];
  const from = floorToHour(startMs, offsetMinutes);
  const to = ceilToHour(endMs, offsetMinutes);
  const buckets: HourBucket[] = [];
  let cursor = from;
  let index = 0;
  while (cursor < to && index < maxBuckets) {
    const next = cursor + HOUR_MS;
    buckets.push({
      index,
      fromHour: isoWithOffset(cursor, offsetMinutes),
      toHour: isoWithOffset(next, offsetMinutes),
      startMs: cursor,
      endMs: next,
    });
    cursor = next;
    index += 1;
  }
  return buckets;
}

/** Signed minute difference, for run-of-show variance. */
export function minutesBetween(fromIso: string, toIso: string): number | null {
  const from = parseInstant(fromIso);
  const to = parseInstant(toIso);
  if (!isValidInstant(from) || !isValidInstant(to)) return null;
  return Math.round((to - from) / MINUTE_MS);
}

export function addMinutes(iso: string, minutes: number, offsetMinutes: number): string | null {
  const base = parseInstant(iso);
  if (!isValidInstant(base)) return null;
  return isoWithOffset(base + minutes * MINUTE_MS, offsetMinutes);
}
