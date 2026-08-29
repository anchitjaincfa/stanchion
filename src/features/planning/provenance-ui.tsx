/**
 * Rendering a number honestly.
 *
 * Every figure on a planning surface goes through `MetricValue`. There is no
 * other way to put a number on screen in this feature, which is what makes
 * "every displayed metric carries provenance" a property of the code rather
 * than a habit.
 */
import type { Metric, ProvenanceTag } from "../../kernel/ports/provenance";
import { PROVENANCE_MEANING, isMeasured } from "../../kernel/ports/provenance";
import "./planning.css";

const CHIP_CLASS: Record<ProvenanceTag, string> = {
  STATUTE: "chip--grounded",
  STANDARD: "chip--grounded",
  "INDUSTRY-PRACTICE": "chip--qualified",
  PROPOSED: "chip--unreliable",
  UNVERIFIED: "chip--unreliable",
  ESTIMATE: "chip--qualified",
  OBSERVED: "chip--recorded",
  DERIVED: "chip--qualified",
};

export function ProvenanceChip({ tag }: { tag: ProvenanceTag }) {
  return (
    <span className={"chip " + CHIP_CLASS[tag]} title={PROVENANCE_MEANING[tag]}>
      {tag}
    </span>
  );
}

const UNAVAILABLE_LABEL: Record<"not_measured" | "insufficient_data" | "not_applicable", string> = {
  not_measured: "Not measured",
  insufficient_data: "Insufficient data",
  not_applicable: "Not applicable",
};

export interface MetricValueProps<T> {
  readonly metric: Metric<T>;
  /** How to turn the value into text. Defaults to `String`. */
  readonly format?: (value: T) => string;
  readonly unit?: string;
  readonly inline?: boolean;
  /** Show formula, source, caveat and input sequences underneath. */
  readonly detail?: boolean;
}

export function MetricValue<T>({ metric, format, unit, inline, detail = true }: MetricValueProps<T>) {
  if (!isMeasured(metric)) {
    return (
      <span className={"metric metric--unavailable" + (inline === true ? " metric--inline" : "")}>
        <span className="metric__value">{UNAVAILABLE_LABEL[metric.reason]}</span>
        {metric.note !== undefined && detail ? (
          <span className="metric__detail">{metric.note}</span>
        ) : null}
      </span>
    );
  }

  const text = format !== undefined ? format(metric.value) : String(metric.value);
  return (
    <span className={"metric" + (inline === true ? " metric--inline" : "")}>
      <span className="metric__value">{text}</span>
      {unit !== undefined ? <span className="metric__unit">{unit}</span> : null}
      <ProvenanceChip tag={metric.provenance} />
      {detail ? (
        <dl className="metric__detail">
          {metric.formula !== undefined ? (
            <>
              <dt>Formula</dt>
              <dd className="formula">{metric.formula}</dd>
            </>
          ) : null}
          {metric.source !== undefined ? (
            <>
              <dt>Source</dt>
              <dd>{metric.source}</dd>
            </>
          ) : null}
          {metric.caveat !== undefined ? (
            <>
              <dt>Caveat</dt>
              <dd>{metric.caveat}</dd>
            </>
          ) : null}
          {metric.inputSeqs !== undefined && metric.inputSeqs.length > 0 ? (
            <>
              <dt>From sequences</dt>
              <dd className="formula">{metric.inputSeqs.join(", ")}</dd>
            </>
          ) : null}
          {metric.observationAgeSec !== undefined ? (
            <>
              <dt>Observation age</dt>
              <dd>{metric.observationAgeSec} s</dd>
            </>
          ) : null}
        </dl>
      ) : null}
    </span>
  );
}

export interface MetricStatProps<T> extends MetricValueProps<T> {
  readonly label: string;
}

export function MetricStat<T>({ label, ...rest }: MetricStatProps<T>) {
  return (
    <div className="pl-stat">
      <p className="pl-stat__label">{label}</p>
      <div className="pl-stat__body">
        <MetricValue {...rest} />
      </div>
    </div>
  );
}
