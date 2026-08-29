/**
 * The states a surface enters when it is NOT showing a number.
 *
 * These exist because "no data" is where products look broken, and a demo that
 * looks broken in the honest cases teaches the visitor that honesty looks like
 * a bug. A withheld field and a missing measurement are both deliberate
 * results, and they are drawn like it.
 *
 * Any workstream may import these. They take no data of their own.
 */
import type { ReactNode } from "react";
import { PROVENANCE_MEANING, type Metric, type ProvenanceTag } from "@/kernel/ports/provenance";
import type { DemoRole } from "./session";
import "./platform.css";

export function ProvenanceChip({ tag, note }: { tag: ProvenanceTag; note?: string }) {
  const title = PROVENANCE_MEANING[tag] + (note ? " — " + note : "");
  return (
    <span className={"sd-prov sd-prov-" + tag.toLowerCase().replace("-", "")} title={title}>
      {tag}
    </span>
  );
}

/**
 * A measurement that was never taken. Never rendered as 0: "0 minutes average
 * wait" and "we did not measure the wait" are different claims and only one of
 * them is true.
 */
export function UnavailableValue({ reason, note }: { reason: string; note?: string }) {
  const label =
    reason === "not_measured"
      ? "not measured"
      : reason === "insufficient_data"
        ? "not enough data"
        : "not applicable";
  return (
    <span className="sd-unavailable" title={note ?? "Deliberately absent. This is not zero."}>
      <span className="sd-unavailable-mark" aria-hidden="true">
        —
      </span>
      <span className="sd-unavailable-label">{label}</span>
    </span>
  );
}

/**
 * Renders a `Metric<T>` with its provenance, or the unavailable state. There is
 * no code path through this component that turns a missing value into a number.
 */
export function MetricValue<T>({
  metric,
  render,
}: {
  metric: Metric<T>;
  render: (value: T) => ReactNode;
}) {
  if (metric.kind === "unavailable") {
    return <UnavailableValue reason={metric.reason} note={metric.note} />;
  }
  return (
    <span className="sd-metric">
      <span className="sd-metric-value">{render(metric.value)}</span>
      <ProvenanceChip tag={metric.provenance} note={metric.formula ?? metric.source} />
    </span>
  );
}

/**
 * A field this audience is not shown. The server built a projection without it;
 * this is the label where it would have been, not a client-side filter.
 */
export function RedactedField({
  label,
  audience,
  why,
}: {
  label: string;
  audience: DemoRole;
  why?: string;
}) {
  const reason =
    why ??
    "Not part of the " + audience + " projection. The server materialises this audience without the field rather than hiding it here.";
  return (
    <span className="sd-redacted" title={reason}>
      <span className="sd-redacted-bar" aria-hidden="true" />
      <span className="sd-redacted-label">{label} withheld</span>
    </span>
  );
}

/**
 * A whole view this role may not open. Deliberately not an error page: nothing
 * has gone wrong, the visitor is simply wearing the wrong hat.
 */
export function PermissionDenied({
  viewLabel,
  role,
  allowed,
  detail,
}: {
  viewLabel: string;
  role: DemoRole;
  allowed: readonly DemoRole[];
  detail?: string;
}) {
  return (
    <section className="sd-denied" role="note">
      <p className="sd-denied-kicker">Not in this audience</p>
      <h2 className="sd-denied-title">{viewLabel} is not part of the {role} view</h2>
      <p className="sd-denied-body">
        {detail ??
          "This is the product working. Each audience gets its own pre-redacted projection built on the server, so a view outside the audience has nothing to render rather than something to hide."}
      </p>
      <p className="sd-denied-allowed">
        Open to:{" "}
        {allowed.map((entry) => (
          <span key={entry} className="sd-denied-role">
            {entry}
          </span>
        ))}
      </p>
      <p className="sd-denied-hint">Switch role in the bar above to see it.</p>
    </section>
  );
}

/** A view another workstream has not built yet. Never a disabled feature card. */
export function ViewNotBuilt({ viewLabel }: { viewLabel: string }) {
  return (
    <section className="sd-notbuilt" role="note">
      <p className="sd-denied-kicker">Nothing here yet</p>
      <h2 className="sd-denied-title">{viewLabel}</h2>
      <p className="sd-denied-body">
        This view has no page in this build. It is not a locked feature and there is nothing to
        upgrade to.
      </p>
    </section>
  );
}
