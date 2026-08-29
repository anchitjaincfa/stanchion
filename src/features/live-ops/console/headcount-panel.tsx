"use client";

/**
 * Headcount and throughput.
 *
 * The wait is published as a RANGE and labelled as one. An exact ETA is on the
 * ledger's must-never-promise list, and Little's Law is a steady-state
 * approximation that breaks down during exactly the doors-open pulse an
 * operator most wants a number for.
 *
 * Observed throughput is not carried by ConsoleProjection, so it is rendered as
 * unavailable rather than back-solved from the wait samples. The configured
 * planning range is shown beside it, clearly marked as configuration.
 */
import type { ConsoleProjection } from "../../../contracts/projections";
import { isMeasured } from "../../../kernel/ports/provenance";
import { MetricFigure, Panel, ProvenanceChip } from "../components/chrome";
import { THROUGHPUT_METHODS, THROUGHPUT_MODEL_CAVEAT } from "../lib/reference";

const BAG_CHECK = THROUGHPUT_METHODS.find((method) => method.isBottleneckFloor === true);

export function HeadcountPanel({ snapshot }: { snapshot: ConsoleProjection }) {
  const wait = snapshot.waitMinutes;

  return (
    <Panel title="Headcount and flow" sub={"phase " + snapshot.phase} className="lo-col-4">
      <dl className="lo-figs">
        <MetricFigure
          label="Checked in"
          metric={snapshot.checkedIn}
          format={(value) => String(value)}
          hint="Anonymous check-ins recorded at a station. No identity documents are stored."
        />
      </dl>

      <div className="lo-fig">
        <dt>Wait, as a range</dt>
        {isMeasured(wait) ? (
          <>
            <dd className="is-small">
              {String(Math.round(wait.value.min))}–{String(Math.round(wait.value.p90))} min
            </dd>
            <div className="lo-fig-meta">
              <ProvenanceChip tag={wait.provenance} /> median{" "}
              {String(Math.round(wait.value.median))} min · max {String(Math.round(wait.value.max))}{" "}
              min · {String(wait.value.samples)} samples
            </div>
            <div className="lo-fig-meta">
              Reported as the min–p90 band. This is not an ETA and must never be read to a guest as
              one.
            </div>
          </>
        ) : (
          <>
            <dd className="is-absent">
              {wait.reason === "not_measured" ? "not measured" : wait.reason.replace("_", " ")}
            </dd>
            <div className="lo-fig-meta">
              No valid wait samples. That is different from a wait of zero, and it is recorded as
              different.
            </div>
          </>
        )}
      </div>

      <div className="lo-fig">
        <dt>Observed throughput</dt>
        <dd className="is-absent is-small">not published by this projection</dd>
        <div className="lo-fig-meta">
          ConsoleProjection carries no observed people-per-minute field, so nothing observed can be
          shown here. It is not back-solved from the wait samples.
        </div>
      </div>

      {BAG_CHECK !== undefined ? (
        <div className="lo-fig">
          <dt>Configured bottleneck</dt>
          <dd className="is-small">
            {String(BAG_CHECK.low)}–{String(BAG_CHECK.high)} people/min
          </dd>
          <div className="lo-fig-meta">
            <ProvenanceChip tag={BAG_CHECK.provenance} /> {BAG_CHECK.label}
            {BAG_CHECK.source !== undefined ? " · " + BAG_CHECK.source : ""}
          </div>
          <div className="lo-fig-meta">{BAG_CHECK.note}</div>
        </div>
      ) : null}

      <p className="lo-note">{THROUGHPUT_MODEL_CAVEAT}</p>
    </Panel>
  );
}
