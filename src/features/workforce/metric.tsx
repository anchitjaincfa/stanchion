/**
 * Presentational primitives for provenance.
 *
 * A number on this product is never rendered without its tag, and a missing
 * value is never rendered as zero. Both rules live here so no surface has to
 * remember them.
 */
import type { Metric, ProvenanceTag } from "../../kernel/ports/provenance";
import { PROVENANCE_MEANING } from "../../kernel/ports/provenance";

export function ProvenanceChip({ tag }: { tag: ProvenanceTag }) {
  return (
    <span className={"wf-chip wf-chip-" + tag} title={PROVENANCE_MEANING[tag]}>
      {tag}
    </span>
  );
}

const UNAVAILABLE_LABEL: Record<"not_measured" | "insufficient_data" | "not_applicable", string> = {
  not_measured: "not measured",
  insufficient_data: "insufficient data",
  not_applicable: "not applicable",
};

export function Unavailable({ metric }: { metric: Extract<Metric<unknown>, { kind: "unavailable" }> }) {
  return (
    <span className="wf-unavailable" title={metric.note ?? ""}>
      {UNAVAILABLE_LABEL[metric.reason]}
    </span>
  );
}

/**
 * Render a metric's value with its tag. `render` turns the value into text so a
 * count, a range and a currency figure all pass through the same guard.
 */
export function MetricValue<T>({
  metric,
  render,
  showTag = true,
}: {
  metric: Metric<T>;
  render: (value: T) => string;
  showTag?: boolean;
}) {
  if (metric.kind !== "measured") return <Unavailable metric={metric} />;
  return (
    <>
      <span>{render(metric.value)}</span>
      {showTag ? " " : null}
      {showTag ? <ProvenanceChip tag={metric.provenance} /> : null}
    </>
  );
}

/** The full disclosure block: source, formula and caveat, when present. */
export function MetricDisclosure<T>({ metric }: { metric: Metric<T> }) {
  if (metric.kind !== "measured") {
    return metric.note !== undefined ? <p className="wf-caveat">{metric.note}</p> : null;
  }
  return (
    <>
      {metric.source !== undefined ? <p className="wf-caveat">Source: {metric.source}</p> : null}
      {metric.formula !== undefined ? <p className="wf-formula">{metric.formula}</p> : null}
      {metric.caveat !== undefined ? <p className="wf-caveat">{metric.caveat}</p> : null}
    </>
  );
}
