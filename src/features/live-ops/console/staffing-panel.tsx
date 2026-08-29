"use client";

/**
 * Staffing on station versus plan.
 *
 * Required, assigned and standby stay three separate columns. A single
 * "coverage" percentage would let a shift with nobody on it average away
 * against a shift that is over-staffed.
 */
import type { StaffingProjection } from "../../../contracts/projections";
import { isMeasured } from "../../../kernel/ports/provenance";
import { Panel, ProvenanceChip } from "../components/chrome";

export function StaffingPanel({ staffing }: { staffing: StaffingProjection }) {
  const short = staffing.buckets.filter((bucket) => bucket.assigned < bucket.required);

  return (
    <Panel
      title="Staffing on station"
      sub={short.length === 0 ? "no gaps" : String(short.length) + " gaps"}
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
        </div>
      )}

      <div className="lo-row">
        <div className="lo-fig">
          <dt>Crowd managers required</dt>
          <dd className={isMeasured(staffing.crowdManagerRequirement) ? "is-small" : "is-absent"}>
            {isMeasured(staffing.crowdManagerRequirement)
              ? String(staffing.crowdManagerRequirement.value)
              : "unavailable"}
          </dd>
          {isMeasured(staffing.crowdManagerRequirement) ? (
            <div className="lo-fig-meta">
              <ProvenanceChip tag={staffing.crowdManagerRequirement.provenance} />{" "}
              {staffing.crowdManagerRequirement.source ?? ""}
            </div>
          ) : null}
        </div>
        <div className="lo-fig">
          <dt>Security guidance</dt>
          <dd className={isMeasured(staffing.securityGuidance) ? "is-small" : "is-absent"}>
            {isMeasured(staffing.securityGuidance)
              ? String(staffing.securityGuidance.value.low) +
                "–" +
                String(staffing.securityGuidance.value.high)
              : "unavailable"}
          </dd>
          {isMeasured(staffing.securityGuidance) ? (
            <div className="lo-fig-meta">
              <ProvenanceChip tag={staffing.securityGuidance.provenance} /> A guidance range, not a
              legal minimum.
            </div>
          ) : null}
        </div>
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
