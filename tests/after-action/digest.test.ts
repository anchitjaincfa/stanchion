/**
 * Content addressing.
 *
 * A digest that depends on key insertion order is worse than no digest: it
 * fails on documents that are identical and so trains a reader to ignore it.
 */
import { describe, expect, it } from "vitest";
import { canonicalJson, contentDigest, fnv1a64 } from "../../src/features/after-action/digest";

describe("canonical JSON", () => {
  it("sorts object keys at every depth", () => {
    const a = { b: 1, a: { d: 4, c: 3 } };
    const b = { a: { c: 3, d: 4 }, b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(canonicalJson(a)).toBe('{"a":{"c":3,"d":4},"b":1}');
  });

  it("drops undefined members but preserves array positions", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
    expect(canonicalJson([1, undefined, 3])).toBe("[1,null,3]");
  });

  it("preserves array order, because order is meaning", () => {
    expect(canonicalJson([3, 1, 2])).toBe("[3,1,2]");
  });

  it("refuses a non-finite number rather than silently writing null", () => {
    expect(() => canonicalJson({ x: Number.POSITIVE_INFINITY })).toThrow(/non-finite/);
    expect(() => canonicalJson({ x: Number.NaN })).toThrow(/non-finite/);
  });
});

describe("the digest", () => {
  it("is stable, and identical for structurally identical documents", () => {
    const a = contentDigest({ meta: { version: 1, basisSeq: 471 }, rows: [1, 2, 3] });
    const b = contentDigest({ rows: [1, 2, 3], meta: { basisSeq: 471, version: 1 } });
    expect(b).toBe(a);
    expect(a).toBe(contentDigest({ meta: { version: 1, basisSeq: 471 }, rows: [1, 2, 3] }));
  });

  it("changes when anything in the document changes", () => {
    const base = contentDigest({ checkedIn: 684 });
    expect(contentDigest({ checkedIn: 679 })).not.toBe(base);
    expect(contentDigest({ checkedIn: 684, note: "" })).not.toBe(base);
  });

  it("is 16 hex characters behind its algorithm label", () => {
    const digest = contentDigest({ a: 1 });
    expect(digest.startsWith("fnv1a64:")).toBe(true);
    expect(digest.slice("fnv1a64:".length)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("hashes deterministically, including non-ASCII text", () => {
    expect(fnv1a64("")).toBe(fnv1a64(""));
    expect(fnv1a64("Cinder x Rook — LA")).toBe(fnv1a64("Cinder x Rook — LA"));
    expect(fnv1a64("a")).not.toBe(fnv1a64("b"));
    expect(fnv1a64("ab")).not.toBe(fnv1a64("ba"));
  });
});
