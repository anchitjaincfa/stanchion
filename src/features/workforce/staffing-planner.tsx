/**
 * The staffing planner surface.
 *
 * Server component. Everything on this page is derived from a pure view of the
 * published plan and roster; the only interactive parts are the two controls
 * that stage a command, and they are marked as staging rather than committing.
 */
import "./workforce.css";
import type { WorkforceView } from "./fixture";
import { CoverageConflicts, CoverageGrid } from "./coverage-grid";
import { CrewRosterSection } from "./crew-roster";
import { CostRollUpTable } from "./cost-rollup";
import { GuardLicensingTable, SafetyRequirements, SecurityBandTable } from "./safety-requirements";
import { WorkforceNav } from "./nav";
import { buildPublishCrewRoster, buildPublishStaffingPlan, describeEnvelope } from "./commands";
import { roleRef } from "./reference";
import { hourLabel, offsetLabel } from "./time";

export function StaffingPlanner({ view, launchId }: { view: WorkforceView; launchId: string }) {
  const offsetSuffix = offsetLabel(view.requirements.length > 0 ? view.requirements[0].fromHour : "");

  return (
    <main className="wf">
      <header className="wf-head">
        <p className="wf-kicker">Stanchion &middot; Workforce</p>
        <h1>Staffing plan</h1>
        <p className="wf-sub">
          {view.launchName} &middot; {view.venue} &middot; {view.day} ({offsetSuffix}). Required
          against assigned by role and hour, with the standby pool, the two safety figures kept
          apart, and what the crew is estimated to cost.
        </p>
        <WorkforceNav launchId={launchId} active="staffing" />
      </header>

      <section className="wf-section">
        <h2>Safety figures</h2>
        <p className="wf-note">
          One of these is a standard. The other is guidance with a human name against it. They are
          rendered differently because they are different kinds of claim.
        </p>
        <SafetyRequirements
          launchId={launchId}
          occupantLoad={view.occupantLoad}
          crowdManagers={view.crowdManagers}
          securityRange={view.securityRange}
          signOff={view.securitySignOff}
          requirements={view.requirements}
          offsetSuffix={offsetSuffix}
        />
      </section>

      <section className="wf-section">
        <h2>Coverage</h2>
        <p className="wf-note">
          Required against assigned by role and hour. Roles marked SAFETY are flagged as safety roles
          in the reference contract. A red cell is an hour where the plan asks for people who are not
          on the roster.
        </p>
        <CoverageGrid coverage={view.coverage} />
      </section>

      <section className="wf-section">
        <h2>Requirements as published</h2>
        <div className="wf-scroll">
          <table className="wf-table">
            <thead>
              <tr>
                <th>Requirement</th>
                <th>Role</th>
                <th>From</th>
                <th>To</th>
                <th>Count</th>
                <th className="wf-wrap">Why</th>
              </tr>
            </thead>
            <tbody>
              {view.requirements.map((requirement) => {
                const reference = roleRef(requirement.role);
                return (
                  <tr key={requirement.id}>
                    <td>{requirement.id}</td>
                    <td>
                      {reference.label}
                      {reference.safetyRole ? <span className="wf-safety-flag">SAFETY</span> : null}
                    </td>
                    <td>{hourLabel(requirement.fromHour)}</td>
                    <td>{hourLabel(requirement.toHour)}</td>
                    <td>{String(requirement.count)}</td>
                    <td className="wf-wrap">{requirement.rationale}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="wf-section">
        <h2>Scheduling conflicts</h2>
        <p className="wf-note">
          Overlapping requirement windows and people booked into two places at once. Windows are
          half-open, so a shift handover at the top of the hour is not a conflict.
        </p>
        <CoverageConflicts coverage={view.coverage} />
      </section>

      <section className="wf-section">
        <h2>Crew roster</h2>
        <p className="wf-note">
          Every shift, its status, and whether it is primary or standby. Statuses move
          planned &rarr; confirmed &rarr; on site &rarr; on station &rarr; released, with no-show and
          cancellation as recorded branches rather than deletions.
        </p>
        <CrewRosterSection roster={view.roster} asOf={view.asOf} launchId={launchId} />
      </section>

      <section className="wf-section">
        <h2>Security guidance bands</h2>
        <p className="wf-note">
          The full published range, for the record. Stanchion shows the band and the span; a named
          person decides the number.
        </p>
        <SecurityBandTable />
      </section>

      <section className="wf-section">
        <h2>Guard licensing</h2>
        <p className="wf-note">
          What a licensed guard needs in each state we hold guidance for, and how confident we are in
          each row.
        </p>
        <GuardLicensingTable />
      </section>

      <section className="wf-section">
        <h2>Estimated staffing cost</h2>
        <p className="wf-note">
          From the published day-rate bands. A range, because the source is a range.
        </p>
        <CostRollUpTable cost={view.cost} />
      </section>

      <section className="wf-section">
        <h2>Commands this page publishes</h2>
        <p className="wf-note">
          Every write on this surface goes through the frozen command catalogue. These are the
          envelopes the current plan and roster produce. Idempotency keys are derived from the
          content, so republishing an unchanged plan is a no-op rather than a second plan.
        </p>
        <div className="wf-staged">
          <h4>PublishStaffingPlan</h4>
          <pre>{describeEnvelope(buildPublishStaffingPlan(launchId, view.requirements))}</pre>
        </div>
        <div className="wf-staged">
          <h4>PublishCrewRoster</h4>
          <pre>{describeEnvelope(buildPublishCrewRoster(launchId, view.roster))}</pre>
        </div>
      </section>
    </main>
  );
}
