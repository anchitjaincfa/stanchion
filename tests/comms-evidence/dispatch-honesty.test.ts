/**
 * The rule this workstream is judged on hardest: never claim delivery.
 *
 * Imports are relative rather than through the `@/` alias because there is no
 * vitest config in the repository and the alias would not resolve at test time.
 */
import { describe, expect, it } from "vitest";
import type { CommsProjection } from "../../src/contracts/projections";
import type { DispatchStatus } from "../../src/contracts/events";
import { measured, unavailable } from "../../src/kernel/ports/provenance";
import {
  DISPATCH_STATUS_COPY,
  DISPATCH_STATUS_ORDER,
  containsDeliveryClaim,
  dispatchStatusLabel,
} from "../../src/features/comms-evidence/status";
import {
  buildBroadcastRow,
  buildCommsCounters,
  buildCommsView,
  orderAttempts,
} from "../../src/features/comms-evidence/comms-view";
import { encodeAudienceSnapshot } from "../../src/features/comms-evidence/audience";

type Broadcast = CommsProjection["broadcasts"][number];
type Attempt = Broadcast["attempts"][number];

function attempt(seq: number, status: DispatchStatus, detail = ""): Attempt {
  return { seq, status, detail };
}

function broadcast(overrides: Partial<Broadcast> = {}): Broadcast {
  return {
    id: "bc_000001",
    audience: encodeAudienceSnapshot({
      kind: "position_band",
      label: "Positions CR-0301 to CR-0340",
      basisSeq: 455,
      size: 40,
      members: ["CR-0301", "CR-0302"],
      membersComplete: true,
      capturedBy: "R. Okafor, launch supervisor",
    }),
    body: "The product limit has changed for this part of the line.",
    approvedBy: "R. Okafor, launch supervisor",
    status: "approved",
    adapter: null,
    attempts: [],
    ...overrides,
  };
}

function projection(overrides: Partial<CommsProjection> = {}): CommsProjection {
  return {
    broadcasts: [broadcast()],
    deliveryConfirmed: unavailable(
      "not_applicable",
      "No adapter here can confirm receipt. Acceptance by a gateway is not delivery.",
    ),
    failed: 0,
    manualAnnouncementsObserved: 0,
    staffAcknowledgements: 0,
    ...overrides,
  };
}

describe("the dispatch vocabulary", () => {
  it("is closed and matches the frozen contract", () => {
    expect([...DISPATCH_STATUS_ORDER].sort()).toEqual(
      [
        "accepted_delivery_unverified",
        "acknowledged",
        "announced_manually",
        "approved",
        "attempted",
        "drafted",
        "failed",
      ].sort(),
    );
    for (const status of DISPATCH_STATUS_ORDER) {
      expect(DISPATCH_STATUS_COPY[status].status).toBe(status);
    }
  });

  it("never renders a delivery claim in any label or explanation", () => {
    for (const status of DISPATCH_STATUS_ORDER) {
      const copy = DISPATCH_STATUS_COPY[status];
      expect(containsDeliveryClaim(copy.label)).toBe(false);
      expect(containsDeliveryClaim(copy.meaning)).toBe(false);
      expect(copy.label).not.toMatch(/delivered/i);
      expect(copy.meaning).not.toMatch(/delivered/i);
    }
  });

  it("renders a simulated acceptance as accepted, delivery unverified", () => {
    expect(dispatchStatusLabel("accepted_delivery_unverified")).toBe(
      "accepted — delivery unverified",
    );
    expect(DISPATCH_STATUS_COPY.accepted_delivery_unverified.tone).not.toBe("observed");
    expect(DISPATCH_STATUS_COPY.accepted_delivery_unverified.evidence).toBe(
      "adapter_acceptance",
    );
  });
});

describe("a simulated acceptance", () => {
  const row = buildBroadcastRow(
    broadcast({
      status: "accepted_delivery_unverified",
      adapter: "SIMULATED",
      attempts: [
        attempt(460, "attempted", "SIMULATED adapter invoked"),
        attempt(461, "accepted_delivery_unverified", "adapter returned accepted"),
      ],
    }),
  );

  it("never renders as delivered anywhere in the row", () => {
    const rendered = JSON.stringify(row);
    expect(rendered).not.toMatch(/delivered/i);
    expect(containsDeliveryClaim(rendered)).toBe(false);
  });

  it("says out loud that receipt is unknown", () => {
    expect(row.statusLabel).toBe("accepted — delivery unverified");
    expect(row.evidence).toBe("adapter_acceptance");
    expect(row.evidenceSummary).toMatch(/No person has been observed receiving it/);
  });
});

describe("attempt evidence", () => {
  const failedThenAnnounced = broadcast({
    status: "announced_manually",
    adapter: "SIMULATED",
    attempts: [
      attempt(470, "attempted", "SIMULATED adapter invoked"),
      attempt(471, "failed", "adapter returned an error"),
      attempt(474, "announced_manually", "announced at the switchback"),
    ],
  });

  it("keeps a failed attempt on the record after a later manual announcement", () => {
    const row = buildBroadcastRow(failedThenAnnounced);
    expect(row.attempts).toHaveLength(3);
    expect(row.attempts.map((a) => a.status)).toEqual([
      "attempted",
      "failed",
      "announced_manually",
    ]);
    expect(row.hasFailedAttempt).toBe(true);
    expect(row.failedAttemptCount).toBe(1);
    expect(row.manualAnnouncementLogged).toBe(true);
    expect(row.needsManualAnnouncement).toBe(false);
  });

  it("orders by recorded sequence and not by arrival", () => {
    const scrambled: readonly Attempt[] = [
      attempt(474, "announced_manually"),
      attempt(470, "attempted"),
      attempt(471, "failed"),
    ];
    expect(orderAttempts(scrambled).map((a) => a.seq)).toEqual([470, 471, 474]);
  });

  it("raises a manual-announcement recovery path while a failure stands alone", () => {
    const failing = broadcast({
      id: "bc_000002",
      status: "failed",
      adapter: "SIMULATED",
      attempts: [attempt(470, "attempted"), attempt(471, "failed", "adapter error")],
    });
    expect(buildBroadcastRow(failing).needsManualAnnouncement).toBe(true);

    const view = buildCommsView(projection({ broadcasts: [broadcast(), failing] }));
    expect(view.broadcasts).toHaveLength(2);
    expect(view.unannouncedFailures.map((b) => b.id)).toEqual(["bc_000002"]);
  });
});

describe("the aggregate counters", () => {
  it("renders confirmed receipts as unavailable rather than zero", () => {
    const counters = buildCommsCounters(projection());
    const receipts = counters.find((c) => c.key === "receipts");
    expect(receipts).toBeDefined();
    expect(receipts?.display.available).toBe(false);
    expect(receipts?.display.text).toBe("unavailable");
    expect(receipts?.display.text).not.toBe("0");
    expect(receipts?.display.note).toMatch(/not applicable/);
  });

  it("still renders a genuinely measured zero as zero", () => {
    const counters = buildCommsCounters(
      projection({ deliveryConfirmed: measured(0, "OBSERVED") }),
    );
    const receipts = counters.find((c) => c.key === "receipts");
    expect(receipts?.display.available).toBe(true);
    expect(receipts?.display.text).toBe("0");
  });

  it("counts failures without ever clearing them", () => {
    const counters = buildCommsCounters(projection({ failed: 2 }));
    const failed = counters.find((c) => c.key === "failed");
    expect(failed?.display.text).toBe("2");
    expect(failed?.explanation).toMatch(/Permanent/);
  });

  it("carries no delivery claim in any counter string", () => {
    const counters = buildCommsCounters(projection());
    expect(containsDeliveryClaim(JSON.stringify(counters))).toBe(false);
  });
});
