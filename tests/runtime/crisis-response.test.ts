/**
 * Regression for CONFIRMED #2: ExecuteCrisisResponse turned an eligibility
 * cutoff into a service promise, and its PolicyVersionPublished event dropped
 * every existing policy term to its schema default.
 *
 * `buildCrisisResponseEvents` and `policySnapshotFromEvents` are pure and
 * exported specifically so both halves of the fix can be locked down without
 * a database.
 */
import { describe, expect, it } from "vitest";
import type { HandlerCtx, PolicySnapshot } from "../../src/server/command-bus";
import { buildCrisisResponseEvents, policySnapshotFromEvents } from "../../src/server/command-bus";
import { sequentialIdFactory } from "../../src/kernel/ports/id-factory";

function ctx(): HandlerCtx {
  return {
    nowIso: "2026-08-29T17:20:00.000Z",
    ids: sequentialIdFactory(),
    actorId: "sup_1",
    role: "supervisor",
    tenantId: "tenant_cinder",
    launchId: "launch-1",
  };
}

const FULL_POLICY: PolicySnapshot = {
  perPersonLimit: 2,
  idCheckRequired: true,
  wristbandRequired: false,
  minorsPolicy: "Accompanied minors only.",
  reentryPolicy: "No re-entry once admitted.",
  resalePolicy: "Resale voids the credential.",
  weatherPolicy: "Outdoor queue moves under cover at the operator's discretion.",
  promiseGracePeriodMin: 20,
  publicRules: ["One per person.", "ID required."],
  signageLines: ["Line starts here."],
};

function findEvent(events: ReturnType<typeof buildCrisisResponseEvents>, type: string) {
  return events.find((e) => e.type === type) ?? null;
}

describe("policySnapshotFromEvents", () => {
  it("returns null when no policy has ever been published", () => {
    expect(policySnapshotFromEvents([])).toBeNull();
    expect(policySnapshotFromEvents([{ type: "LaunchCreated", payload: {} }])).toBeNull();
  });

  it("reads the LAST published policy's complete terms, not the first", () => {
    const snapshot = policySnapshotFromEvents([
      { type: "PolicyVersionPublished", payload: { version: 1, perPersonLimit: 1, promiseGracePeriodMin: 5 } },
      { type: "PolicyVersionPublished", payload: { version: 2, perPersonLimit: 2, promiseGracePeriodMin: 20 } },
      { type: "InventoryWithdrawn", payload: {} },
    ]);
    expect(snapshot?.perPersonLimit).toBe(2);
    expect(snapshot?.promiseGracePeriodMin).toBe(20);
  });
});

describe("buildCrisisResponseEvents", () => {
  const input = { cutoffThrough: "CR-0248", holdZoneId: "entry", policyVersion: 4 };

  it("CONFIRMED #2(a): never announces the cutoff as service rendered", () => {
    const events = buildCrisisResponseEvents(input, FULL_POLICY, ctx());
    const broadcast = findEvent(events, "BroadcastDraftApproved");
    const station = findEvent(events, "StationScriptVersionPublished");
    const body = String(broadcast?.payload.body ?? "");
    const lines = (station?.payload.lines as readonly string[] | undefined) ?? [];

    // The old wording:
    expect(body).not.toMatch(/remain served/i);
    expect(lines.join(" ")).not.toMatch(/are still served/i);

    // The fixed wording is explicit that this is eligibility, not service.
    expect(body).toMatch(/eligible/i);
    expect(body).not.toMatch(/reserved/i);
    expect(lines.some((l) => /eligible/i.test(l))).toBe(true);
  });

  it("CONFIRMED #2(a): does not force a guest pass into waiting_firm_promise for the cutoff position", () => {
    const events = buildCrisisResponseEvents(input, FULL_POLICY, ctx());
    expect(findEvent(events, "GuestPassStateChanged")).toBeNull();
  });

  it("CONFIRMED #2(b): the new PolicyVersionPublished carries the COMPLETE prior policy forward", () => {
    const events = buildCrisisResponseEvents(input, FULL_POLICY, ctx());
    const published = findEvent(events, "PolicyVersionPublished");
    expect(published).not.toBeNull();
    const p = published?.payload ?? {};
    expect(p.version).toBe(4);
    expect(p.supersedes).toBe(3);
    // Every term from the prior policy, untouched.
    expect(p.perPersonLimit).toBe(FULL_POLICY.perPersonLimit);
    expect(p.idCheckRequired).toBe(FULL_POLICY.idCheckRequired);
    expect(p.wristbandRequired).toBe(FULL_POLICY.wristbandRequired);
    expect(p.minorsPolicy).toBe(FULL_POLICY.minorsPolicy);
    expect(p.reentryPolicy).toBe(FULL_POLICY.reentryPolicy);
    expect(p.resalePolicy).toBe(FULL_POLICY.resalePolicy);
    expect(p.weatherPolicy).toBe(FULL_POLICY.weatherPolicy);
    expect(p.promiseGracePeriodMin).toBe(FULL_POLICY.promiseGracePeriodMin);
    expect(p.publicRules).toEqual(FULL_POLICY.publicRules);
    expect(p.signageLines).toEqual(FULL_POLICY.signageLines);
  });

  it("a policy with a zero grace period is carried forward as zero, not silently defaulted elsewhere", () => {
    const zeroGrace: PolicySnapshot = { ...FULL_POLICY, promiseGracePeriodMin: 0 };
    const events = buildCrisisResponseEvents(input, zeroGrace, ctx());
    const published = findEvent(events, "PolicyVersionPublished");
    expect(published?.payload.promiseGracePeriodMin).toBe(0);
  });

  it("still produces exactly one atomic response: every event carries the same response/broadcast id pairing", () => {
    const events = buildCrisisResponseEvents(input, FULL_POLICY, ctx());
    const started = findEvent(events, "ResponseExecutionStarted");
    const completed = findEvent(events, "ResponseExecutionCompleted");
    expect(started?.payload.responseId).toBe(completed?.payload.responseId);
    const broadcastId = findEvent(events, "BroadcastDraftApproved")?.payload.broadcastId;
    expect(completed?.payload.broadcastId).toBe(broadcastId);
  });
});
