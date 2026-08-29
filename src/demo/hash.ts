/**
 * A deterministic digest, used to prove that two resets produced the same
 * thing.
 *
 * `JSON.stringify` preserves insertion order, so two structurally identical
 * objects built by different code paths can serialise differently. Every key is
 * therefore sorted before hashing, and the byte length is carried alongside the
 * hash so a collision has to match both.
 *
 * FNV-1a rather than a crypto hash: this runs in the browser, in a serverless
 * function and in Vitest, and it must not depend on which of those it is in.
 * It is an integrity check between two of our own runs, not a security
 * primitive, and it is never used for authentication or signing.
 */

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

/** JSON with every object key sorted, recursively, and no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return (
      "{" +
      keys.map((key) => JSON.stringify(key) + ":" + canonicalJson(record[key])).join(",") +
      "}"
    );
  }
  // undefined, function, symbol: not representable, and never present in an event.
  return "null";
}

export function fnv1a64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let hash = FNV_OFFSET;
  for (let i = 0; i < bytes.length; i += 1) {
    hash = (hash ^ BigInt(bytes[i])) & MASK64;
    hash = (hash * FNV_PRIME) & MASK64;
  }
  return hash.toString(16).padStart(16, "0");
}

/** `fnv1a64:<hex>:<byteLength>` — stable across Node, the browser and Vitest. */
export function digest(value: unknown): string {
  const text = canonicalJson(value);
  const bytes = new TextEncoder().encode(text).length;
  return "fnv1a64:" + fnv1a64(text) + ":" + String(bytes);
}
