/**
 * The public rules page: /rules/[launchId].
 *
 * Guest-facing. Big type, high contrast, one column, no chrome. It shows the
 * CURRENT version number so a guest can tell whether the sign in front of them
 * and the page in their hand are the same rule.
 *
 * This is one of the three renderings of a single `PolicySpec`; the clause list
 * is the same one the signage and the staff script come from.
 */
import { deriveClauses, draftFromSpec, gracePeriodMetric, perPersonLimitMetric } from "./policy";
import { MetricValue } from "./provenance-ui";
import { getPlanningSnapshot } from "./seed";
import { UNIT, fmtInstant, fmtInt } from "./units";
import "./public-rules.css";

export function PublicRulesPage({ launchId }: { launchId: string }) {
  const snapshot = getPlanningSnapshot(launchId);
  const brief = snapshot.brief;
  const published = snapshot.policy;
  const spec = published.spec;
  const clauses = deriveClauses(draftFromSpec(spec));

  return (
    <main className="rules">
      <p className="rules-version">
        <span>Rules · Version {spec.version}</span>
        <span>In force from {fmtInstant(published.effectiveAt)}</span>
      </p>

      <h1>{brief.name}</h1>
      <p className="rules-where">
        {brief.venue}, {brief.city}. Doors {fmtInstant(brief.opensAt)}. Close {fmtInstant(brief.closesAt)}.
      </p>

      <div className="rules-headline">
        <p>
          A place in the line is a forecast, not a guarantee. If it becomes a firm promise we will tell you,
          and we will tell you just as clearly if it stops being one.
        </p>
      </div>

      <ol className="rules-list">
        {clauses.map((c) => (
          <li key={c.id}>
            <div>
              <h2>{c.title}</h2>
              <p>{c.publicText}</p>
            </div>
          </li>
        ))}
      </ol>

      <footer className="rules-foot">
        <h2>Where the numbers on this page come from</h2>
        <dl>
          <div>
            <dt>Limit per person</dt>
            <dd>
              <MetricValue metric={perPersonLimitMetric(spec)} format={fmtInt} unit="per person" detail={false} />
            </dd>
          </div>
          <div>
            <dt>Grace period if you step out of the line</dt>
            <dd>
              <MetricValue metric={gracePeriodMetric(spec)} format={fmtInt} unit={UNIT.minutes} detail={false} />
            </dd>
          </div>
        </dl>

        <p>
          This page always shows the version currently in force.{" "}
          {spec.supersedes === undefined
            ? "This is the first published version."
            : "It supersedes version " + spec.supersedes + "."}{" "}
          Published by {published.approver}, {published.approverRole}.
        </p>
        <p>
          If a member of crew tells you something different from this page, ask them for the version number
          on their script. It should be {spec.version}.
        </p>
      </footer>
    </main>
  );
}
