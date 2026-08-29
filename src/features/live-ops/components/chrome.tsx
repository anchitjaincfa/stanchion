"use client";

/**
 * Shared live-ops chrome.
 *
 * The only interesting piece here is `MetricFigure`. Every number this product
 * renders travels as a `Metric<T>` and is drawn with its provenance tag beside
 * it, and an absent value is drawn as an absence. "0 minutes average wait" and
 * "we did not measure the wait" are different claims and only one of them is
 * ever true.
 */
import { useEffect, type ReactNode } from "react";
import type { Metric, ProvenanceTag } from "../../../kernel/ports/provenance";
import { isMeasured, PROVENANCE_MEANING } from "../../../kernel/ports/provenance";

export function ProvenanceChip({ tag, title }: { tag: ProvenanceTag; title?: string }) {
  return (
    <span className={"lo-prov p-" + tag} title={title ?? PROVENANCE_MEANING[tag]}>
      {tag}
    </span>
  );
}

export function AbsenceChip({ reason }: { reason: string }) {
  return (
    <span className="lo-prov p-UNAVAILABLE" title="This value is absent. It is not zero.">
      {reason}
    </span>
  );
}

const ABSENCE_TEXT: Record<string, string> = {
  not_measured: "not measured",
  insufficient_data: "insufficient data",
  not_applicable: "not applicable",
};

export function absenceLabel(metric: Metric<unknown>): string {
  if (isMeasured(metric)) return "";
  return ABSENCE_TEXT[metric.reason] ?? metric.reason;
}

export function MetricFigure<T>(props: {
  label: string;
  metric: Metric<T>;
  format: (value: T) => string;
  small?: boolean;
  hint?: ReactNode;
}) {
  const { label, metric, format, small, hint } = props;
  if (!isMeasured(metric)) {
    return (
      <div className="lo-fig">
        <dt>{label}</dt>
        <dd className="is-absent">
          {ABSENCE_TEXT[metric.reason] ?? metric.reason}
          {metric.note !== undefined ? " — " + metric.note : ""}
        </dd>
        <div className="lo-fig-meta">
          <AbsenceChip reason="unavailable" /> Not zero. Nothing was recorded to report.
        </div>
        {hint !== undefined ? <div className="lo-fig-meta">{hint}</div> : null}
      </div>
    );
  }
  return (
    <div className="lo-fig">
      <dt>{label}</dt>
      <dd className={small === true ? "is-small" : undefined}>{format(metric.value)}</dd>
      <div className="lo-fig-meta">
        <ProvenanceChip tag={metric.provenance} />
        {metric.observationAgeSec !== undefined ? " observed " + formatAge(metric.observationAgeSec) + " ago" : ""}
        {metric.source !== undefined ? " · " + metric.source : ""}
      </div>
      {metric.formula !== undefined ? <div className="lo-fig-meta">{metric.formula}</div> : null}
      {metric.inputSeqs !== undefined && metric.inputSeqs.length > 0 ? (
        <div className="lo-fig-meta">from seq {metric.inputSeqs.join(", ")}</div>
      ) : null}
      {metric.caveat !== undefined ? <div className="lo-fig-meta">{metric.caveat}</div> : null}
      {hint !== undefined ? <div className="lo-fig-meta">{hint}</div> : null}
    </div>
  );
}

export function formatAge(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "unknown";
  if (seconds < 90) return String(Math.round(seconds)) + "s";
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return String(minutes) + "m";
  return String(Math.round(minutes / 60)) + "h";
}

export function Panel(props: {
  title: string;
  sub?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={"lo-panel " + (props.className ?? "")} id={props.id}>
      <header>
        <h2>{props.title}</h2>
        {props.sub !== undefined ? <span className="lo-sub">{props.sub}</span> : null}
      </header>
      <div className="lo-panel-body">{props.children}</div>
    </section>
  );
}

export function Dialog(props: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const { open, onClose } = props;

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="lo-scrim"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="lo-dialog" role="dialog" aria-modal="true" aria-label={props.title}>
        <header>
          <h2>{props.title}</h2>
        </header>
        <div className="lo-dialog-body">{props.children}</div>
        <footer>{props.footer}</footer>
      </div>
    </div>
  );
}

export function Field(props: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="lo-field">
      <label htmlFor={props.htmlFor}>{props.label}</label>
      {props.children}
      {props.hint !== undefined ? <div className="lo-hint">{props.hint}</div> : null}
    </div>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p className="lo-problem" role="alert">
      {children}
    </p>
  );
}
