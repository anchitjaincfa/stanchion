/**
 * Required against assigned, by role and hour.
 *
 * The core view of the staffing planner. A shortfall is a filled cell, not a
 * footnote: the question this grid answers is "at what hour am I short, and of
 * whom", and it has to be answerable from across a room.
 */
import type { CoverageResult, CoverageRow } from "./staffing";
import { hourLabel } from "./time";
import { roleRef } from "./reference";

function Cell({
  required,
  assigned,
  standby,
  shortfall,
}: {
  required: number;
  assigned: number;
  standby: number;
  shortfall: number;
}) {
  if (required === 0 && assigned === 0 && standby === 0) {
    return <td className="wf-cell wf-cell-idle">&ndash;</td>;
  }
  const className = shortfall > 0 ? "wf-cell wf-cell-short" : "wf-cell wf-cell-ok";
  const title =
    "required " + String(required) + ", assigned " + String(assigned) + ", standby " + String(standby) +
    (shortfall > 0 ? ", short " + String(shortfall) : "");
  return (
    <td className={className} title={title}>
      {String(assigned)}/{String(required)}
      {standby > 0 ? <sub>+{String(standby)} sb</sub> : null}
    </td>
  );
}

function RoleCell({ row }: { row: CoverageRow }) {
  const reference = roleRef(row.role);
  return (
    <th scope="row" className="wf-grid-role">
      {reference.label}
      {row.safetyRole ? <span className="wf-safety-flag">SAFETY</span> : null}
    </th>
  );
}

export function CoverageGrid({ coverage }: { coverage: CoverageResult }) {
  if (coverage.buckets.length === 0) {
    return <p className="wf-empty">No staffing plan has been published for this launch.</p>;
  }
  return (
    <>
      <div className="wf-scroll">
        <table className="wf-table">
          <caption className="wf-caveat" style={{ captionSide: "bottom", textAlign: "left", padding: "10px 12px" }}>
            Each cell is assigned over required for that hour, with the standby pool below it. A
            requirement counts against an hour if it overlaps that hour at all; a shift counts as
            assigned only if it covers the whole hour. Both rules bias towards showing a gap rather
            than hiding one.
          </caption>
          <thead>
            <tr>
              <th className="wf-grid-role">Role</th>
              {coverage.buckets.map((bucket) => (
                <th key={bucket.fromHour} className="wf-cell">
                  {hourLabel(bucket.fromHour)}
                </th>
              ))}
              <th className="wf-cell">Peak</th>
            </tr>
          </thead>
          <tbody>
            {coverage.rows.map((row) => (
              <tr key={row.role}>
                <RoleCell row={row} />
                {row.cells.map((cell) => (
                  <Cell
                    key={cell.fromHour}
                    required={cell.required}
                    assigned={cell.assigned}
                    standby={cell.standby}
                    shortfall={cell.shortfall}
                  />
                ))}
                <td className="wf-cell wf-cell-ok">
                  {String(row.peakAssigned)}/{String(row.peakRequired)}
                  {row.standbyPool > 0 ? <sub>+{String(row.standbyPool)} sb</sub> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="wf-legend">
        <span>
          <b>4/4</b> assigned over required
        </span>
        <span>
          <b>+1 sb</b> standby available for that role and hour
        </span>
        <span>
          <b>SAFETY</b> role marked as a safety role in contracts/reference/staffing.json
        </span>
        <span>Times are local to the venue, offset carried by the plan.</span>
      </p>
    </>
  );
}

export function CoverageConflicts({ coverage }: { coverage: CoverageResult }) {
  if (coverage.conflicts.length === 0) {
    return <p className="wf-empty">No scheduling conflicts detected on the published roster.</p>;
  }
  return (
    <ul className="wf-alerts">
      {coverage.conflicts.map((conflict) => (
        <li key={conflict}>{conflict}</li>
      ))}
    </ul>
  );
}
