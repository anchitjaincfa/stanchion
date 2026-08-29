import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  computeRequestHash,
  decideIdempotency,
  type IdempotencyRecord,
} from "../../src/server/idempotency";

describe("canonicalJson", () => {
  it("is insensitive to key order", () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it("is sensitive to array order, because array order is meaningful", () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  it("sorts nested keys too", () => {
    expect(canonicalJson({ outer: { z: 1, a: 2 } })).toBe('{"outer":{"a":2,"z":1}}');
  });

  it("drops undefined members instead of emitting them", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it("never emits NaN or Infinity", () => {
    expect(canonicalJson({ n: Number.NaN })).toBe('{"n":null}');
    expect(canonicalJson({ n: Number.POSITIVE_INFINITY })).toBe('{"n":null}');
  });
});

describe("computeRequestHash", () => {
  it("matches for the same command and payload regardless of key order", () => {
    const a = computeRequestHash("WithdrawInventory", { lotId: "L1", units: 76, reason: "hold" });
    const b = computeRequestHash("WithdrawInventory", { reason: "hold", units: 76, lotId: "L1" });
    expect(a).toBe(b);
  });

  it("differs when the payload differs", () => {
    const a = computeRequestHash("WithdrawInventory", { lotId: "L1", units: 76 });
    const b = computeRequestHash("WithdrawInventory", { lotId: "L1", units: 77 });
    expect(a).not.toBe(b);
  });

  it("differs when the command type differs", () => {
    const payload = { lotId: "L1", units: 76 };
    expect(computeRequestHash("WithdrawInventory", payload)).not.toBe(
      computeRequestHash("ReturnInventoryToInspection", payload),
    );
  });
});

describe("decideIdempotency", () => {
  const existing: IdempotencyRecord = {
    commandType: "WithdrawInventory",
    requestHash: "hash-a",
    throughSeq: 455,
    emitted: ["InventoryWithdrawn"],
  };

  it("is fresh when the key has never been used", () => {
    expect(decideIdempotency(null, "WithdrawInventory", "hash-a")).toEqual({ kind: "fresh" });
  });

  it("replays the ORIGINAL result for the same key and same hash", () => {
    expect(decideIdempotency(existing, "WithdrawInventory", "hash-a")).toEqual({
      kind: "replay",
      throughSeq: 455,
      emitted: ["InventoryWithdrawn"],
    });
  });

  it("conflicts for the same key with a different hash", () => {
    const decision = decideIdempotency(existing, "WithdrawInventory", "hash-b");
    expect(decision.kind).toBe("conflict");
  });

  it("conflicts for the same key reused by a different command type", () => {
    const decision = decideIdempotency(existing, "ApproveCutoff", "hash-a");
    expect(decision.kind).toBe("conflict");
  });
});
