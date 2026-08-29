/**
 * The media register: a list of external links, and a consent trail that only
 * ever grows.
 */
import { describe, expect, it } from "vitest";
import type { MediaProjection } from "../../src/contracts/projections";
import type { MediaEvidence, MediaEvidenceEntry } from "../../src/features/comms-evidence/read-model";
import { parseMediaEvidence, parseMediaProjection } from "../../src/features/comms-evidence/read-model";
import {
  CAPTURE_TIME_UNRECORDED,
  HISTORY_NOT_EXPOSED,
  appendConsentChange,
  buildMediaView,
  currentConsent,
  mayIncludeInReport,
} from "../../src/features/comms-evidence/media-view";

function projection(overrides: Partial<MediaProjection> = {}): MediaProjection {
  return {
    items: [
      {
        id: "med_000001",
        url: "https://frames.example.com/cinder-rook/switchback-0641.jpg",
        capturer: "J. Ellery, crowd manager",
        zoneId: "switchback-2",
        mediaType: "photo",
        consent: "cleared",
        includedInReport: true,
      },
    ],
    note: "Only media with a cleared consent state is eligible for the launch report.",
    ...overrides,
  };
}

describe("consent", () => {
  it("only clears an item for the report when consent is cleared", () => {
    expect(mayIncludeInReport("cleared")).toBe(true);
    expect(mayIncludeInReport("unknown")).toBe(false);
    expect(mayIncludeInReport("restricted")).toBe(false);
    expect(mayIncludeInReport("rejected")).toBe(false);
  });

  it("withdrawal appends and never removes", () => {
    const first: MediaEvidenceEntry = {
      seq: 300,
      from: null,
      to: "cleared",
      actor: "J. Ellery",
      reason: "verbal consent at the media pen",
    };
    const withdrawal: MediaEvidenceEntry = {
      seq: 512,
      from: "cleared",
      to: "rejected",
      actor: "J. Ellery",
      reason: "subject withdrew consent by email the next morning",
    };

    const history = appendConsentChange([first], withdrawal);
    expect(history).toHaveLength(2);
    expect(history[0]).toEqual(first);
    expect(history[1]).toEqual(withdrawal);
    expect(currentConsent(history)).toBe("rejected");
    expect(currentConsent([])).toBe("unknown");
  });

  it("keeps the earlier cleared state visible after a withdrawal", () => {
    const evidence: Record<string, MediaEvidence> = {
      med_000001: {
        capturedAt: null,
        registeredAtSeq: 300,
        consentHistory: [
          { seq: 512, from: "cleared", to: "rejected", actor: "J. Ellery", reason: "withdrawn" },
          { seq: 300, from: null, to: "cleared", actor: "J. Ellery", reason: "verbal consent" },
        ],
        shareAttempts: null,
      },
    };
    const view = buildMediaView(projection({ items: [{ ...projection().items[0], consent: "rejected" }] }), evidence);
    const row = view.items[0];
    expect(row.consentHistory).not.toBeNull();
    expect(row.consentHistory).toHaveLength(2);
    expect(row.consentHistory?.map((h) => h.seq)).toEqual([300, 512]);
    expect(row.consentHistory?.[0].text).toBe("no recorded state → cleared");
    expect(row.consentHistory?.[1].text).toBe("cleared → withdrawn or refused");
  });

  it("flags an item cited in the report without cleared consent", () => {
    const view = buildMediaView(
      projection({
        items: [{ ...projection().items[0], consent: "rejected", includedInReport: true }],
      }),
    );
    expect(view.conflicts).toHaveLength(1);
    expect(view.items[0].conflict).toMatch(/Resolve this before the report is frozen/);
  });
});

describe("what the register does not claim", () => {
  it("says the capture time was never recorded rather than inventing one", () => {
    const view = buildMediaView(projection());
    expect(view.items[0].capturedAtRecorded).toBe(false);
    expect(view.items[0].capturedAt).toBe(CAPTURE_TIME_UNRECORDED);
  });

  it("distinguishes an empty trail from a trail that is not exposed", () => {
    const notExposed = buildMediaView(projection());
    expect(notExposed.items[0].consentHistory).toBeNull();
    expect(notExposed.items[0].shareAttempts).toBeNull();

    const exposedButEmpty = buildMediaView(projection(), {
      med_000001: {
        capturedAt: null,
        registeredAtSeq: 300,
        consentHistory: [],
        shareAttempts: [],
      },
    });
    expect(exposedButEmpty.items[0].consentHistory).toEqual([]);
    expect(exposedButEmpty.items[0].shareAttempts).toEqual([]);
    expect(HISTORY_NOT_EXPOSED).toMatch(/absence here is not evidence/);
  });

  it("never claims a share attempt reached anyone", () => {
    const view = buildMediaView(projection(), {
      med_000001: {
        capturedAt: null,
        registeredAtSeq: 300,
        consentHistory: null,
        shareAttempts: [
          {
            seq: 600,
            recipient: "brand press office",
            outcome: "accepted_delivery_unverified",
            detail: "link emailed by the SIMULATED adapter",
          },
        ],
      },
    });
    expect(view.items[0].shareAttempts?.[0].label).toBe("accepted — delivery unverified");
    expect(JSON.stringify(view)).not.toMatch(/delivered/i);
  });

  it("names the host so nobody mistakes the link for a stored file", () => {
    const view = buildMediaView(projection());
    expect(view.items[0].host).toBe("frames.example.com");
    expect(view.externalHostingNote).toMatch(/does not store the file/);
  });
});

describe("parsing", () => {
  it("keeps only the contract fields and defaults consent to unknown", () => {
    const parsed = parseMediaProjection({
      items: [{ id: "med_1", url: "https://example.com/a.jpg", consent: "nonsense" }],
      note: "n",
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.items[0].consent).toBe("unknown");
    expect(parsed?.items[0].includedInReport).toBe(false);
  });

  it("reports no evidence sidecar rather than an empty one when the key is absent", () => {
    const evidence = parseMediaEvidence({
      items: [{ id: "med_1", url: "https://example.com/a.jpg" }],
    });
    expect(evidence["med_1"].consentHistory).toBeNull();
    expect(evidence["med_1"].shareAttempts).toBeNull();
    expect(evidence["med_1"].capturedAt).toBeNull();
  });
});
