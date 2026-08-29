"use client";

/**
 * Staffing on station versus plan.
 *
 * Required, assigned and standby stay three separate columns. A single
 * "coverage" percentage would let a shift with nobody on it average away
 * against a shift that is over-staffed.
 *
 * The gap count and the guidance figures are `Metric<T>`, not bare numbers
 * (see `../lib/staffing-metrics`): the gap count is DERIVED with its formula,
 * and crowd-manager/security guidance render `unavailable(...)` rather than a
 * fabricated 0 when the projection has none.
 */
import type { StaffingProjection } from "../../../contracts/projections";
import { MetricFigure, Panel, ProvenanceChip } from "../components/chrome";
import { staffingGapCountMetric } from "../lib/staffing-metrics";

export function StaffingPanel({
  staffing,
  throughSeq,
}: {
  staffing: StaffingProjection;
  throughSeq: number;
}) {
  const gapMetric = staffingGapCountMetric(staffing, throughSeq);
  const gapCount = gapMetric.kind === "measured" ? gapMetric.value : 0;

  return (
    <Panel
      title="Staffing on station"
      sub={
        <>
          {gapCount === 0 ? "no gaps" : String(gapCount) + " gaps"}{" "}
          {gapMetric.kind === "measured" ? <ProvenanceChip tag={gapMetric.provenance} /> : null}
        </>
      }
      className="lo-col-6"
    >
      {staffing.buckets.length === 0 ? (
        <p className="lo-empty">No staffing plan published for this launch.</p>
      ) : (
        <div className="lo-scroll">
          <table className="lo-table">
            <thead>
              <tr>
                <th>Role</th>
                <th className="lo-mono">Window</th>
                <th className="lo-mono">Req</th>
                <th className="lo-mono">Asgn</th>
                <th className="lo-mono">Standby</th>
              </tr>
            </thead>
            <tbody>
              {staffing.buckets.map((bucket) => {
                const gap = bucket.assigned - bucket.required;
                return (
                  <tr key={bucket.role + bucket.fromHour + bucket.toHour}>
                    <td>{bucket.role}</td>
                    <td className="lo-mono">
                      {bucket.fromHour}–{bucket.toHour}
                    </td>
                    <td className="lo-mono">{String(bucket.required)}</td>
                    <td
                      className="lo-mono"
                      style={{ color: gap < 0 ? "var(--s-hold)" : undefined }}
                    >
                      {String(bucket.assigned)}
                      {gap < 0 ? " (" + String(gap) + ")" : ""}
                    </td>
                    <td className="lo-mono">{String(bucket.standby)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="lo-note">
            <ProvenanceChip tag="OBSERVED" /> Required, assigned and standby are recorded from the
            published staffing plan as of seq {throughSeq}. A shift with nothing assigned is a real
            zero, not an unmeasured field.
          </p>
        </div>
      )}

      <div className="lo-row">
        <MetricFigure
          label="Crowd managers required"
          metric={staffing.crowdManagerRequirement}
          format={(value) => String(value)}
        />
        <MetricFigure
          label="Security guidance"
          metric={staffing.securityGuidance}
          format={(value) => String(value.low) + "–" + String(value.high)}
          hint="A guidance range, not a legal minimum."
        />
      </div>

      {staffing.conflicts.length > 0 ? (
        <div className="lo-warn">
          {staffing.conflicts.map((conflict) => (
            <div key={conflict}>{conflict}</div>
          ))}
        </div>
      ) : null}

      <p className="lo-note">
        Staffing figures inform a human decision. They do not certify that the launch is adequately
        staffed or compliant with anything.
      </p>
    </Panel>
  );
}
