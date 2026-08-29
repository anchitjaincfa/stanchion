/**
 * Formatting must never strip provenance.
 *
 * The bug this guards against is one line of JSX: `{metric.value.toFixed(0)}`.
 * The number reaches the page, the tag stays behind in the model, and a
 * modelled estimate is printed in the same typeface as a recorded observation.
 */
import { describe, expect, it } from "vitest";
import {
  formatDuration,
  formatMetricNumber,
  formatNumber,
  mapMetric,
  metricTagLabel,
  metricText,
  provenanceDetail,
  withCaveat,
} from "../../src/features/after-action/metrics";
import type { Metric } from "../../src/kernel/ports/provenance";
import { isMeasured, measured, unavailable } from "../../src/kernel/ports/provenance";
import { createFixtureSource } from "../../src/features/after-action/fixture/source";
import { FIXTURE_LAUNCH_ID, FIXTURE_REPORT_VERSIONS } from "../../src/features/after-action/fixture/timeline";
import { loadFrozenReport } from "../../src/features/after-action/report-model";
import { DEMO_AUTHORED_AAR } from "../../src/features/after-action/aar-model";

describe("formatting carries the whole provenance record across", () => {
  it("keeps the tag, formula, input sequences, source, age and caveat", () => {
    const source = measured(19.5, "DERIVED", {
      formula: "median of recorded wait samples",
      inputSeqs: [355, 356],
      observationAgeSec: 320,
      source: "staff point samples",
      caveat: "not a census",
    });
    const formatted = formatMetricNumber(source, { decimals: 1, unit: "min" });

    expect(isMeasured(formatted)).toBe(true);
    if (!isMeasured(formatted)) return;
    expect(formatted.value).toBe("19.5 min");
    expect(formatted.provenance).toBe("DERIVED");
    expect(formatted.formula).toBe("median of recorded wait samples");
    expect(formatted.inputSeqs).toEqual([355, 356]);
    expect(formatted.observationAgeSec).toBe(320);
    expect(formatted.source).toBe("staff point samples");
    expect(formatted.caveat).toBe("not a census");
  });

  it("returns an unavailable metric unchanged rather than formatting a hole", () => {
    const absent = unavailable("insufficient_data", "only two samples");
    const formatted = formatMetricNumber(absent, { decimals: 2 });
    expect(formatted).toBe(absent);
    expect(metricText(formatted)).toBe("unavailable — insufficient data");
    expect(metricTagLabel(formatted)).toBe("UNAVAILABLE");
  });

  it("survives being mapped more than once", () => {
    const start = measured({ p90: 26 }, "DERIVED", { formula: "nearest rank", inputSeqs: [355] });
    const once = mapMetric(start, (v) => v.p90);
    const twice = mapMetric(once, (v) => v * 60);
    expect(isMeasured(twice)).toBe(true);
    if (!isMeasured(twice)) return;
    expect(twice.value).toBe(1560);
    expect(twice.provenance).toBe("DERIVED");
    expect(twice.inputSeqs).toEqual([355]);
    expect(twice.formula).toBe("nearest rank");
  });

  it("appends a caveat without disturbing anything else", () => {
    const start = measured(158, "DERIVED", { formula: "assigned x hours", inputSeqs: [471] });
    const narrowed = withCaveat(start, "Scheduled, not clocked.");
    expect(isMeasured(narrowed)).toBe(true);
    if (!isMeasured(narrowed)) return;
    expect(narrowed.value).toBe(158);
    expect(narrowed.inputSeqs).toEqual([471]);
    expect(narrowed.caveat).toBe("Scheduled, not clocked.");
  });

  it("says so when a DERIVED value arrives with no working shown", () => {
    const naked = measured(42, "DERIVED");
    const lines = provenanceDetail(naked);
    expect(lines.join(" ")).toContain("Formula: not recorded");
    expect(lines.join(" ")).toContain("Input sequences: not recorded");
  });

  it("renders numbers identically on every runtime", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatNumber(-1234.5, { decimals: 1 })).toBe("-1,234.5");
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(19.5, { decimals: 1, group: false, unit: "min" })).toBe("19.5 min");
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(380)).toBe("6 min 20 s");
    expect(formatDuration(7200)).toBe("2 h");
  });
});

describe("every figure in the frozen report carries a tag", () => {
  it("has no untagged value anywhere in the document", async () => {
    const report = await loadFrozenReport(
      createFixtureSource(),
      FIXTURE_LAUNCH_ID,
      { ...FIXTURE_REPORT_VERSIONS[0] },
      DEMO_AUTHORED_AAR,
    );
    const valid = new Set([
      "STATUTE",
      "STANDARD",
      "INDUSTRY-PRACTICE",
      "PROPOSED",
      "UNVERIFIED",
      "ESTIMATE",
      "OBSERVED",
      "DERIVED",
      "UNAVAILABLE",
    ]);
    let figures = 0;
    for (const section of report.sections) {
      for (const figure of section.figures) {
        figures += 1;
        const metric: Metric<unknown> = figure.value.metric;
        const tag = metricTagLabel(metric);
        expect(valid.has(tag), figure.id + " has tag " + tag).toBe(true);
      }
    }
    expect(figures).toBeGreaterThan(25);
  });

  it("gives every DERIVED figure a formula and at least one input sequence", async () => {
    const report = await loadFrozenReport(
      createFixtureSource(),
      FIXTURE_LAUNCH_ID,
      { ...FIXTURE_REPORT_VERSIONS[0] },
      DEMO_AUTHORED_AAR,
    );
    for (const section of report.sections) {
      for (const figure of section.figures) {
        const metric: Metric<unknown> = figure.value.metric;
        if (!isMeasured(metric) || metric.provenance !== "DERIVED") continue;
        expect(metric.formula ?? "", figure.id).not.toBe("");
        expect((metric.inputSeqs ?? []).length, figure.id).toBeGreaterThan(0);
      }
    }
  });
});
