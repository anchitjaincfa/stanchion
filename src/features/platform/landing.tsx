/**
 * Public landing page.
 *
 * Owned by the platform workstream. The claims here are deliberately modest:
 * everything stated is something the product actually does, and every number
 * carries its source. See docs/RESEARCH.md for the flagged figures we refuse
 * to present as fact.
 */
import Link from "next/link";
import "./landing.css";

const BEFORE: [string, string][] = [
  ["Map the line", "Typed queue segments with real capacity maths, not a drawing."],
  ["Write the rules", "One immutable policy version becomes the public page, the signage and the staff script."],
  ["Schedule crew and backups", "Required versus assigned by role and hour, with a standby pool actually wired to replacement."],
];

const DURING: [string, string][] = [
  ["Run the entrance", "Anonymous credentials. No ID documents stored. Offline token blocks that reconcile."],
  ["Hold the product limits", "Inventory moves through received, inspected, saleable, reserved, redeemed. Never one number."],
  ["Keep the headcount", "Correctable counters that retain the prior value, the actor and the reason."],
];

const AFTER: [string, string][] = [
  ["Attendance and waits", "Every figure tagged with how it was obtained, and marked unavailable when it was not measured."],
  ["Incident notes", "ICS-214 chronology, ordered by recorded sequence, that survives replay."],
  ["A launch report", "Frozen at a basis sequence. Refreshing it later cannot change the totals."],
];

function Trio({ kicker, title, rows }: { kicker: string; title: string; rows: [string, string][] }) {
  return (
    <section className="trio">
      <p className="kicker">{kicker}</p>
      <h2>{title}</h2>
      <dl>
        {rows.map(([term, detail]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function LandingPage() {
  return (
    <main className="landing">
      <header className="hero">
        <p className="wordmark">STANCHION</p>
        <h1>
          Plan the line. Run the drop.
          <br />
          <span>Prove every decision.</span>
        </h1>
        <p className="lede">
          The operations platform for capacity-constrained IRL product launches. Built for the
          white-label city crew an experiential agency puts in front of its brand client.
        </p>
        <div className="cta">
          <Link className="primary" href="/demo">
            Open the live demo
          </Link>
          <a className="secondary" href="#why">
            Why this exists
          </a>
        </div>
      </header>

      <section id="why" className="why">
        <h2>The failure this prevents</h2>
        <p>
          The dangerous failure at a hyped drop is not an inaccurate headcount. It is continuing to
          imply service to people who cannot be served.
        </p>
        <ul className="incidents">
          <li>
            <strong>Swatch x Audemars Piguet, May 2026.</strong> Police responded at 4am in King of
            Prussia and the entire mall stayed shut until noon. Oak Brook called police at 2:47am and
            closed for two days. Swatch did not open 15 US stores that Saturday.
          </li>
          <li>
            <strong>Vans, Midtown Manhattan, April 2026.</strong> Crowd pushing, roughly ten officers,
            two arrests, store shut down.
          </li>
          <li>
            <strong>Pop Mart, 2025.</strong> The UK suspended in-store Labubu sales nationwide after
            crowd surges. One San Francisco store stopped carrying the line permanently.
          </li>
        </ul>
        <p className="footnote">
          Sources in <code>docs/RESEARCH.md</code>. Experiential marketing spend reached $138.9bn in
          2025 (PQ Media, June 2026). That figure describes the category&rsquo;s health, not this
          product&rsquo;s addressable market, and we do not present it as one.
        </p>
      </section>

      <div className="acts">
        <Trio kicker="Before" title="Get the line right on paper" rows={BEFORE} />
        <Trio kicker="During" title="Hold it together on the day" rows={DURING} />
        <Trio kicker="After" title="Prove what happened" rows={AFTER} />
      </div>

      <section className="ledger">
        <p className="kicker">The spine</p>
        <h2>The Promise Ledger</h2>
        <p>
          Three things get routinely conflated, and only the third is a promise: a <em>forecast</em>{" "}
          that this part of the queue is likely to be served, an <em>eligibility</em> to buy under a
          policy version, and a <em>commitment</em> where inventory and throughput have actually been
          reserved.
        </p>
        <p>
          Stanchion publishes them separately, so a cutoff can be defended afterwards. It reports the
          last position with physically backed stock behind it, and when inventory becomes uncertain
          it refuses to issue new promises rather than publish false precision.
        </p>
        <p className="footnote">
          It will never promise an exact wait time, a specific variant that has not been reserved, or
          that a message was received because a mock adapter accepted it.
        </p>
      </section>

      <footer className="foot">
        <span>Stanchion</span>
        <span>Demo data only. No real launch, no real guests.</span>
      </footer>
    </main>
  );
}
