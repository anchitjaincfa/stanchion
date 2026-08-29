/**
 * Policy builder.
 *
 * One immutable version. Three renderings, all derived from the same clause
 * list, shown side by side so that a divergence is visible rather than
 * discovered at 6am by a guest who read the sign.
 */
import Link from "next/link";
import { MetricValue } from "./provenance-ui";
import {
  deriveClauses,
  draftFromSpec,
  gracePeriodMetric,
  perPersonLimitMetric,
  policyHeadline,
  renderingDivergence,
} from "./policy";
import { PublishButton } from "./publish-button";
import { getPlanningSnapshot } from "./seed";
import { Banner, PlanningFooter, PlanningShell } from "./shell";
import { UNIT, fmtInstant, fmtInt } from "./units";
import "./planning.css";

export function PolicyBuilderPage({ launchId }: { launchId: string }) {
  const snapshot = getPlanningSnapshot(launchId);
  const published = snapshot.policy;
  const spec = published.spec;
  const clauses = deriveClauses(draftFromSpec(spec));
  const divergence = renderingDivergence(spec);

  return (
    <PlanningShell
      launchId={launchId}
      active="policy"
      title={"Policy version " + spec.version}
      lede={
        "One immutable policy version renders three ways: the public rules page a guest reads on their " +
        "phone, the printed signage on the barrier, and the verbatim script the crew says out loud. All " +
        "three come from the same clause list, so they cannot disagree."
      }
    >
      <section className="pl-section">
        <h2>Version</h2>
        <div className="pl-card">
          <dl className="pl-kv">
            <dt>Version</dt>
            <dd>{spec.version}</dd>
            <dt>Supersedes</dt>
            <dd>{spec.supersedes === undefined ? "Nothing — first published version" : "Version " + spec.supersedes}</dd>
            <dt>Effective</dt>
            <dd>{fmtInstant(published.effectiveAt)}</dd>
            <dt>Approved by</dt>
            <dd>
              {published.approver} — {published.approverRole}{" "}
              <span className="pl-tag">{published.authority}</span>
            </dd>
            <dt>Published at seq</dt>
            <dd>{published.publishedAtSeq === null ? "Not yet published" : published.publishedAtSeq}</dd>
            <dt>Public page</dt>
            <dd>
              <Link href={"/rules/" + launchId}>/rules/{launchId}</Link>
            </dd>
          </dl>
          <p className="pl-inline-note">
            A version is never edited. A change is a new version that names what it supersedes, so a guest
            who read version {spec.version} and a guest who read version {spec.version + 1} can both be shown
            exactly what they were told.
          </p>
        </div>
      </section>

      <section className="pl-section">
        <h2>Structured fields</h2>
        <div className="pl-grid">
          <div className="pl-stat">
            <p className="pl-stat__label">Per-person limit</p>
            <div className="pl-stat__body">
              <MetricValue metric={perPersonLimitMetric(spec)} format={fmtInt} unit="per person" />
            </div>
          </div>
          <div className="pl-stat">
            <p className="pl-stat__label">Grace period if a guest steps out</p>
            <div className="pl-stat__body">
              <MetricValue metric={gracePeriodMetric(spec)} format={fmtInt} unit={UNIT.minutes} />
            </div>
          </div>
          <div className="pl-stat">
            <p className="pl-stat__label">ID check</p>
            <div className="pl-stat__body">
              <span className="metric__value">{spec.idCheckRequired ? "Required" : "Not required"}</span>
            </div>
          </div>
          <div className="pl-stat">
            <p className="pl-stat__label">Wristband</p>
            <div className="pl-stat__body">
              <span className="metric__value">{spec.wristbandRequired ? "Required" : "Not required"}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="pl-section">
        <h2>One source, three registers</h2>
        {divergence.length === 0 ? (
          <Banner tone="ok" title="The three renderings agree">
            <p>
              Every stored line matches what the clause list derives. The page, the sign and the script are
              the same rule in three registers.
            </p>
          </Banner>
        ) : (
          <Banner tone="block" title={divergence.length + " line(s) diverge from the clause list"}>
            <p>
              A register was edited in isolation. That is exactly the state where a guest reads one rule on
              the sign and is told another at the door.
            </p>
            <ul>
              {divergence.map((d) => (
                <li key={d.register + d.index}>
                  <strong>{d.register}[{d.index}]</strong> — stored “{d.stored}” vs derived “{d.derived}”
                </li>
              ))}
            </ul>
          </Banner>
        )}

        <div className="pl-tablewrap">
          <table className="pl-table" style={{ minWidth: "980px" }}>
            <caption>
              Clause by clause. Left is the guest-facing sentence, middle is the sign, right is what the crew
              says out loud.
            </caption>
            <thead>
              <tr>
                <th scope="col">Clause</th>
                <th scope="col">Public rules page</th>
                <th scope="col">Printed signage</th>
                <th scope="col">Verbatim staff script</th>
              </tr>
            </thead>
            <tbody>
              {clauses.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.title}</strong>
                    {c.note !== undefined ? <div className="metric__detail">{c.note}</div> : null}
                  </td>
                  <td>{c.publicText}</td>
                  <td style={{ fontFamily: "var(--s-mono)", fontSize: "11px", letterSpacing: "0.04em" }}>
                    {c.signageText}
                  </td>
                  <td style={{ fontStyle: "italic" }}>“{c.scriptText}”</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="pl-section">
        <h2>Signage sheet</h2>
        <p>
          The signage register on its own, in the order it is printed. Short lines, read at distance, in
          daylight, by someone who has been standing for four hours.
        </p>
        <div className="pl-card">
          <ol style={{ margin: 0, paddingLeft: "20px", fontFamily: "var(--s-mono)", lineHeight: 2, fontSize: "13px" }}>
            {spec.signageLines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ol>
          <p className="pl-inline-note">
            Every sign carries “Version {spec.version}” so a guest can tell whether the sign in front of them
            is the rule that is actually in force.
          </p>
        </div>
      </section>

      <section className="pl-section">
        <h2>Publish</h2>
        <PublishButton
          launchId={launchId}
          type="PublishPolicy"
          payload={spec}
          label={"Publish policy version " + spec.version}
          blockedReason={
            divergence.length > 0
              ? "The three renderings do not agree. Publishing a version whose sign and script differ is the " +
                "single most reliable way to start an argument in a queue."
              : undefined
          }
        />
        <p className="pl-inline-note">
          <code>PublishPolicy</code> requires the POLICY_PUBLISHER authority. The command is refused
          server-side if the issuer does not hold it, before any validation runs.
        </p>
      </section>

      <PlanningFooter>
        <p>{policyHeadline(published)}.</p>
        <p>
          Contract note: <code>PolicySpec</code> carries <code>version</code> and <code>supersedes</code> but
          no effective time and no approver. Those live on the emitted <code>PolicyVersionPublished</code>{" "}
          event (<code>recordedAt</code>, <code>approvedBy</code>, <code>authority</code>), so this surface
          keeps them in a wrapper alongside the spec rather than editing the frozen contract.
        </p>
      </PlanningFooter>
    </PlanningShell>
  );
}
