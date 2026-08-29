/**
 * Formatting that cannot lose provenance.
 *
 * The failure this module exists to prevent is small and fatal: someone writes
 * `{metric.value.toFixed(0)}` in JSX, the tag stays behind in the model, and a
 * modelled estimate is printed in the same typeface as a recorded observation.
 *
 * So there is no function here that takes a `Metric<T>` and returns a bare
 * string. Formatting maps `Metric<T>` to `Metric<string>`, carrying the tag,
 * the formula, the input sequences and the caveat across unchanged. The only
 * function that produces a plain string, `metricText`, returns the words
 * "unavailable - insufficient data" for an absent value and never a number
 * without its tag being rendered beside it by `MetricValue`.
 */
import type { Metric, Measured, ProvenanceTag, Unavailable } from "../../kernel/ports/provenance";
import { isMeasured, measured, unavailable } from "../../kernel/ports/provenance";

export type { Metric, Measured, ProvenanceTag, Unavailable };
export { isMeasured, measured, unavailable };

/**
 * Map the value inside a metric while preserving every provenance field.
 * An unavailable metric maps to itself: there is nothing to format.
 */
export function mapMetric<A, B>(m: Metric<A>, f: (value: A) => B): Metric<B> {
  if (!isMeasured(m)) return m;
  return {
    kind: "measured",
    value: f(m.value),
    provenance: m.provenance,
    formula: m.formula,
    inputSeqs: m.inputSeqs,
    observationAgeSec: m.observationAgeSec,
    source: m.source,
    caveat: m.caveat,
  };
}

/** Add a caveat without disturbing anything else. Used when a value is reused
 *  in a context that narrows what it can honestly support. */
export function withCaveat<T>(m: Metric<T>, caveat: string): Metric<T> {
  if (!isMeasured(m)) return m;
  const existing = m.caveat;
  return mapMetricMeta(m, existing ? existing + " " + caveat : caveat);
}

function mapMetricMeta<T>(m: Measured<T>, caveat: string): Measured<T> {
  return {
    kind: "measured",
    value: m.value,
    provenance: m.provenance,
    formula: m.formula,
    inputSeqs: m.inputSeqs,
    observationAgeSec: m.observationAgeSec,
    source: m.source,
    caveat,
  };
}

export interface NumberFormat {
  /** Fixed decimal places. Integers use 0. */
  readonly decimals?: number;
  readonly unit?: string;
  /** Thousands separation with a narrow space is avoided; a comma is legible on a phone. */
  readonly group?: boolean;
}

/**
 * Deterministic number formatting. `Intl.NumberFormat` is not used: its output
 * depends on the runtime's locale data, and a frozen report must format
 * identically on a build server and on a reader's phone.
 */
export function formatNumber(value: number, fmt: NumberFormat = {}): string {
  const decimals = fmt.decimals ?? 0;
  const negative = value < 0;
  const abs = Math.abs(value);
  const fixed = abs.toFixed(decimals);
  const parts = fixed.split(".");
  let whole = parts[0];
  const frac = parts.length > 1 ? parts[1] : "";
  if (fmt.group !== false) {
    whole = groupThousands(whole);
  }
  const body = frac ? whole + "." + frac : whole;
  const signed = (negative ? "-" : "") + body;
  return fmt.unit ? signed + " " + fmt.unit : signed;
}

function groupThousands(digits: string): string {
  let out = "";
  let count = 0;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    out = digits[i] + out;
    count += 1;
    if (count % 3 === 0 && i > 0) out = "," + out;
  }
  return out;
}

/** Format a numeric metric into a string metric. The tag travels with it. */
export function formatMetricNumber(m: Metric<number>, fmt: NumberFormat = {}): Metric<string> {
  return mapMetric(m, (v) => formatNumber(v, fmt));
}

export const UNAVAILABLE_REASON_TEXT: Record<Unavailable["reason"], string> = {
  not_measured: "not measured",
  insufficient_data: "insufficient data",
  not_applicable: "not applicable",
};

/**
 * The one place an absent value becomes words. Never "0", never "-", never an
 * empty cell: a reader skimming a table must be able to tell the difference
 * between a measured zero and a hole in the evidence.
 */
export function unavailableText(m: Unavailable): string {
  return "unavailable — " + UNAVAILABLE_REASON_TEXT[m.reason];
}

/**
 * Plain text for a metric, for print, copy and tests. A measured value renders
 * its formatted value; an absent value renders the words above.
 */
export function metricText(m: Metric<string>): string {
  return isMeasured(m) ? m.value : unavailableText(m);
}

/** Convenience for the common case: a number straight to display text. */
export function numberMetricText(m: Metric<number>, fmt: NumberFormat = {}): string {
  return metricText(formatMetricNumber(m, fmt));
}

/**
 * The provenance line rendered under a figure. DERIVED values are required to
 * show their formula and the sequences they came from; if a DERIVED metric
 * arrives without them, say so rather than printing a bare tag, because a
 * DERIVED tag with no working shown is indistinguishable from a guess.
 */
export function provenanceDetail(m: Metric<unknown>): string[] {
  if (!isMeasured(m)) {
    const note = m.note;
    return note ? [note] : [];
  }
  const lines: string[] = [];
  if (m.provenance === "DERIVED") {
    lines.push(m.formula ? "Formula: " + m.formula : "Formula: not recorded with this value.");
    lines.push(
      m.inputSeqs && m.inputSeqs.length > 0
        ? "From recorded sequences: " + m.inputSeqs.join(", ")
        : "Input sequences: not recorded with this value.",
    );
  } else if (m.inputSeqs && m.inputSeqs.length > 0) {
    lines.push("From recorded sequences: " + m.inputSeqs.join(", "));
  }
  if (m.source) lines.push("Source: " + m.source);
  if (typeof m.observationAgeSec === "number") {
    lines.push("Observation age at basis: " + formatDuration(m.observationAgeSec));
  }
  if (m.caveat) lines.push(m.caveat);
  return lines;
}

/** Deterministic, unit-explicit duration text. */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return formatNumber(seconds) + " s";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) {
    return rest === 0 ? formatNumber(minutes) + " min" : formatNumber(minutes) + " min " + formatNumber(rest) + " s";
  }
  const hours = Math.floor(minutes / 60);
  const restMin = minutes % 60;
  return restMin === 0 ? formatNumber(hours) + " h" : formatNumber(hours) + " h " + formatNumber(restMin) + " min";
}

/** Short label used on the provenance chip beside a figure. */
export function metricTagLabel(m: Metric<unknown>): string {
  return isMeasured(m) ? m.provenance : "UNAVAILABLE";
}
