/**
 * Idempotency: replay versus conflict.
 *
 * Repeating a key with the SAME request returns the original result and sets
 * `replayed: true`. Repeating a key with a DIFFERENT request is a conflict, not
 * a replay: answering it with the first result would silently discard the
 * caller's second, different intent. `request_hash` is the only thing that
 * tells those two cases apart, so it has to be computed from a canonical form.
 * `{a:1,b:2}` and `{b:2,a:1}` are the same request and must hash identically.
 */
import { createHash } from "node:crypto";

/**
 * Deterministic JSON: object keys sorted, `undefined` members dropped, arrays
 * left in order (array order is meaningful; key order never is).
 */
export function canonicalJson(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value !== "object") return "null";
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  // Safe narrowing: `value` is a non-null, non-array object at this point.
  const record: Record<string, unknown> = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const parts: string[] = [];
  for (const key of keys) {
    const member = record[key];
    if (member === undefined) continue;
    parts.push(JSON.stringify(key) + ":" + canonicalJson(member));
  }
  return "{" + parts.join(",") + "}";
}

export function computeRequestHash(commandType: string, payload: unknown): string {
  return createHash("sha256")
    .update(commandType + " " + canonicalJson(payload))
    .digest("hex");
}

export interface IdempotencyRecord {
  readonly commandType: string;
  readonly requestHash: string;
  readonly throughSeq: number;
  readonly emitted: readonly string[];
}

export type IdempotencyDecision =
  | { readonly kind: "fresh" }
  | { readonly kind: "replay"; readonly throughSeq: number; readonly emitted: readonly string[] }
  | { readonly kind: "conflict"; readonly reason: string };

/**
 * The whole rule, in one pure function so it can be tested without a database.
 * A key reused across two different command types is a conflict for the same
 * reason a changed payload is: it is a second, different intent.
 */
export function decideIdempotency(
  existing: IdempotencyRecord | null,
  commandType: string,
  requestHash: string,
): IdempotencyDecision {
  if (existing === null) return { kind: "fresh" };
  if (existing.commandType !== commandType) {
    return {
      kind: "conflict",
      reason:
        "Idempotency key was already used for command " +
        existing.commandType +
        ", not " +
        commandType +
        ".",
    };
  }
  if (existing.requestHash !== requestHash) {
    return {
      kind: "conflict",
      reason: "Idempotency key was already used with a different request payload.",
    };
  }
  return { kind: "replay", throughSeq: existing.throughSeq, emitted: existing.emitted };
}
