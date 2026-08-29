/**
 * DIM-ICE risk register.
 *
 * Two views of the same rows: the table an owner works from, and the 3x3
 * matrix that shows where the register is thin. It is a register, not a
 * certificate, and it never resolves to a safe / not-safe verdict.
 */
import type { RiskRow } from "../../contracts/commands";
import { MetricValue } from "./provenance-ui";
import { PublishButton } from "./publish-button";
import {
  INFLUENCE_LABEL,
  INFLUENCE_MEANING,
  PHASE_LABEL,
  PHASE_MEANING,
  REGISTER_DISCLAIMER,
  RISK_INFLUENCES,
  RISK_MODES,
  RISK_PHASES,
  buildMatrix,
  exposureIndex,
  isBlocking,
  isDisputedBlocking,
  orderedRows,
  riskReadiness,
} from "./risk";
import type { RiskMode } from "./risk";
import { getPlanningSnapshot } from "./seed";
import { Banner, PlanningFooter, PlanningShell } from "./shell";
import "./planning.css";

function Matrix({ rows, mode }: { rows: readonly RiskRow[]; mode: RiskMode }) {
  const cells = buildMatrix(rows, mode);
  return (
    <div className="pl-tablewrap">
      <table className="pl-table" style={{ minWidth: "620px" }}>
        <caption>
          {mode === "normal" ? "Normal operation" : "Emergency"} — phases down, influences across. An empty
          cell is not a clean cell; it is a cell nobody has looked at.
        </caption>
        <thead>
          <tr>
            <th scope="col">Phase \ Influence</th>
            {RISK_INFLUENCES.map((inf) => (
              <th key={inf} scope="col" title={INFLUENCE_MEANING[inf]}>
                {INFLUENCE_LABEL[inf]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RISK_PHASES.map((phase) => (
            <tr key={phase}>
              <th scope="row" title={PHASE_MEANING[phase]} style={{ borderBottom: "1px solid var(--s-border)" }}>
                {PHASE_LABEL[phase]}
              </th>
              {RISK_INFLUENCES.map((influence) => {
                const cell = cells.find((c) => c.phase === phase && c.influence === influence);
                const count = cell === undefined ? 0 : cell.rows.length;
                const blocking = cell === undefined ? 0 : cell.blockingCount;
                const worst = cell === undefined ? null : cell.worstResidual;
                return (
                  <td key={influence} className={blocking > 0 ? "is-blocking" : undefined}>
                    {count === 0 ? (
                      <em style={{ color: "var(--s-text-faint)" }}>no rows recorded</em>
                    ) : (
                      <>
                        <strong>
                          {count} row{count === 1 ? "" : "s"}
                        </strong>
                        {worst !== null ? (
                          <div className="metric__detail">
                            <span className={"pl-dot state-" + (worst === "high" ? "hold" : worst === "medium" ? "constrained" : "open")} />
                            worst residual: {worst}
                          </div>
                        ) : null}
                        {blocking > 0 ? (
                          <div className="metric__detail" style={{ color: "var(--s-hold)" }}>
                            {blocking} blocking readiness
                          </div>
                        ) : null}
                        <div className="metric__detail">
                          {(cell === undefined ? [] : cell.rows).map((r) => r.id).join(", ")}
                        </div>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RiskRegisterPage({ launchId }: { launchId: string }) {
  const snapshot = getPlanningSnapshot(launchId);
  const rows = snapshot.risks;
  const readiness = riskReadiness(rows);
  const ordered = orderedRows(rows);

  return (
    <PlanningShell
      launchId={launchId}
      active="risk"
      title="DIM-ICE risk register"
      lede={REGISTER_DISCLAIMER}
    >
      <section className="pl-section">
        <h2>Readiness contribution</h2>
        {readiness.ready ? (
          <Banner tone="ok" title="No blocking rows stand against readiness">
            <p>{readiness.note}</p>
          </Banner>
        ) : (
          <Banner tone="block" title={readiness.blocking.length + " row(s) block readiness"}>
            <p>{readiness.note}</p>
            <ul>
              {readiness.blocking.map((r) => (
                <li key={r.id}>
                  <strong>{r.id}</strong> — {r.hazard} (owner: {r.owner})
                </li>
              ))}
            </ul>
          </Banner>
        )}

        {readiness.disputed.length > 0 ? (
          <Banner
            tone="warn"
            title={readiness.disputed.length + " row(s) marked blocking without a high residual"}
          >
            <p>
              These rows are flagged as blocking but their recorded residual is not high. Either the residual
              is understated or the blocking flag is. A named owner has to resolve which — the register will
              not resolve it for them.
            </p>
            <ul>
              {readiness.disputed.map((r) => (
                <li key={r.id}>
                  <strong>{r.id}</strong> — residual {r.residual} · {r.hazard}
                </li>
              ))}
            </ul>
          </Banner>
        ) : null}

        <div className="pl-grid">
          <div className="pl-stat">
            <p className="pl-stat__label">Rows recorded</p>
            <div className="pl-stat__body">
              <span className="metric__value">{rows.length}</span>
            </div>
          </div>
          <div className="pl-stat">
            <p className="pl-stat__label">Residual: high / medium / low</p>
            <div className="pl-stat__body">
              <span className="metric__value">
                {readiness.counts.high} / {readiness.counts.medium} / {readiness.counts.low}
              </span>
            </div>
          </div>
        </div>
        <p className="pl-inline-note">
          There is no aggregate risk score here and there will not be one. Summing a register into a single
          number is how a high-severity row disappears behind nine low ones.
        </p>
      </section>

      <section className="pl-section">
        <h2>The 3×3 matrix, both modes</h2>
        <p>
          DIM-ICE runs twice: once for how the launch is meant to work, and once for what happens when it
          does not. A register with nothing in the emergency mode is a register that has only planned for the
          good day.
        </p>
        <div className="pl-split">
          {RISK_MODES.map((mode) => (
            <Matrix key={mode} rows={rows} mode={mode} />
          ))}
        </div>
      </section>

      <section className="pl-section">
        <h2>Rows</h2>
        <p>
          Ordered blocking first, then by residual, then by severity × likelihood. Every row names a hazard,
          the evidence behind it, a mitigation and one accountable owner.
        </p>
        <div className="pl-tablewrap">
          <table className="pl-table" style={{ minWidth: "1000px" }}>
            <caption>
              Risk register rows. Tagged mode × phase × influence per DIM-ICE.
            </caption>
            <thead>
              <tr>
                <th scope="col">Id</th>
                <th scope="col">Tags</th>
                <th scope="col">Hazard and evidence</th>
                <th scope="col">S</th>
                <th scope="col">L</th>
                <th scope="col">S×L</th>
                <th scope="col">Mitigation</th>
                <th scope="col">Owner</th>
                <th scope="col">Residual</th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((r) => (
                <tr key={r.id} className={isBlocking(r) ? "is-blocking" : undefined}>
                  <td>
                    <code>{r.id}</code>
                    {isBlocking(r) ? (
                      <div className="pl-tag" style={{ marginTop: "5px", color: "var(--s-hold)" }}>
                        BLOCKS READINESS
                      </div>
                    ) : null}
                    {isDisputedBlocking(r) ? (
                      <div className="pl-tag" style={{ marginTop: "5px", color: "var(--s-constrained)" }}>
                        FLAGGED, RESIDUAL NOT HIGH
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <span className="pl-tag">{r.mode}</span>{" "}
                    <span className="pl-tag">{PHASE_LABEL[r.phase]}</span>{" "}
                    <span className="pl-tag">{INFLUENCE_LABEL[r.influence]}</span>
                  </td>
                  <td>
                    <strong>{r.hazard}</strong>
                    {r.evidence !== undefined ? <div className="metric__detail">{r.evidence}</div> : null}
                  </td>
                  <td className="num">{r.severity}</td>
                  <td className="num">{r.likelihood}</td>
                  <td>
                    <MetricValue metric={exposureIndex(r)} inline detail={false} />
                  </td>
                  <td>{r.mitigation}</td>
                  <td>{r.owner}</td>
                  <td>
                    <span
                      className={
                        "pl-dot state-" +
                        (r.residual === "high" ? "hold" : r.residual === "medium" ? "constrained" : "open")
                      }
                    />
                    {r.residual}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="pl-section">
        <h2>Publish</h2>
        <PublishButton
          launchId={launchId}
          type="PublishRiskRegister"
          payload={{ rows }}
          label="Publish risk register"
        />
        <p className="pl-inline-note">
          Publishing records the register as it stands, blocking rows included. A register is publishable
          while it still blocks readiness — hiding a blocker to get a green light is the failure mode this
          design refuses to make convenient.
        </p>
      </section>

      <PlanningFooter>
        <p>{REGISTER_DISCLAIMER}</p>
        <p>
          Severity × likelihood is register arithmetic used to order the rows. It is not a probability, not a
          safety rating, and it is never summed across the register.
        </p>
      </PlanningFooter>
    </PlanningShell>
  );
}
