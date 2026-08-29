/**
 * Deterministic idempotency keys.
 *
 * The command bus de-duplicates on this key, so it has to be stable for a
 * retry of the same intent and distinct for a genuinely new one. Random keys
 * are forbidden anyway (`Math.random` is banned in features so the golden
 * fixture replays identically), which turns out to be the correct constraint:
 * a key derived from the intent means a double-click retries rather than
 * duplicating.
 */

/** FNV-1a, 32 bit. Not a security hash; a short stable fingerprint. */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function hash8(input: string): string {
  return fnv1a32(input).toString(16).padStart(8, "0");
}

/** JSON with sorted keys, so key order in an object literal cannot change the key. */
export function stableStringify(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter((pair) => pair[1] !== undefined)
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return "{" + entries.map((p) => JSON.stringify(p[0]) + ":" + stableStringify(p[1])).join(",") + "}";
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "null";
}

export interface IdempotencyInputs {
  readonly launchId: string;
  readonly commandType: string;
  /** The cursor the operator was looking at when they decided. */
  readonly basisSeq: number;
  /** Monotonic per-session counter, so a deliberate repeat is not swallowed. */
  readonly attempt: number;
  readonly payload: unknown;
}

export function buildIdempotencyKey(inputs: IdempotencyInputs): string {
  const fingerprint = hash8(
    inputs.launchId + "|" + inputs.commandType + "|" + stableStringify(inputs.payload),
  );
  return (
    inputs.commandType +
    ":" +
    inputs.launchId +
    ":" +
    String(inputs.basisSeq) +
    ":" +
    String(inputs.attempt) +
    ":" +
    fingerprint
  );
}
