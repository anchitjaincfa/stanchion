/**
 * Rendering a figure.
 *
 * There is exactly one component in this workstream that prints a number, and
 * it always prints the provenance tag with it. An absent value renders the
 * words "unavailable - <reason>" in the same slot the number would have
 * occupied, styled so it survives a monochrome print: colour alone must never
 * be what separates "we did not measure it" from a measurement.
 */
import type { ReactElement } from "react";
import type { Metric } from "../../kernel/ports/provenance";
import { isMeasured } from "../../kernel/ports/provenance";
import type { ReportFigure, ReportValue } from "./report-types";
import { formatNumber, metricTagLabel, provenanceDetail, unavailableText } from "./metrics";

export function MetricTag({ metric }: { metric: Metric<unknown> }): ReactElement {
  const tag = metricTagLabel(metric);
  return (
    <span className="aa-tag" data-tag={tag} title={tagTitle(metric)}>
      {tag}
    </span>
  );
}

function tagTitle(metric: Metric<unknown>): string {
  if (!isMeasured(metric)) return "This value is absent. It is not a zero.";
  switch (metric.provenance) {
    case "OBSERVED":
      return "Directly recorded by the system.";
    case "DERIVED":
      return "Computed from other values. Formula and input sequences are shown.";
    case "ESTIMATE":
      return "Modelled or assumed. Never a commitment.";
    case "STATUTE":
      return "Binding law, verified to a primary source.";
    case "STANDARD":
      return "A recognised professional or consensus standard.";
    case "INDUSTRY-PRACTICE":
      return "Common practice or vendor guidance. Not law.";
    case "PROPOSED":
      return "Proposed but not in force. Not binding.";
    default:
      return "Could not be verified. Shown only as a prompt to confirm.";
  }
}

function valueText(value: ReportValue): { text: string; absent: boolean } {
  if (value.kind === "number") {
    return isMeasured(value.metric)
      ? { text: formatNumber(value.metric.value, value.format), absent: false }
      : { text: unavailableText(value.metric), absent: true };
  }
  return isMeasured(value.metric)
    ? { text: value.metric.value, absent: false }
    : { text: unavailableText(value.metric), absent: true };
}

export function ProvenanceLines({ metric }: { metric: Metric<unknown> }): ReactElement | null {
  const lines = provenanceDetail(metric);
  if (lines.length === 0) return null;
  return (
    <ul className="aa-prov">
      {lines.map((line, i) => (
        <li key={String(i) + line.slice(0, 12)}>{line}</li>
      ))}
    </ul>
  );
}

export function FigureCard({ figure }: { figure: ReportFigure }): ReactElement {
  const { text, absent } = valueText(figure.value);
  return (
    <div className="aa-figure">
      <div className="aa-figure-label">{figure.label}</div>
      <div className={absent ? "aa-figure-value absent" : "aa-figure-value"}>{text}</div>
      <MetricTag metric={figure.value.metric} />
      <ProvenanceLines metric={figure.value.metric} />
      {figure.note ? <div className="aa-figure-note">{figure.note}</div> : null}
    </div>
  );
}

export function FigureGrid({ figures }: { figures: readonly ReportFigure[] }): ReactElement {
  return (
    <div className="aa-figures">
      {figures.map((figure) => (
        <FigureCard key={figure.id} figure={figure} />
      ))}
    </div>
  );
}

/** Compact inline form, for the replay cards where space is tight. */
export function InlineMetric({
  label,
  metric,
  decimals = 0,
  unit,
}: {
  label: string;
  metric: Metric<number>;
  decimals?: number;
  unit?: string;
}): ReactElement {
  const absent = !isMeasured(metric);
  return (
    <>
      <dt>
        {label} <MetricTag metric={metric} />
      </dt>
      <dd className={absent ? "absent" : undefined}>
        {isMeasured(metric)
          ? formatNumber(metric.value, { decimals, unit })
          : unavailableText(metric)}
      </dd>
    </>
  );
}

/** Inline form for a text metric. */
export function InlineTextMetric({
  label,
  metric,
}: {
  label: string;
  metric: Metric<string>;
}): ReactElement {
  const absent = !isMeasured(metric);
  return (
    <>
      <dt>
        {label} <MetricTag metric={metric} />
      </dt>
      <dd className={absent ? "absent" : undefined}>
        {isMeasured(metric) ? metric.value : unavailableText(metric)}
      </dd>
    </>
  );
}
