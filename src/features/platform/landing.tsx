/**
 * Public landing page.
 *
 * Owned by the platform workstream. The claims are deliberately modest: every
 * statement here is something the product actually does, every incident is
 * sourced in docs/RESEARCH.md, and figures that research could not verify are
 * either absent or labelled. The demo numbers are labelled as demo numbers.
 */
import Link from "next/link";
import {
  CHECKED_IN,
  CUTOFF_CODE,
  FIXTURE_THROUGH_SEQ,
  FORECAST_BASIS_455,
  PROMISE_COUNT,
  WITHDRAWN_UNITS,
} from "@/demo";
import "./landing.css";

const BEFORE: [string, string][] = [
  ["Map the line", "Typed queue segments, each with its own dimensions and exactly one capacity method. Never an average of two."],
  ["Write the rules", "One immutable policy version becomes the public page, the signage and the staff script at the same moment."],
  ["Schedule crew and backups", "Required against assigned by role and hour, with a standby pool wired to an actual replacement command."],
];

const DURING: [string, string][] = [
  ["Run the entrance", "Anonymous credentials. No identity document stored. Offline token blocks that reconcile instead of overwriting."],
  ["Hold the product limits", "Inventory moves through expected, received, inspected, saleable, reserved, redeemed, withdrawn. Never one number."],
  ["Keep the headcount", "Correctable counters that retain the prior value, the actor and the reason. A correction is an entry, not an edit."],
];

const AFTER: [string, string][] = [
  ["Attendance and waits", "Every figure carries how it was obtained, and reads 'not measured' rather than zero when it was not."],
  ["Incident notes", "An ICS-214 chronology, ordered by recorded sequence, that survives replay unchanged."],
  ["A launch report", "Frozen at a basis sequence. Regenerating it later cannot move a number in it."],
];

function Trio({ kicker, title, rows }: { kicker: string; title: string; rows: [string, string][] }) {
  return (
    <section className="sl-trio">
      <p className="sl-kicker">{kicker}</p>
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
    <main className="sl-landing">
      <header className="sl-hero">
        <p className="sl-wordmark">STANCHION</p>
        <h1>
          Plan the line. Run the drop.
          <br />
          <span>Prove every decision.</span>
        </h1>
        <p className="sl-lede">
          The operations platform for capacity-constrained IRL product launches. Built for the
          white-label city crew an experiential agency puts in front of its brand client.
        </p>
        <div className="sl-cta">
          <Link className="sl-primary" href="/demo">
            Open the live demo
          </Link>
          <a className="sl-secondary" href="#why">
            Why this exists
          </a>
        </div>
        <p className="sl-hero-foot">
          The demo is one fixed launch of {FIXTURE_THROUGH_SEQ} events. It replays identically every
          time, because a demo built on random data is a demo that cannot be checked.
        </p>
      </header>

      <section id="why" className="sl-why">
        <h2>The failure this prevents</h2>
        <p>
          The dangerous failure at a hyped drop is not an inaccurate headcount. It is continuing to
          imply service to people who cannot be served.
        </p>
        <ul className="sl-incidents">
          <li>
            <strong>Swatch x Audemars Piguet, 16 May 2026.</strong> Around a hundred police responded
            at 4am in King of Prussia and the entire mall stayed shut until noon. Oak Brook called
            police at 2:47am and closed for two days. Swatch did not open 15 US stores that Saturday.
          </li>
          <li>
            <strong>Vans, Midtown Manhattan, 30 April 2026.</strong> Crowd pushing at the store,
            roughly ten officers, two arrests, and the store shut down.
          </li>
          <li>
            <strong>Pop Mart, 2025.</strong> The UK suspended in-store Labubu sales nationwide after
            crowd surges. One San Francisco store stopped carrying the line permanently.
          </li>
        </ul>
        <p className="sl-footnote">
          Sources in <code>docs/RESEARCH.md</code>. Experiential marketing spend reached $138.9bn in
          2025 (PQ Media, June 2026) — a figure that describes the category&rsquo;s health, not this
          product&rsquo;s addressable market, and we do not present it as one. Research also found no
          purpose-built software marketed for in-person retail drop queue operations, which is an
          absence of evidence rather than proof of a gap.
        </p>
      </section>

      <div className="sl-acts">
        <Trio kicker="Before" title="Get the line right on paper" rows={BEFORE} />
        <Trio kicker="During" title="Hold it together on the day" rows={DURING} />
        <Trio kicker="After" title="Prove what happened" rows={AFTER} />
      </div>

      <section className="sl-ledger">
        <p className="sl-kicker">The spine</p>
        <h2>The Promise Ledger</h2>
        <p>
          Three things get routinely conflated, and only the third is a promise: a <em>forecast</em>{" "}
          that this part of the queue is likely to be served, an <em>eligibility</em> to buy under a
          policy version, and a <em>commitment</em> where inventory and throughput have actually been
          reserved for a specific party.
        </p>
        <p>
          Stanchion publishes them separately, so a cutoff can be defended afterwards. It reports the
          last position with physically backed stock behind it, keeps override-promised parties in a
          list that never extends that frontier, and when inventory becomes uncertain it refuses to
          issue new promises rather than publish false precision.
        </p>

        <figure className="sl-frontiers">
          <figcaption>
            From the demo, at the moment the brand withdraws {WITHDRAWN_UNITS} pairs mid-drop
          </figcaption>
          <dl>
            <div>
              <dt className="sl-firm">Firm through</dt>
              <dd>
                <span className="sl-code">{CUTOFF_CODE}</span>
                <span>Every position before it holds a physically backed reservation.</span>
              </dd>
            </div>
            <div>
              <dt className="sl-forecast">Forecast band</dt>
              <dd>
                <span className="sl-code">
                  {FORECAST_BASIS_455.lowThrough} – {FORECAST_BASIS_455.highThrough}
                </span>
                <span>
                  An estimate under stated assumptions, central{" "}
                  {FORECAST_BASIS_455.centralThrough}. Not a commitment to anyone.
                </span>
              </dd>
            </div>
            <div>
              <dt className="sl-atrisk">At risk</dt>
              <dd>
                <span className="sl-code">92 of {PROMISE_COUNT}</span>
                <span>
                  Issued promises whose backing was impaired. The arithmetic shortfall is only 60 —
                  the other 32 pairs exist but nothing records whose they are.
                </span>
              </dd>
            </div>
          </dl>
        </figure>

        <p className="sl-footnote">
          It will never promise an exact wait time, a specific variant that has not been reserved, or
          that a message was received because a mock adapter accepted it. It does not certify safety
          or compliance: the line map, the density figures, the staffing ratios and the permit
          checklist inform a human decision and are labelled with where they came from.
        </p>
      </section>

      <section className="sl-close">
        <h2>See it break, then see it hold</h2>
        <p>
          {CHECKED_IN} people in the line, {PROMISE_COUNT} of them promised a pair, and then the
          brand withdraws {WITHDRAWN_UNITS} pairs on a quality hold.
        </p>
        <Link className="sl-primary" href="/demo">
          Open the live demo
        </Link>
      </section>

      <footer className="sl-foot">
        <span>Stanchion</span>
        <span>Demo data only. No real launch, no real guests.</span>
      </footer>
    </main>
  );
}
