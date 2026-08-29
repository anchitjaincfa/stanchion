/**
 * Rendering a `Metric<T>`.
 *
 * Rule 2: never substitute zero for missing. This module is how that rule is
 * kept on four surfaces at once. Nothing in this workstream formats a number by
 * any other path, so there is no code site where a missing value can quietly
 * become "0".
 */
import type { Metric, ProvenanceTag, Unavailable } from "../../kernel/ports/provenance";
import { isMeasured } from "../../kernel/ports/provenance";

export const UNAVAILABLE_REASON_COPY: Readonly<Record<Unavailable["reason"], string>> = {
  not_measured: "not measured",
  insufficient_data: "insufficient data",
  not_applicable: "not applicable",
};

export const PROVENANCE_SHORT: Readonly<Record<ProvenanceTag, string>> = {
  STATUTE: "law",
  STANDARD: "standard",
  "INDUSTRY-PRACTICE": "practice",
  PROPOSED: "proposed",
  UNVERIFIED: "unverified",
  ESTIMATE: "estimate",
  OBSERVED: "observed",
  DERIVED: "derived",
};

/** The literal string used wherever a value is genuinely absent. */
export const UNAVAILABLE_TEXT = "unavailable";

export interface MetricDisplay {
  /** False means the value is genuinely absent. The UI must not print a number. */
  readonly available: boolean;
  /** What to render. Exactly `UNAVAILABLE_TEXT` when unavailable. */
  readonly text: string;
  /** Why it is unavailable, or how it was obtained. Always something to show. */
  readonly note: string;
  readonly provenance: ProvenanceTag | null;
  readonly formula: string | null;
  readonly inputSeqs: readonly number[];
  readonly observationAgeSec: number | null;
  readonly caveat: string | null;
}

function unavailableDisplay(m: Unavailable): MetricDisplay {
  const reason = UNAVAILABLE_REASON_COPY[m.reason];
  return {
    available: false,
    text: UNAVAILABLE_TEXT,
    note: m.note ? reason + " — " + m.note : reason,
    provenance: null,
    formula: null,
    inputSeqs: [],
    observationAgeSec: null,
    caveat: null,
  };
}

function measuredShell<T>(m: Extract<Metric<T>, { kind: "measured" }>, text: string): MetricDisplay {
  return {
    available: true,
    text,
    note: PROVENANCE_SHORT[m.provenance] + (m.source ? " — " + m.source : ""),
    provenance: m.provenance,
    formula: m.formula ?? null,
    inputSeqs: m.inputSeqs ?? [],
    observationAgeSec: m.observationAgeSec ?? null,
    caveat: m.caveat ?? null,
  };
}

export function formatWholeNumber(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? "-" : "";
  const digits = String(Math.abs(rounded));
  let out = "";
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
    out += digits.charAt(i);
  }
  return sign + out;
}

/** A count. Absent counts render as "unavailable", never as 0. */
export function displayCount(metric: Metric<number>): MetricDisplay {
  if (!isMeasured(metric)) return unavailableDisplay(metric);
  return measuredShell(metric, formatWholeNumber(metric.value));
}

/**
 * A plain integer that is genuinely a count of records the projection holds,
 * not a measurement. These may legitimately be zero: "no failed attempts on
 * record" is an observation, not an absence of one.
 */
export function displayRecordCount(value: number): MetricDisplay {
  return {
    available: true,
    text: formatWholeNumber(value),
    note: "observed — counted from the recorded evidence",
    provenance: "OBSERVED",
    formula: null,
    inputSeqs: [],
    observationAgeSec: null,
    caveat: null,
  };
}

/**
 * A span. Never collapses to a point value: an exact figure here would read as
 * an appointment time, which is on the ledger's must-never-promise list.
 */
export function displaySpan(
  metric: Metric<{ low: number; high: number }> | null,
  unit: string,
): MetricDisplay {
  if (metric === null) {
    return unavailableDisplay({ kind: "unavailable", reason: "not_measured" });
  }
  if (!isMeasured(metric)) return unavailableDisplay(metric);
  const { low, high } = metric.value;
  const text =
    high > low
      ? formatWholeNumber(low) + "–" + formatWholeNumber(high) + " " + unit
      : "at least " + formatWholeNumber(low) + " " + unit;
  return measuredShell(metric, text);
}
