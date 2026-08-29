/**
 * Credential identity, lifecycle and offline reconciliation.
 */
import { describe, expect, it } from "vitest";
import {
  allowedTransitions,
  blockCapacity,
  buildIdCheckAttestation,
  canTransition,
  checkDigit,
  credentialCode,
  displayCode,
  findIdentityDocumentFields,
  parseDisplayCode,
  reconcileDisplayCodes,
  replaceCredential,
  validateBlockAllocation,
  type CredentialRecord,
  type TokenBlock,
} from "../../src/features/live-ops/lib/credential";

function record(overrides: Partial<CredentialRecord> = {}): CredentialRecord {
  return {
    launchId: "cinder-rook-la",
    blockId: "CR-A",
    counter: 7,
    code: credentialCode("CR", 7),
    display: displayCode("CR", 7),
    state: "present",
    partySize: 2,
    accessibleLane: false,
    replacedByCode: null,
    replacesCode: null,
    history: [{ atSeq: 100, from: null, to: "issued", actorId: "R. Okafor", reason: null }],
    ...overrides,
  };
}

describe("display codes", () => {
  it("pads the counter and appends a check digit", () => {
    expect(credentialCode("CR", 1)).toBe("CR-0001");
    expect(displayCode("CR", 1)).toBe("CR-0001-" + String(checkDigit("CR-0001")));
  });

  it("round-trips a well-formed display code", () => {
    const parsed = parseDisplayCode(displayCode("CR", 340));
    expect(parsed.ok).toBe(true);
    expect(parsed.credentialCode).toBe("CR-0340");
    expect(parsed.counter).toBe(340);
  });

  it("rejects a mis-transcribed code instead of matching somebody else's credential", () => {
    const good = displayCode("CR", 42);
    const digit = Number(good.slice(-1));
    const bad = good.slice(0, -1) + String((digit + 1) % 10);
    const parsed = parseDisplayCode(bad);
    expect(parsed.ok).toBe(false);
    expect(parsed.problem).toBe("check_digit_mismatch");
    expect(parsed.credentialCode).toBeNull();
  });

  it("rejects a malformed code", () => {
    expect(parseDisplayCode("not a code").problem).toBe("malformed");
  });
});

describe("credential state machine", () => {
  it("allows the happy path one step at a time", () => {
    expect(canTransition("issued", "present").ok).toBe(true);
    expect(canTransition("present", "admitted").ok).toBe(true);
    expect(canTransition("admitted", "redeemed").ok).toBe(true);
  });

  it("refuses to skip the lifecycle", () => {
    const skipped = canTransition("issued", "redeemed");
    expect(skipped.ok).toBe(false);
    if (!skipped.ok) expect(skipped.problem).toBe("not_allowed");
  });

  it("refuses to move out of a terminal state", () => {
    for (const terminal of ["redeemed", "left", "void", "expired", "replaced"] as const) {
      const check = canTransition(terminal, "present");
      expect(check.ok).toBe(false);
      if (!check.ok) expect(check.problem).toBe("terminal");
      expect(allowedTransitions(terminal)).toEqual([]);
    }
  });

  it("treats a no-op as a rejection rather than a silent success", () => {
    const check = canTransition("present", "present");
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problem).toBe("no_change");
  });

  it("does not silently revive a departed guest", () => {
    // A returning guest follows the published re-entry policy with a new
    // credential; the old one stays terminal.
    expect(canTransition("left", "present").ok).toBe(false);
  });

  it("recovers a lost credential only through a replacement", () => {
    expect(canTransition("lost", "replaced").ok).toBe(true);
    expect(canTransition("lost", "admitted").ok).toBe(false);
  });
});

describe("replacement", () => {
  it("invalidates the old credential without erasing its history", () => {
    const original = record({ state: "lost" });
    const result = replaceCredential(
      original,
      { blockId: "CR-A", counter: 8, blockPrefix: "CR" },
      { atSeq: 420, actorId: "R. Okafor", reason: "Stub lost in the rain." },
    );

    expect(result.ok).toBe(true);
    const superseded = result.superseded;
    const replacement = result.replacement;
    if (superseded === null || replacement === null) throw new Error("expected both records");

    expect(superseded.state).toBe("replaced");
    expect(superseded.replacedByCode).toBe("CR-0008");
    // Every prior entry survives, and the replacement is appended.
    expect(superseded.history.length).toBe(original.history.length + 1);
    expect(superseded.history[0]).toEqual(original.history[0]);
    expect(superseded.history[1].from).toBe("lost");
    expect(superseded.history[1].reason).toContain("Stub lost in the rain.");

    expect(replacement.state).toBe("issued");
    expect(replacement.replacesCode).toBe(original.code);
    expect(replacement.partySize).toBe(original.partySize);
  });

  it("requires a reason", () => {
    const result = replaceCredential(
      record({ state: "lost" }),
      { blockId: "CR-A", counter: 8, blockPrefix: "CR" },
      { atSeq: 1, actorId: "R. Okafor", reason: "   " },
    );
    expect(result.ok).toBe(false);
    expect(result.superseded).toBeNull();
  });

  it("refuses to replace a terminal credential", () => {
    const result = replaceCredential(
      record({ state: "redeemed" }),
      { blockId: "CR-A", counter: 8, blockPrefix: "CR" },
      { atSeq: 1, actorId: "R. Okafor", reason: "anything" },
    );
    expect(result.ok).toBe(false);
  });
});

describe("ID-check attestation", () => {
  it("records that a check happened and nothing about the document", () => {
    const attestation = buildIdCheckAttestation({
      credentialCode: "CR-0007",
      policyVersion: 2,
      actorId: "R. Okafor",
      recordedAtSeq: 358,
    });
    expect(findIdentityDocumentFields(attestation)).toEqual([]);
    expect(attestation.statement).toContain("policy version 2");
    expect(attestation.statement).toContain("R. Okafor");
    expect(attestation.statement).toContain("358");
    expect(attestation.statement).toContain("No identity document was recorded");
  });

  it("finds identity fields wherever they are hidden", () => {
    const bad = { credentialCode: "CR-0007", proof: { documentNumber: "X1234", nested: [{ dob: "1990-01-01" }] } };
    const found = findIdentityDocumentFields(bad);
    expect(found).toContain("proof.documentNumber");
    expect(found).toContain("proof.nested[0].dob");
  });
});

describe("offline token blocks", () => {
  const blocks: TokenBlock[] = [
    { blockId: "CR-A", prefix: "CR", deviceId: "DEV-01", fromCounter: 1, toCounter: 120 },
    { blockId: "CR-B", prefix: "CR", deviceId: "DEV-02", fromCounter: 121, toCounter: 240 },
  ];

  it("accepts a non-overlapping allocation", () => {
    const validation = validateBlockAllocation(blocks);
    expect(validation.ok).toBe(true);
    expect(blockCapacity(blocks[0])).toBe(120);
  });

  it("rejects overlapping blocks on the same prefix", () => {
    const validation = validateBlockAllocation([
      ...blocks,
      { blockId: "CR-C", prefix: "CR", deviceId: "DEV-03", fromCounter: 100, toCounter: 200 },
    ]);
    expect(validation.ok).toBe(false);
    expect(validation.overlaps.length).toBe(2);
  });

  it("rejects an inverted range", () => {
    const validation = validateBlockAllocation([
      { blockId: "CR-X", prefix: "CR", deviceId: "DEV-09", fromCounter: 50, toCounter: 10 },
    ]);
    expect(validation.ok).toBe(false);
    expect(validation.invalid.length).toBe(1);
  });
});

describe("offline reconciliation", () => {
  it("quarantines BOTH when two devices submit the same display code", () => {
    const outcomes = reconcileDisplayCodes([
      { deviceId: "DEV-01", deviceSequence: 4, display: "CR-0121-9", partySize: 1 },
      { deviceId: "DEV-02", deviceSequence: 1, display: "CR-0121-9", partySize: 2 },
    ]);
    expect(outcomes.length).toBe(1);
    expect(outcomes[0].resolution).toBe("quarantine_both");
    expect(outcomes[0].submissions.length).toBe(2);
    expect(outcomes[0].note).toContain("does not pick a winner");
  });

  it("is idempotent on (device, device sequence)", () => {
    const submission = { deviceId: "DEV-01", deviceSequence: 4, display: "CR-0121-9", partySize: 1 };
    const outcomes = reconcileDisplayCodes([submission, submission]);
    const accepted = outcomes.filter((outcome) => outcome.resolution === "accepted");
    const ignored = outcomes.filter((outcome) => outcome.resolution === "duplicate_submission_ignored");
    expect(accepted.length).toBe(1);
    expect(ignored.length).toBe(1);
  });

  it("accepts a code issued by exactly one device, still provisionally", () => {
    const outcomes = reconcileDisplayCodes([
      { deviceId: "DEV-01", deviceSequence: 1, display: "CR-0001-5", partySize: 1 },
      { deviceId: "DEV-01", deviceSequence: 2, display: "CR-0002-8", partySize: 1 },
    ]);
    expect(outcomes.every((outcome) => outcome.resolution === "accepted")).toBe(true);
    expect(outcomes[0].note).toContain("provisional");
  });
});
