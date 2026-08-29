/**
 * Readiness gates and the go / no-go view.
 *
 * The verdict on this page is an input to a human decision. It is never a
 * certification, and the copy says so where a reader will actually see it.
 *
 * Two gates are computed rather than asserted, and are labelled DERIVED so
 * nobody looks for the tick box: staffing coverage comes from the grid, and
 * blocking risks come from the published DIM-ICE register. Neither can be
 * cleared by ticking, and the verdict is red while either is unmet regardless of
 * what else has been signed.
 */
import "./workforce.css";
import type { WorkforceView } from "./fixture";
import type { EvaluatedGate, ReadinessEvaluation } from "./readiness";
import { dimIceLabel } from "./readiness";
import { WorkforceNav } from "./nav";
import { buildEvaluateReadiness, describeEnvelope } from "./commands";
import { roleRef } from "./reference";
import { titleCase } from "./format";

function GateRow({ gate }: { gate: EvaluatedGate }) {
  return (
    <tr>
      <td>{gate.id}</td>
      <td className="wf-wrap">
        {gate.label}
        {gate.derived ? <span className="wf-gate-derived" style={{ marginLeft: "6px" }}>DERIVED</span> : null}
        <span className="wf-attest-note">{gate.detail}</span>
      </td>
      <td>{gate.blocking ? "Blocking" : "Advisory"}</td>
      <td>
        <span className={"wf-gate-state " + (gate.satisfied ? "wf-gate-met" : "wf-gate-unmet")}>
          {gate.satisfied ? "MET" : "NOT MET"}
        </span>
      </td>
      <td>{gate.owner}</td>
      <td className="wf-wrap">{gate.evidence ?? "none recorded"}</td>
      <td className="wf-wrap">
        {gate.blockedBy.length > 0 ? gate.blockedBy.join(", ") : "—"}
        <span className="wf-attest-note">{gate.reasons.join(" ")}</span>
      </td>
    </tr>
  );
}

export function ReadinessVerdict({ readiness }: { readiness: ReadinessEvaluation }) {
  const unmetBlocking = readiness.gates.filter((gate) => gate.blocking && !gate.satisfied).length;
  return (
    <div className={"wf-verdict " + (readiness.ready ? "wf-verdict-go" : "wf-verdict-nogo")}>
      <h2>{readiness.ready ? "All gates met" : "Not ready"}</h2>
      <p>
        {readiness.ready
          ? "Every blocking gate is met, no risk row is flagged as blocking, and the coverage grid is whole. That is what the record shows; the decision to open is still the event lead's."
          : String(unmetBlocking) +
            " blocking gate(s) unmet, " +
            String(readiness.unresolvedBlockingRisks.length) +
            " blocking risk row(s) open, " +
            String(readiness.shortRoles.length) +
            " role(s) short. Stanchion does not conclude safety or compliance; this is the state of the record, presented so a person can decide."}
      </p>
    </div>
  );
}

export function ReadinessBlockers({ readiness }: { readiness: ReadinessEvaluation }) {
  if (readiness.blockers.length === 0) {
    return <p className="wf-empty">Nothing is currently blocking.</p>;
  }
  return (
    <ul className="wf-alerts">
      {readiness.blockers.map((blocker, index) => (
        <li
          key={blocker.kind + String(index)}
          className={blocker.kind === "blocking_risk" || blocker.kind === "staffing_shortfall" ? "wf-alert-hard" : undefined}
        >
          <b>{blocker.label}</b> &mdash; {blocker.detail}
          {blocker.owner !== null ? " Owner: " + blocker.owner + "." : ""}
        </li>
      ))}
    </ul>
  );
}

export function ReadinessSurface({ view, launchId }: { view: WorkforceView; launchId: string }) {
  const readiness = view.readiness;
  return (
    <main className="wf">
      <header className="wf-head">
        <p className="wf-kicker">Stanchion &middot; Workforce</p>
        <h1>Readiness</h1>
        <p className="wf-sub">
          {view.launchName} &middot; {view.venue} &middot; {view.day}. Readiness cannot be concluded
          from workforce data alone, so this page consumes the published risk register and the
          coverage grid as well as the gates their owners have signed.
        </p>
        <WorkforceNav launchId={launchId} active="readiness" />
      </header>

      <section className="wf-section">
        <ReadinessVerdict readiness={readiness} />
      </section>

      <section className="wf-section">
        <h2>What is blocking</h2>
        <ReadinessBlockers readiness={readiness} />
      </section>

      <section className="wf-section">
        <h2>Gates</h2>
        <p className="wf-note">
          A gate marked DERIVED is computed, not asserted. It cannot be ticked, and it will not go
          green while the thing it measures is unmet. Gates that depend on a derived gate go red with
          it.
        </p>
        <div className="wf-scroll">
          <table className="wf-table">
            <thead>
              <tr>
                <th>Gate</th>
                <th className="wf-wrap">What it is</th>
                <th>Kind</th>
                <th>State</th>
                <th>Owner</th>
                <th className="wf-wrap">Evidence</th>
                <th className="wf-wrap">Depends on</th>
              </tr>
            </thead>
            <tbody>
              {readiness.gates.map((gate) => (
                <GateRow key={gate.id} gate={gate} />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="wf-section">
        <h2>Risk register, DIM-ICE</h2>
        <p className="wf-note">
          Published by the planning workstream. A row flagged as blocking readiness holds the gate
          shut on its own; residual rating and severity are shown for context, not as a score to
          argue with.
        </p>
        <div className="wf-scroll">
          <table className="wf-table">
            <thead>
              <tr>
                <th>Row</th>
                <th>Mode</th>
                <th>DIM-ICE</th>
                <th className="wf-wrap">Hazard</th>
                <th>Sev</th>
                <th>Lik</th>
                <th>Residual</th>
                <th>Blocking</th>
                <th>Owner</th>
                <th className="wf-wrap">Mitigation</th>
              </tr>
            </thead>
            <tbody>
              {view.riskRows.map((row) => (
                <tr key={row.id}>
                  <td>{row.id}</td>
                  <td>{titleCase(row.mode)}</td>
                  <td>{dimIceLabel(row)}</td>
                  <td className="wf-wrap">{row.hazard}</td>
                  <td>{String(row.severity)}</td>
                  <td>{String(row.likelihood)}</td>
                  <td className={row.residual === "high" ? "wf-attest-bad" : undefined}>
                    {titleCase(row.residual)}
                  </td>
                  <td className={row.blocksReadiness ? "wf-attest-bad" : undefined}>
                    {row.blocksReadiness ? "YES" : "no"}
                  </td>
                  <td>{row.owner}</td>
                  <td className="wf-wrap">{row.mitigation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="wf-section">
        <h2>Staffing coverage feeding this verdict</h2>
        <div className="wf-scroll">
          <table className="wf-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Peak required</th>
                <th>Peak assigned</th>
                <th>Standby pool</th>
                <th>Worst hour short by</th>
              </tr>
            </thead>
            <tbody>
              {view.coverage.rows.map((row) => (
                <tr key={row.role}>
                  <td>
                    {roleRef(row.role).label}
                    {row.safetyRole ? <span className="wf-safety-flag">SAFETY</span> : null}
                  </td>
                  <td>{String(row.peakRequired)}</td>
                  <td>{String(row.peakAssigned)}</td>
                  <td>{String(row.standbyPool)}</td>
                  <td className={row.worstShortfall > 0 ? "wf-attest-bad" : undefined}>
                    {String(row.worstShortfall)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="wf-section">
        <h2>Command this page publishes</h2>
        <p className="wf-note">
          EvaluateReadiness carries no payload. The server recomputes the verdict from the recorded
          state rather than accepting one from a browser, so a client cannot assert that a launch is
          ready.
        </p>
        <div className="wf-staged">
          <h4>EvaluateReadiness</h4>
          <pre>{describeEnvelope(buildEvaluateReadiness(launchId, readiness.gates))}</pre>
        </div>
      </section>
    </main>
  );
}
