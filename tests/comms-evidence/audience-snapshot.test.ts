/**
 * The audience snapshot and the deterministic command keys that carry it.
 */
import { describe, expect, it } from "vitest";
import type { AudienceSnapshot } from "../../src/features/comms-evidence/audience";
import {
  UNANCHORED_BASIS_SEQ,
  UNSNAPSHOTTED_AUDIENCE_NOTE,
  decodeAudienceSnapshot,
  describeAudience,
  encodeAudienceSnapshot,
} from "../../src/features/comms-evidence/audience";
import {
  canonicalJson,
  idempotencyKey,
} from "../../src/features/comms-evidence/idempotency";

const snapshot: AudienceSnapshot = {
  kind: "position_band",
  label: "Positions CR-0301 to CR-0340",
  basisSeq: 455,
  size: 40,
  members: ["CR-0301", "CR-0302", "CR-0303"],
  membersComplete: true,
  capturedBy: "R. Okafor, launch supervisor",
};

describe("the audience snapshot", () => {
  it("round-trips without loss", () => {
    expect(decodeAudienceSnapshot(encodeAudienceSnapshot(snapshot))).toEqual(snapshot);
  });

  it("encodes identically every time, so the record cannot drift", () => {
    expect(encodeAudienceSnapshot(snapshot)).toBe(encodeAudienceSnapshot({ ...snapshot }));
  });

  it("reports a free-text audience as unsnapshotted rather than dressing it up", () => {
    expect(decodeAudienceSnapshot("everyone at the back")).toBeNull();
    const described = describeAudience("everyone at the back");
    expect(described.snapshot).toBeNull();
    expect(described.label).toBe("everyone at the back");
    expect(described.note).toBe(UNSNAPSHOTTED_AUDIENCE_NOTE);
  });

  it("refuses a corrupted snapshot instead of guessing", () => {
    expect(decodeAudienceSnapshot("stanchion.audience.v1:{not json")).toBeNull();
    expect(decodeAudienceSnapshot('stanchion.audience.v1:{"kind":"nope","label":"x","basisSeq":1}')).toBeNull();
  });

  it("says when membership was never anchored to a recorded sequence", () => {
    const described = describeAudience(
      encodeAudienceSnapshot({ ...snapshot, basisSeq: UNANCHORED_BASIS_SEQ }),
    );
    expect(described.note).toMatch(/not anchored to a recorded sequence/);
  });

  it("says when a member list was only partial", () => {
    const described = describeAudience(
      encodeAudienceSnapshot({ ...snapshot, membersComplete: false }),
    );
    expect(described.note).toMatch(/partial membership/);
  });

  it("never reports a size of zero for an unresolved segment", () => {
    const described = describeAudience(
      encodeAudienceSnapshot({ ...snapshot, size: null, members: [], membersComplete: false }),
    );
    expect(described.note).toMatch(/size not resolved/);
    expect(described.note).not.toMatch(/0 parties/);
  });
});

describe("command keys", () => {
  it("are stable regardless of key order in the payload", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(
      idempotencyKey("AttemptDispatch", "lch_1", 0, { broadcastId: "bc_1", adapter: "SIMULATED" }),
    ).toBe(
      idempotencyKey("AttemptDispatch", "lch_1", 0, { adapter: "SIMULATED", broadcastId: "bc_1" }),
    );
  });

  it("change when a deliberate second attempt follows a recorded one", () => {
    const payload = { broadcastId: "bc_1", adapter: "SIMULATED" };
    expect(idempotencyKey("AttemptDispatch", "lch_1", 0, payload)).not.toBe(
      idempotencyKey("AttemptDispatch", "lch_1", 2, payload),
    );
  });

  it("are derived only from the content, never from a clock or a random source", () => {
    const first = idempotencyKey("ApproveBroadcastDraft", "lch_1", 3, { audience: "a", body: "b" });
    const second = idempotencyKey("ApproveBroadcastDraft", "lch_1", 3, { audience: "a", body: "b" });
    expect(first).toBe(second);
  });
});
