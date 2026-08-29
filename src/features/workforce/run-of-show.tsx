/**
 * The run of show.
 *
 * A minute-by-minute schedule with an owner and dependencies on every line, and
 * a column for what actually happened. It is a durable sheet, not a production
 * manager: it does not chase anyone, it does not fire a reminder and it does not
 * infer that an item happened because a later one did. An empty actual is empty.
 *
 * Rows are ordered by planned time, which is the correct ordering for a plan.
 * Actuals carry the recorded sequence they arrived with and never reorder the
 * sheet.
 */
import "./workforce.css";
import "./run-of-show.css";
import type { WorkforceView } from "./fixture";
import type { RunOfShowItem } from "./model";
import { RUN_OF_SHOW_PHASE_LABEL } from "./model";
import { findRunOfShowIssues, sortRunOfShow, summariseRunOfShow, varianceMinutes } from "./runofshow-model";
import { MetricValue } from "./metric";
import { WorkforceNav } from "./nav";
import { hourLabel } from "./time";
import { signedMinutes } from "./format";

function Variance({ item }: { item: RunOfShowItem }) {
  const variance = varianceMinutes(item);
  if (variance.kind !== "measured") {
    return <MetricValue metric={variance} render={(value) => String(value)} showTag={false} />;
  }
  const className =
    variance.value > 0 ? "wf-ros-late" : variance.value < 0 ? "wf-ros-early" : "wf-ros-ontime";
  return (
    <span className={className} title={variance.caveat ?? ""}>
      {signedMinutes(variance.value)}
    </span>
  );
}

export function RunOfShowTable({ items }: { items: readonly RunOfShowItem[] }) {
  const ordered = sortRunOfShow(items);
  return (
    <div className="wf-scroll">
      <table className="wf-table">
        <thead>
          <tr>
            <th>Planned</th>
            <th>Mins</th>
            <th>Phase</th>
            <th className="wf-wrap">Item</th>
            <th>Owner</th>
            <th>Zone</th>
            <th className="wf-wrap">Depends on</th>
            <th>Actual</th>
            <th>Variance</th>
            <th>Recorded by</th>
            <th>Seq</th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((item) => (
            <tr key={item.id}>
              <td className="wf-ros-time">{hourLabel(item.plannedAt)}</td>
              <td>{String(item.durationMin)}</td>
              <td>
                <span className="wf-ros-phase">{RUN_OF_SHOW_PHASE_LABEL[item.phase]}</span>
              </td>
              <td className="wf-wrap">
                {item.label}
                <span className="wf-attest-note">{item.detail}</span>
              </td>
              <td>{item.owner}</td>
              <td>{item.zoneId ?? "—"}</td>
              <td className="wf-wrap">{item.dependsOn.length > 0 ? item.dependsOn.join(", ") : "—"}</td>
              <td className={item.actualAt === null ? "wf-ros-actual-pending" : "wf-ros-time"}>
                {item.actualAt !== null ? hourLabel(item.actualAt) : "not recorded"}
              </td>
              <td>
                <Variance item={item} />
              </td>
              <td>{item.actualRecordedBy ?? "—"}</td>
              <td>{item.actualRecordedAtSeq !== null ? String(item.actualRecordedAtSeq) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RunOfShowSurface({ view, launchId }: { view: WorkforceView; launchId: string }) {
  const summary = summariseRunOfShow(view.runOfShow);
  const issues = findRunOfShowIssues(view.runOfShow);

  return (
    <main className="wf">
      <header className="wf-head">
        <p className="wf-kicker">Stanchion &middot; Workforce</p>
        <h1>Run of show</h1>
        <p className="wf-sub">
          {view.launchName} &middot; {view.venue} &middot; {view.day}. Every line has an owner and,
          where it matters, what has to be finished first. The actual column is filled in by a person
          on the day; an empty cell means nobody recorded it, not that nothing happened.
        </p>
        <WorkforceNav launchId={launchId} active="runofshow" />
      </header>

      <section className="wf-section">
        <h2>Schedule</h2>
        <p className="wf-note">
          {String(summary.total)} items.{" "}
          <MetricValue metric={summary.recorded} render={(value) => String(value) + " with an actual time recorded"} />
          . Worst drift so far:{" "}
          <MetricValue metric={summary.worstLateMinutes} render={(value) => signedMinutes(value)} />.
        </p>
        <RunOfShowTable items={view.runOfShow} />
        <p className="wf-ros-print-hint">
          Print this page for the wall copy. The print sheet drops the navigation and the staged
          command panels and keeps the schedule.
        </p>
      </section>

      {issues.length > 0 ? (
        <section className="wf-section">
          <h2>Dependency warnings</h2>
          <p className="wf-note">
            Items scheduled to start before something they depend on is due to finish. Worth settling
            before the day rather than discovering at 07:30.
          </p>
          <ul className="wf-alerts">
            {issues.map((issue, index) => (
              <li key={issue.itemId + String(index)}>
                <b>{issue.itemId}</b> &mdash; {issue.detail}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
