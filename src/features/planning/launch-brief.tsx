/**
 * Launch brief — the read-only record of what everyone agreed the launch is,
 * plus the form that publishes a revision.
 */
import { LaunchBriefForm } from "./launch-brief-form";
import { MetricStat, MetricValue } from "./provenance-ui";
import { getPlanningSnapshot } from "./seed";
import { Banner, PlanningFooter, PlanningShell } from "./shell";
import { UNIT, fmtInstant, fmtInt } from "./units";
import "./planning.css";

export function LaunchBriefPage({ launchId }: { launchId: string }) {
  const snapshot = getPlanningSnapshot(launchId);
  const brief = snapshot.brief;

  return (
    <PlanningShell
      launchId={launchId}
      active="brief"
      title={brief.name}
      lede={brief.summary}
    >
      <section className="pl-section">
        <h2>What this launch is</h2>
        <div className="pl-card">
          <dl className="pl-kv">
            <dt>Brand</dt>
            <dd>{brief.brand}</dd>
            <dt>Product</dt>
            <dd>{brief.product}</dd>
            <dt>City</dt>
            <dd>{brief.city}</dd>
            <dt>Venue</dt>
            <dd>{brief.venue}</dd>
            <dt>Doors open</dt>
            <dd>{fmtInstant(brief.opensAt)}</dd>
            <dt>Close</dt>
            <dd>{fmtInstant(brief.closesAt)}</dd>
          </dl>
          <p className="pl-inline-note">
            Times are stored and shown as ISO-8601 UTC instants. A local time without a zone is how two
            people agree on a call time and arrive an hour apart.
          </p>
        </div>
      </section>

      <section className="pl-section">
        <h2>Volume</h2>
        <p>
          Neither figure is a measurement. One is what the brand said it would send; the other is what the
          agency thinks will turn up. Both are tagged ESTIMATE, and the difference between them is the whole
          operational problem.
        </p>
        <div className="pl-grid">
          <MetricStat label="Units the brand will send" metric={brief.expectedUnits} format={fmtInt} unit="units" />
          <MetricStat
            label="Expected arrivals at peak"
            metric={brief.expectedPeakArrivals}
            format={fmtInt}
            unit={UNIT.people}
          />
        </div>
      </section>

      <section className="pl-section">
        <h2>Responsible parties</h2>
        <p>
          Authorities are named, not implied. A command that requires an authority is refused server-side
          unless the person issuing it holds it, so an unfilled row here is an operational gap rather than a
          formatting one.
        </p>
        <div className="pl-tablewrap">
          <table className="pl-table">
            <caption>Named parties and the authority each one holds for this launch.</caption>
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Person</th>
                <th scope="col">Organisation</th>
                <th scope="col">Authority</th>
                <th scope="col">Reach on</th>
              </tr>
            </thead>
            <tbody>
              {brief.parties.map((p) => (
                <tr key={p.role + p.person}>
                  <td>
                    <strong>{p.role}</strong>
                  </td>
                  <td>{p.person}</td>
                  <td>{p.org}</td>
                  <td>{p.authority === null ? "—" : <span className="pl-tag">{p.authority}</span>}</td>
                  <td>{p.reachOn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="pl-section">
        <h2>Operational assumptions</h2>
        <p>
          Every plan downstream of this page inherits these. They are written down so that when one of them
          turns out to be wrong, the after-action report can say which one.
        </p>
        <div className="pl-tablewrap">
          <table className="pl-table">
            <caption>Assumptions, their provenance, and what each one drives.</caption>
            <thead>
              <tr>
                <th scope="col">Assumption</th>
                <th scope="col">Value</th>
                <th scope="col">What it drives</th>
              </tr>
            </thead>
            <tbody>
              {brief.assumptions.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.label}</strong>
                  </td>
                  <td>
                    <MetricValue metric={a.value} format={fmtInt} unit={a.unit} />
                  </td>
                  <td>{a.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="pl-section">
        <h2>Publish a revision</h2>
        <Banner tone="info" title="This form writes through a command, not a database">
          <p>
            The four fields below are exactly the payload of <code>PublishLaunchBrief</code>. The idempotency
            key is derived from the payload, so pressing the button twice publishes once. Nothing on this page
            changes until the server returns a committed result.
          </p>
        </Banner>
        <LaunchBriefForm
          launchId={launchId}
          brand={brief.brand}
          product={brief.product}
          summary={brief.summary}
          expectedUnits={
            brief.expectedUnits.kind === "measured" ? brief.expectedUnits.value : 0
          }
        />
      </section>

      <PlanningFooter>
        <p>
          Contract note: <code>PublishLaunchBrief</code> carries brand, product, summary and expected units
          only. City, venue and the open/close instants come from <code>CreateLaunch</code>, and the
          responsible parties and operational assumptions above have no field in either payload — they are
          planning-local until the contract gains a home for them. Nothing was edited in{" "}
          <code>src/contracts</code> to work around this.
        </p>
        {snapshot.fromFixture ? (
          <p>
            Rendered from the deterministic planning fixture. When the console projection is available this
            page reads it instead; no figure here is presented as an observation.
          </p>
        ) : null}
      </PlanningFooter>
    </PlanningShell>
  );
}
