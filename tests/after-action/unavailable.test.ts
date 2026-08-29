/**
 * "0 minutes average wait" and "we did not measure the wait" are different
 * claims, and only one of them is true.
 *
 * Every assertion here is about the difference between a measured zero and an
 * absent value, and about the rendered text a reader actually sees.
 */
import { describe, expect, it } from "vitest";
import { createFixtureSource } from "../../src/features/after-action/fixture/source";
import {
  FIXTURE_LAUNCH_ID,
  FIXTURE_REPORT_VERSIONS,
  checkedInMetric,
  goldenConsoleAsOf,
  waitMetric,
} from "../../src/features/after-action/fixture/timeline";
import { loadFrozenReport } from "../../src/features/after-action/report-model";
import { DEMO_AUTHORED_AAR } from "../../src/features/after-action/aar-model";
import { findFigure } from "../../src/features/after-action/report-types";
import type { ReportFigure } from "../../src/features/after-action/report-types";
import {
  formatMetricNumber,
  metricText,
  numberMetricText,
  unavailableText,
} from "../../src/features/after-action/metrics";
import type { Metric } from "../../src/kernel/ports/provenance";
import { isMeasured, measured, unavailable } from "../../src/kernel/ports/provenance";
import { waitDistributionMetric } from "../../src/features/after-action/wait-stats";

const V1 = { ...FIXTURE_REPORT_VERSIONS[0] };

/** The text a reader sees in the value slot, for either kind of figure. */
function renderedText(figure: ReportFigure): string {
  return figure.value.kind === "number"
    ? numberMetricText(figure.value.metric, figure.value.format)
    : metricText(figure.value.metric);
}

function present(metric: Metric<unknown>): boolean {
  return isMeasured(metric);
}

function absentNote(metric: Metric<unknown>): string {
  return isMeasured(metric) ? "" : (metric.note ?? "");
}

/** Figures the frozen contract has nowhere to record. All must read unavailable. */
const MUST_BE_UNAVAILABLE = [
  "queue.peak",
  "queue.scanned",
  "queue.admitted",
  "staffing.clockedHours",
  "comms.deliveryConfirmed",
  "attendance.firstArrivalClock",
  "approvals.withdrawalApprover",
  "overrides.staffOverrides",
] as const;

describe("a missing figure says so rather than reading as zero", () => {
  it("renders every unsupported figure as unavailable, with a reason, never as 0", async () => {
    const report = await loadFrozenReport(
      createFixtureSource(),
      FIXTURE_LAUNCH_ID,
      V1,
      DEMO_AUTHORED_AAR,
    );
    for (const id of MUST_BE_UNAVAILABLE) {
      const figure = findFigure(report.sections, id);
      expect(figure, id).not.toBeNull();
      if (figure === null) continue;
      expect(present(figure.value.metric), id).toBe(false);
      const text = renderedText(figure);
      expect(text, id).toContain("unavailable");
      expect(text, id).not.toBe("0");
      expect(text, id).not.toContain("0 ");
      // The absence carries a reason a reader can act on.
      expect(absentNote(figure.value.metric), id).not.toBe("");
    }
  });

  it("still reports a genuine zero as a measured zero", async () => {
    const report = await loadFrozenReport(
      createFixtureSource(),
      FIXTURE_LAUNCH_ID,
      V1,
      DEMO_AUTHORED_AAR,
    );
    const overrides = findFigure(report.sections, "overrides.firmExceptions");
    expect(overrides).not.toBeNull();
    if (overrides === null) return;
    expect(present(overrides.value.metric)).toBe(true);
    expect(renderedText(overrides)).toBe("0");

    const s1 = findFigure(report.sections, "incidents.S1");
    expect(s1 === null ? false : present(s1.value.metric)).toBe(true);
    expect(s1 === null ? "" : renderedText(s1)).toBe("0");
  });

  it("reports no headcount before the first check-in batch rather than a headcount of zero", () => {
    const early = checkedInMetric(10);
    expect(isMeasured(early)).toBe(false);
    expect(metricText(formatMetricNumber(early))).toBe("unavailable — not measured");
    if (!isMeasured(early)) {
      expect(early.note ?? "").toContain("not a headcount of zero");
    }

    const later = checkedInMetric(471);
    expect(isMeasured(later)).toBe(true);
    expect(numberMetricText(later)).toBe("684");
  });

  it("reports no wait distribution before any sample was taken", () => {
    const before = waitMetric(100);
    expect(isMeasured(before)).toBe(false);
    const after = waitMetric(471);
    expect(isMeasured(after)).toBe(true);
  });

  it("refuses to shape a distribution from too few samples", () => {
    const thin = waitDistributionMetric([12, 14], [355]);
    expect(isMeasured(thin)).toBe(false);
    if (!isMeasured(thin)) {
      expect(thin.reason).toBe("insufficient_data");
      expect(unavailableText(thin)).toBe("unavailable — insufficient data");
    }

    const none = waitDistributionMetric([], [355]);
    expect(isMeasured(none)).toBe(false);
    if (!isMeasured(none)) expect(none.reason).toBe("not_measured");
  });

  it("distinguishes an empty inventory state from an unrecorded one", () => {
    const state = goldenConsoleAsOf(471);
    // A state holding no units is a recorded count of zero.
    expect(state.inventory.byState.redeemed).toBe(0);
    // A physical count that has never happened is null, not zero seconds old.
    expect(goldenConsoleAsOf(50).inventory.countAgeSec).toBeNull();
    expect(state.inventory.countAgeSec).not.toBeNull();
  });

  it("gives an unavailable metric no value to format", () => {
    const absent = unavailable("not_applicable", "there is nothing here");
    const formatted = formatMetricNumber(absent, { decimals: 2 });
    expect(isMeasured(formatted)).toBe(false);
    expect(metricText(formatted)).toBe("unavailable — not applicable");

    const measuredZero = measured(0, "OBSERVED");
    expect(numberMetricText(measuredZero)).toBe("0");
  });
});
