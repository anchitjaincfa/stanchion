"use client";

/**
 * Open incidents by severity.
 *
 * The S1–S4 ladder is adapted from the IT SEV model and is labelled as such.
 * No event-industry severity standard exists, and inventing the appearance of
 * one would be worse than admitting the borrowing.
 */
import Link from "next/link";
import type { IncidentSeverity } from "../../../contracts/events";
import type { IncidentProjection } from "../../../contracts/projections";
import { Panel, ProvenanceChip } from "../components/chrome";
import { SEVERITY_CAVEAT, SEVERITY_LEVELS, SEVERITY_PROVENANCE } from "../lib/reference";

export function IncidentStrip({
  incidents,
  launchId,
}: {
  incidents: readonly IncidentProjection[];
  launchId: string;
}) {
  const open = incidents.filter((incident) => incident.open);
  const counts: Record<IncidentSeverity, number> = { S1: 0, S2: 0, S3: 0, S4: 0 };
  for (const incident of open) counts[incident.severity] += 1;

  const ordered = [...open].sort((a, b) => {
    if (a.severity !== b.severity) return a.severity < b.severity ? -1 : 1;
    return a.openedAtSeq - b.openedAtSeq;
  });

  return (
    <Panel title="Incidents" sub={String(open.length) + " open"} className="lo-col-4">
      <div className="lo-legend">
        {SEVERITY_LEVELS.map((level) => (
          <div key={level.id} title={level.meaning + " " + level.response}>
            <span className={"lo-sev s-" + level.id}>{level.id}</span>
            <span className="lo-legend-label">{level.label}</span>
            <span className="lo-legend-value">{String(counts[level.id])}</span>
          </div>
        ))}
      </div>

      {ordered.length === 0 ? (
        <p className="lo-empty">No open incidents recorded.</p>
      ) : (
        ordered.slice(0, 5).map((incident) => (
          <article className={"lo-incident s-" + incident.severity} key={incident.id}>
            <h3>
              <span className={"lo-sev s-" + incident.severity}>{incident.severity}</span>
              {incident.kind}
            </h3>
            <p className="lo-note is-strong">
              Zone {incident.zoneId} · opened at seq {incident.openedAtSeq} ·{" "}
              {String(incident.activities.length)} log entries
            </p>
            {incident.activities.length > 0 ? (
              <p className="lo-note">
                Latest: {incident.activities[incident.activities.length - 1].narrative}
              </p>
            ) : null}
          </article>
        ))
      )}

      <p className="lo-note">
        <ProvenanceChip tag={SEVERITY_PROVENANCE} /> {SEVERITY_CAVEAT}
      </p>
      <Link className="lo-btn is-ghost" href={"/demo/" + launchId + "/incidents"}>
        Open the ICS-214 log
      </Link>
    </Panel>
  );
}
