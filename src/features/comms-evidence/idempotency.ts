/**
 * Deterministic idempotency keys.
 *
 * Rule 4 forbids `Date.now()` and `Math.random()` in feature code, which rules
 * out the usual way of minting a key. That turns out to be the better design
 * anyway: a key derived from the command's own content plus an explicit
 * ordinal means a double-click, a retried fetch and a replayed fixture all
 * collapse onto the same key, and the golden fixture replays identically.
 *
 * The ordinal is supplied by the caller from the recorded evidence — the number
 * of attempts already on the broadcast, for instance — so a deliberate second
 * attempt after a failure gets a genuinely different key while an accidental
 * resubmission of the same one does not.
 */

/** FNV-1a, 32-bit. Not a security primitive; a stable content fingerprint. */
export function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Stable JSON: object keys sorted, so key order in a literal cannot change the hash. */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (typeof value === "object") {
    const source = value as Record<string, unknown>;
    const keys = Object.keys(source).sort();
    const parts: string[] = [];
    for (const key of keys) {
      if (source[key] === undefined) continue;
      parts.push(JSON.stringify(key) + ":" + canonicalJson(source[key]));
    }
    return "{" + parts.join(",") + "}";
  }
  if (typeof value === "number" && !Number.isFinite(value)) return "null";
  const encoded = JSON.stringify(value);
  return typeof encoded === "string" ? encoded : "null";
}

export function idempotencyKey(
  commandType: string,
  launchId: string,
  ordinal: number,
  payload: unknown,
): string {
  return (
    commandType + ":" + launchId + ":" + ordinal + ":" + fnv1a32(canonicalJson(payload))
  );
}
