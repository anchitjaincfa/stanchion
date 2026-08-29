/**
 * Permits and compliance checklist.
 *
 * A starting checklist with dates and sources attached, not a legal database.
 * Unverified figures render as UNVERIFIED with their caveat on screen; they are
 * never dressed up as law to make the page look complete.
 */
import Link from "next/link";
import { MetricValue, ProvenanceChip } from "./provenance-ui";
import {
  COMPLIANCE_ITEMS,
  GUARD_LICENSING_ITEMS,
  PERMITS_STANDING_DISCLOSURE,
  PERMIT_CITIES,
  figureText,
  permitItemsForCity,
} from "./permits";
import type { PermitCategory, PermitFigure } from "./permits";
import { getPlanningSnapshot } from "./seed";
import { Banner, PlanningFooter, PlanningShell } from "./shell";
import { CONFIRM_WITH_AUTHORITY, REFERENCE_VERIFIED_AS_OF } from "./reference";
import "./planning.css";

const CATEGORY_LABEL: Record<PermitCategory, string> = {
  process: "Process",
  lead_time: "Lead time",
  fee: "Fees",
  insurance: "Insurance",
  police: "Police detail",
  trigger: "What triggers a permit",
  guidance: "Practical guidance",
};

const CATEGORY_ORDER: readonly PermitCategory[] = [
  "process",
  "trigger",
  "lead_time",
  "fee",
  "insurance",
  "police",
  "guidance",
];

export function PermitsChecklistPage({
  launchId,
  cityId,
}: {
  launchId: string;
  cityId: string | undefined;
}) {
  const snapshot = getPlanningSnapshot(launchId);
  const known = PERMIT_CITIES.some((c) => c.id === cityId);
  const activeCity = known && cityId !== undefined ? cityId : snapshot.brief.cityId;
  const items = permitItemsForCity(activeCity);
  const cityLabel = PERMIT_CITIES.find((c) => c.id === activeCity)?.label ?? activeCity;

  return (
    <PlanningShell
      launchId={launchId}
      active="permits"
      title="Permits and compliance checklist"
      lede={PERMITS_STANDING_DISCLOSURE}
    >
      <section className="pl-section">
        <Banner tone="warn" title="This is a checklist, not legal advice and not a legal database">
          <p>
            Every item below is {CONFIRM_WITH_AUTHORITY}. Where research could not verify a figure it is
            tagged UNVERIFIED and shown with its caveat rather than left out or guessed at — an absent line
            item is how a fee becomes a surprise, and a fabricated one is how it becomes a liability.
          </p>
        </Banner>

        <nav className="pl-nav" aria-label="City">
          {PERMIT_CITIES.map((c) => (
            <Link
              key={c.id}
              href={"/demo/" + launchId + "/permits?city=" + c.id}
              aria-current={c.id === activeCity ? "page" : undefined}
            >
              {c.label}
              {c.id === snapshot.brief.cityId ? " · this launch" : ""}
            </Link>
          ))}
        </nav>
      </section>

      {CATEGORY_ORDER.map((category) => {
        const group = items.filter((i) => i.category === category);
        if (group.length === 0) return null;
        return (
          <section className="pl-section" key={category}>
            <h2>
              {cityLabel} — {CATEGORY_LABEL[category]}
            </h2>
            <div className="pl-tablewrap">
              <table className="pl-table" style={{ minWidth: "820px" }}>
                <caption>
                  {group[0].authority}. Verified as of {group[0].verifiedAsOf}.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Figure</th>
                    <th scope="col">Detail</th>
                    <th scope="col">Confirm</th>
                  </tr>
                </thead>
                <tbody>
                  {group.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <strong>{i.title}</strong>
                        <div className="metric__detail">{i.cityLabel}</div>
                      </td>
                      <td>
                        <MetricValue<PermitFigure>
                          metric={i.figure}
                          format={figureText}
                          inline
                          detail={false}
                        />
                        {i.figure.kind === "measured" && i.figure.caveat !== undefined ? (
                          <div className="metric__detail">{i.figure.caveat}</div>
                        ) : null}
                      </td>
                      <td>{i.detail}</td>
                      <td>
                        <div className="metric__detail">
                          {i.confirmation}
                          <br />
                          Source: {i.source}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <section className="pl-section">
        <h2>Compliance reference</h2>
        <p>
          Three of these are frequently repeated as if they were the same kind of thing. They are not: one is
          binding law in one state, one is a proposal that is not in force anywhere, and one is vendor
          guidance that has been quoted so often it sounds statutory.
        </p>
        <div className="pl-grid">
          {COMPLIANCE_ITEMS.map((c) => (
            <div className="pl-card" key={c.id}>
              <p className="pl-stat__label" style={{ marginBottom: "8px" }}>
                <ProvenanceChip tag={c.provenance} />
              </p>
              <h3 style={{ margin: "0 0 6px", fontSize: "15px" }}>{c.title}</h3>
              <p style={{ fontSize: "13px", lineHeight: 1.6, color: "var(--s-text-dim)", margin: "0 0 10px" }}>
                {c.body}
              </p>
              {c.figure !== null ? (
                <div style={{ margin: "0 0 10px" }}>
                  <MetricValue<PermitFigure> metric={c.figure} format={figureText} />
                </div>
              ) : null}
              <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12.5px", lineHeight: 1.6, color: "var(--s-text-dim)" }}>
                {c.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
              <p className="pl-inline-note">
                Source: {c.source}. Verified as of {c.verifiedAsOf}.
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="pl-section">
        <h2>Security guard licensing</h2>
        <p>
          A guard who is not licensed in the state cannot lawfully work the door, whatever the vendor invoice
          says. Two of these four were verified against a primary source in research and two were not.
        </p>
        <div className="pl-tablewrap">
          <table className="pl-table" style={{ minWidth: "720px" }}>
            <caption>Guard licensing by state. Verified as of {REFERENCE_VERIFIED_AS_OF}.</caption>
            <thead>
              <tr>
                <th scope="col">State</th>
                <th scope="col">Credential</th>
                <th scope="col">Requirements</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {GUARD_LICENSING_ITEMS.map((g) => (
                <tr key={g.state}>
                  <td>
                    <strong>{g.state}</strong>
                  </td>
                  <td>{g.credential}</td>
                  <td>{g.requirements}</td>
                  <td>
                    <MetricValue<PermitFigure> metric={g.figure} format={figureText} inline detail={false} />
                    <div className="metric__detail">
                      {g.source}. Verified as of {g.verifiedAsOf}.
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <PlanningFooter>
        <p>
          Seeded from <code>contracts/reference/permits.json</code>,{" "}
          <code>contracts/reference/compliance.json</code> and{" "}
          <code>contracts/reference/staffing.json</code>, all verified as of {REFERENCE_VERIFIED_AS_OF}.
          Permit requirements change without notice and are fact-specific.
        </p>
        <p>
          Stanchion does not conclude that a launch is compliant. This checklist informs the person who has
          to make that call and records what they were shown when they made it.
        </p>
      </PlanningFooter>
    </PlanningShell>
  );
}
