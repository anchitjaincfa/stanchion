/**
 * Reconstructing queue positions from the ledger, and the idempotency keys the
 * command client derives from an intent.
 */
import { describe, expect, it } from "vitest";
import { buildQueueModel, counterFromCode } from "../../src/features/live-ops/lib/queue-model";
import { buildIdempotencyKey, stableStringify } from "../../src/features/live-ops/lib/idempotency";

describe("buildQueueModel", () => {
  const model = buildQueueModel({
    codePrefix: "CR",
    firstCounter: 1,
    lastCounter: 6,
    codeWidth: 4,
    contiguousFirmThrough: "CR-0003",
    firmExceptions: ["CR-0006"],
    atRisk: ["CR-0002"],
    assumedPartySize: 2,
  });

  it("marks everything inside the contiguous frontier as firm", () => {
    expect(model.positions.slice(0, 3).every((p) => p.holdsFirmPromise)).toBe(true);
    expect(model.firmThroughCounter).toBe(3);
  });

  it("marks an approved override as holding a promise without extending the frontier", () => {
    const exception = model.positions[5];
    expect(exception.credentialCode).toBe("CR-0006");
    expect(exception.holdsFirmPromise).toBe(true);
    // The frontier is still 3: an exception never moves it.
    expect(model.firmThroughCounter).toBe(3);
  });

  it("treats an at-risk promise as still holding reserved units", () => {
    const atRisk = model.positions[1];
    expect(atRisk.credentialCode).toBe("CR-0002");
    expect(atRisk.holdsFirmPromise).toBe(true);
  });

  it("leaves positions beyond the frontier unpromised", () => {
    expect(model.positions[3].holdsFirmPromise).toBe(false);
    expect(model.positions[4].holdsFirmPromise).toBe(false);
  });

  it("carries the party-size assumption forward as a stated assumption", () => {
    expect(model.positions[0].partySize).toBe(2);
    expect(model.assumption).toContain("Party size assumed at 2");
  });

  it("survives a null frontier", () => {
    const none = buildQueueModel({
      codePrefix: "CR",
      firstCounter: 1,
      lastCounter: 2,
      codeWidth: 4,
      contiguousFirmThrough: null,
      firmExceptions: [],
      atRisk: [],
      assumedPartySize: 1,
    });
    expect(none.firmThroughCounter).toBeNull();
    expect(none.positions.every((p) => !p.holdsFirmPromise)).toBe(true);
  });
});

describe("counterFromCode", () => {
  it("reads the trailing counter", () => {
    expect(counterFromCode("CR-0340")).toBe(340);
  });

  it("returns null for something that is not a code", () => {
    expect(counterFromCode("CR")).toBeNull();
  });
});

describe("idempotency keys", () => {
  it("is stable for the same intent regardless of key order", () => {
    const a = buildIdempotencyKey({
      launchId: "l1",
      commandType: "ApproveCutoff",
      basisSeq: 455,
      attempt: 1,
      payload: { throughCredentialCode: "CR-0264", reason: "stock withdrawn" },
    });
    const b = buildIdempotencyKey({
      launchId: "l1",
      commandType: "ApproveCutoff",
      basisSeq: 455,
      attempt: 1,
      payload: { reason: "stock withdrawn", throughCredentialCode: "CR-0264" },
    });
    expect(a).toBe(b);
  });

  it("differs when the payload differs", () => {
    const a = buildIdempotencyKey({
      launchId: "l1",
      commandType: "ApproveCutoff",
      basisSeq: 455,
      attempt: 1,
      payload: { throughCredentialCode: "CR-0264" },
    });
    const b = buildIdempotencyKey({
      launchId: "l1",
      commandType: "ApproveCutoff",
      basisSeq: 455,
      attempt: 1,
      payload: { throughCredentialCode: "CR-0265" },
    });
    expect(a).not.toBe(b);
  });

  it("lets a deliberate repeat through via the attempt counter", () => {
    const first = buildIdempotencyKey({
      launchId: "l1",
      commandType: "RecordCounter",
      basisSeq: 10,
      attempt: 1,
      payload: { zoneId: "z", direction: "in", count: 5 },
    });
    const second = buildIdempotencyKey({
      launchId: "l1",
      commandType: "RecordCounter",
      basisSeq: 10,
      attempt: 2,
      payload: { zoneId: "z", direction: "in", count: 5 },
    });
    expect(first).not.toBe(second);
  });

  it("sorts object keys and drops undefined when fingerprinting", () => {
    expect(stableStringify({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(stableStringify({ a: 1, b: undefined })).toBe('{"a":1}');
    expect(stableStringify([1, "x", null])).toBe('[1,"x",null]');
  });
});
