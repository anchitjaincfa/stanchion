/**
 * Deterministic content addressing for a frozen report.
 *
 * A frozen report is a claim about what was true at a recorded sequence. The
 * digest is what lets a reader check, months later, that the PDF in the
 * insurer's file is the same document the agency froze — so it must be
 * computed the same way on every machine, in every runtime, forever.
 *
 * Two consequences:
 *
 *  - JSON.stringify is not enough. Key order follows insertion order, so two
 *    structurally identical reports built by different code paths can serialise
 *    differently. `canonicalJson` sorts keys and drops `undefined`.
 *  - No Web Crypto. `crypto.subtle.digest` is async and unavailable in some
 *    render paths; FNV-1a over 64 bits is deterministic, dependency-free and
 *    sufficient for a tamper-evidence check that sits next to an event log.
 *    It is NOT a security primitive and is not presented as one.
 */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/**
 * Canonical JSON: object keys sorted by code unit, `undefined` members dropped,
 * `undefined` array entries rendered as null (an array's length is meaningful).
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): Json {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") {
    // Non-finite numbers have no JSON form. They should never reach a report;
    // if one does, fail loudly rather than silently writing null.
    if (!Number.isFinite(value)) {
      throw new Error("canonicalJson: non-finite number cannot be digested");
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => canonicalize(v));
  if (typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: { [k: string]: Json } = {};
    for (const key of Object.keys(source).sort()) {
      const v = source[key];
      if (v === undefined) continue;
      out[key] = canonicalize(v);
    }
    return out;
  }
  // functions, symbols, bigint
  throw new Error("canonicalJson: unsupported value of type " + typeof value);
}

const FNV_OFFSET_LOW = 0x84222325;
const FNV_OFFSET_HIGH = 0xcbf29ce4;

/**
 * FNV-1a, 64 bit, implemented in two 32-bit halves so it is exact in JS
 * numbers and identical on every engine. Returns 16 lowercase hex characters.
 */
export function fnv1a64(input: string): string {
  let low = FNV_OFFSET_LOW;
  let high = FNV_OFFSET_HIGH;

  const bytes = utf8Bytes(input);
  for (let i = 0; i < bytes.length; i += 1) {
    low ^= bytes[i];
    low = low >>> 0;

    // multiply by the 64-bit FNV prime 0x00000100000001B3 using 16-bit limbs
    const l0 = low & 0xffff;
    const l1 = low >>> 16;
    const h0 = high & 0xffff;
    const h1 = high >>> 16;

    // prime = 0x100000001b3 -> limbs p0=0x01b3, p1=0x0000, p2=0x0001, p3=0x0000
    const p0 = 0x01b3;
    const p2 = 0x0001;

    let c0 = l0 * p0;
    let c1 = l1 * p0 + (c0 >>> 16);
    let c2 = h0 * p0 + l0 * p2 + (c1 >>> 16);
    let c3 = h1 * p0 + l1 * p2 + (c2 >>> 16);

    c0 = c0 & 0xffff;
    c1 = c1 & 0xffff;
    c2 = c2 & 0xffff;
    c3 = c3 & 0xffff;

    low = ((c1 << 16) | c0) >>> 0;
    high = ((c3 << 16) | c2) >>> 0;
  }

  return hex32(high) + hex32(low);
}

function hex32(n: number): string {
  return (n >>> 0).toString(16).padStart(8, "0");
}

/** UTF-8 encode without depending on TextEncoder being present. */
function utf8Bytes(input: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = (code - 0xd800) * 0x400 + (next - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return out;
}

/** The digest written into a frozen report version record. */
export function contentDigest(body: unknown): string {
  return "fnv1a64:" + fnv1a64(canonicalJson(body));
}
