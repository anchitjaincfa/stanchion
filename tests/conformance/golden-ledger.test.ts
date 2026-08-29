/**
 * End-to-end golden check: the real fixture through the real ledger.
 *
 * The workstream suites test their own modules; this one asserts the seam
 * between them, which is where every integration bug in this build actually
 * lived — payload shapes that one agent wrote and another read.
 */
import { describe, expect, it } from "vitest";
import { generateFixture } from "@/demo/fixture";
import { computeLedger } from "@/features/promise/ledger";
import type { OperationalEvent } from "@/contracts/events";

const ALL = generateFixture() as unknown as OperationalEvent[];

function ledgerAt(seq: number) {
  const events = ALL.filter((e) => e.seq <= seq);
  const last = events[events.length - 1];
  return computeLedger({
    events,
    nowIso: last?.recordedAt ?? "2026-08-29T17:20:00.000Z",
    closeTimeIso: "2026-08-30T02:00:00.000Z",
    closeCushionMin: 15,
  });
}

describe("golden markers", () => {
  it("358 — open baseline: every promise is firm", () => {
    const l = ledgerAt(358);
    expect(l.contiguousFirmThrough).toBe("CR-0340");
    expect(l.atRiskCount).toBe(0);
    expect(l.inventoryUncertain).toBe(false);
  });

  it("455 — inventory crisis: the frontier retreats and 92 go at risk", () => {
    const l = ledgerAt(455);
    expect(l.contiguousFirmThrough).toBe("CR-0248");
    // Not 60. The 76-unit withdrawal came from a 108-unit pool backing 92
    // promises, and units were never serial-bound to guests, so the system
    // cannot honestly say which 32 remain backed. At risk means backing is
    // impaired or uncertain, not "definitely unserviceable".
    expect(l.atRiskCount).toBe(92);
    expect(l.inventoryUncertain).toBe(true);
  });

  it("a forecast is never reported as a commitment", () => {
    const l = ledgerAt(455);
    expect(l.forecast.throughputMethod).toContain("ESTIMATE");
  });
});
