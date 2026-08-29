"use client";

/**
 * The ICS-214 activity log.
 *
 * Modelled on the FEMA/NIMS ICS-214 form so the log is usable as evidence
 * afterwards. Two rules are absolute:
 *
 *  - entries are ordered by RECORDED SEQUENCE, never by device clock. An
 *    offline device submits entries whose wall-clock time precedes entries
 *    already recorded, and sorting on device clocks makes the report explain
 *    decisions in an order that never happened.
 *  - the log is append-only. A correction is a new entry that says what was
 *    wrong. Nothing is edited and nothing is deleted.
 *
 * The severity ladder is adapted from the IT SEV model. There is no
 * event-industry severity standard, and the surface says so rather than
 * implying one exists.
 */
import { useState } from "react";
import type { IncidentSeverity } from "../../../contracts/events";
import type { ConsoleProjection } from "../../../contracts/projections";
import { ActorProvider, useActor } from "../components/actor";
import { Field, Panel, Problem, ProvenanceChip } from "../components/chrome";
import { ConnectionStrip, LiveOpsTopBar, PollDiagnostics } from "../components/nav";
import { useCommand } from "../hooks/use-command";
import { useConsolePoll } from "../hooks/use-console-poll";
import { readConsoleSnapshot } from "../lib/snapshot";
import {
  ESCALATION_CHAIN,
  ICS_214_BASIS,
  SEVERITY_CAVEAT,
  SEVERITY_LEVELS,
  SEVERITY_PROVENANCE,
} from "../lib/reference";
import "../live-ops.css";

export function IncidentLogPage({ launchId }: { launchId: string }) {
  return (
    <ActorProvider>
      <IncidentLog launchId={launchId} />
    </ActorProvider>
  );
}

function IncidentLog({ launchId }: { launchId: string }) {
  const { state, refresh, resync } = useConsolePoll<ConsoleProjection>({
    launchId,
    view: "console",
    readSnapshot: readConsoleSnapshot,
  });
  const command = useCommand(launchId);
  const { actor } = useActor();
  const snapshot = state.snapshot;

  // ICS-214 header fields. The command catalogue carries no header payload, so
  // these are attributes of the printed sheet, labelled as such rather than
  // presented as part of the recorded event stream.
  const [incidentName, setIncidentName] = useState("");
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [agency, setAgency] = useState("");

  const [severity, setSeverity] = useState<IncidentSeverity>("S3");
  const [zoneId, setZoneId] = useState("");
  const [kind, setKind] = useState("");
  const [narrative, setNarrative] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activityIncidentId, setActivityIncidentId] = useState("");
  const [activityNarrative, setActivityNarrative] = useState("");
  const [resolution, setResolution] = useState("");

  const incidents = snapshot !== null ? snapshot.incidents : [];
  const zones = snapshot !== null ? snapshot.zones : [];
  const basisSeq = snapshot !== null ? snapshot.throughSeq : state.throughSeq;

  const openIncident = async (): Promise<void> => {
    setProblem(null);
    setNotice(null);
    if (actor.name.trim() === "") {
      setProblem("Name the reporter before opening an incident. An unattributed log entry is not evidence.");
      return;
    }
    if (kind.trim() === "" || narrative.trim() === "") {
      setProblem("An incident needs a kind and a narrative.");
      return;
    }
    if (zoneId === "") {
      setProblem("Select the zone.");
      return;
    }
    const outcome = await command.send(
      "OpenIncident",
      { severity, zoneId, kind: kind.trim(), narrative: narrative.trim() },
      basisSeq,
    );
    if (outcome.ok) {
      setNotice("Incident opened at seq " + String(outcome.throughSeq) + ".");
      setKind("");
      setNarrative("");
    } else {
      setProblem(outcome.code + ": " + outcome.message);
    }
  };

  const addActivity = async (): Promise<void> => {
    setProblem(null);
    setNotice(null);
    if (activityIncidentId === "" || activityNarrative.trim() === "") {
      setProblem("Select an incident and write the entry.");
      return;
    }
    if (actor.name.trim() === "") {
      setProblem("Name the person making the entry.");
      return;
    }
    const outcome = await command.send(
      "AddIncidentActivity",
      { incidentId: activityIncidentId, narrative: activityNarrative.trim() },
      basisSeq,
    );
    if (outcome.ok) {
      setNotice("Entry appended at seq " + String(outcome.throughSeq) + ".");
      setActivityNarrative("");
    } else {
      setProblem(outcome.code + ": " + outcome.message);
    }
  };

  const closeIncident = async (): Promise<void> => {
    setProblem(null);
    setNotice(null);
    if (activityIncidentId === "" || resolution.trim() === "") {
      setProblem("Select an incident and record how it was resolved.");
      return;
    }
    const outcome = await command.send(
      "CloseIncident",
      { incidentId: activityIncidentId, resolution: resolution.trim() },
      basisSeq,
    );
    if (outcome.ok) {
      setNotice("Incident closed at seq " + String(outcome.throughSeq) + ". The log entries remain.");
      setResolution("");
    } else {
      setProblem(outcome.code + ": " + outcome.message);
    }
  };

  return (
    <div className="lo">
      <LiveOpsTopBar launchId={launchId} title="Incidents" current="incidents">
        <ConnectionStrip state={state} onRefresh={refresh} onResync={resync} />
      </LiveOpsTopBar>

      <div className="lo-shell">
        <PollDiagnostics state={state} />

        <h2 className="lo-heading">ICS-214 activity log</h2>
        <p className="lo-lede">{ICS_214_BASIS}</p>

        <div className="lo-grid">
          <Panel title="Header" sub="printed sheet" className="lo-col-6">
            <div className="lo-row">
              <Field label="Incident name" htmlFor="lo-inc-name">
                <input
                  id="lo-inc-name"
                  value={incidentName}
                  onChange={(event) => setIncidentName(event.target.value)}
                  placeholder="Cinder x Rook — LA flagship drop"
                />
              </Field>
              <Field label="Home agency / unit" htmlFor="lo-inc-agency">
                <input
                  id="lo-inc-agency"
                  value={agency}
                  onChange={(event) => setAgency(event.target.value)}
                  placeholder="City crew — line operations"
                />
              </Field>
            </div>
            <div className="lo-row">
              <Field label="Operational period from" htmlFor="lo-inc-from">
                <input
                  id="lo-inc-from"
                  value={periodFrom}
                  onChange={(event) => setPeriodFrom(event.target.value)}
                  placeholder="05:00"
                />
              </Field>
              <Field label="to" htmlFor="lo-inc-to">
                <input
                  id="lo-inc-to"
                  value={periodTo}
                  onChange={(event) => setPeriodTo(event.target.value)}
                  placeholder="14:00"
                />
              </Field>
            </div>
            <dl className="lo-kv">
              <dt>reporter</dt>
              <dd>{actor.name === "" ? "— name the operator —" : actor.name}</dd>
              <dt>ICS position</dt>
              <dd>{actor.icsPosition === "" ? "—" : actor.icsPosition}</dd>
              <dt>launch</dt>
              <dd>{launchId}</dd>
              <dt>through seq</dt>
              <dd>{String(basisSeq)}</dd>
            </dl>
            <p className="lo-note">
              The command catalogue carries no ICS-214 header payload, so these four fields belong to
              this printed sheet rather than to the recorded event stream. Reporter and position come
              from the operator at this terminal; the recorded actor on every entry comes from the
              signed session on the server.
            </p>
            <button type="button" className="lo-btn is-ghost lo-noprint" onClick={() => window.print()}>
              Print the log
            </button>
          </Panel>

          <Panel title="Severity ladder" sub="adapted, not standard" className="lo-col-6">
            <table className="lo-table">
              <thead>
                <tr>
                  <th className="lo-mono">Level</th>
                  <th>Meaning</th>
                  <th>Response</th>
                </tr>
              </thead>
              <tbody>
                {SEVERITY_LEVELS.map((level) => (
                  <tr key={level.id}>
                    <td className="lo-mono">
                      <span className={"lo-sev s-" + level.id}>{level.id}</span> {level.label}
                    </td>
                    <td>{level.meaning}</td>
                    <td>{level.response}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="lo-note">
              <ProvenanceChip tag={SEVERITY_PROVENANCE} /> {SEVERITY_CAVEAT}
            </p>

            <h3 className="lo-note is-strong" style={{ marginBottom: 0 }}>
              Escalation chain
            </h3>
            <ol style={{ margin: 0, paddingLeft: 18 }}>
              {ESCALATION_CHAIN.map((step) => (
                <li key={step.id} style={{ fontSize: 12.5, lineHeight: 1.5, color: "var(--s-text-dim)" }}>
                  <b>{step.label}</b> — {step.detail}
                </li>
              ))}
            </ol>
          </Panel>

          <Panel title="Open an incident" className="lo-col-6">
            <div className="lo-row">
              <Field label="Severity" htmlFor="lo-inc-sev">
                <select
                  id="lo-inc-sev"
                  value={severity}
                  onChange={(event) => setSeverity(event.target.value as IncidentSeverity)}
                >
                  {SEVERITY_LEVELS.map((level) => (
                    <option key={level.id} value={level.id}>
                      {level.id} — {level.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Zone" htmlFor="lo-inc-zone">
                <select id="lo-inc-zone" value={zoneId} onChange={(event) => setZoneId(event.target.value)}>
                  <option value="">— select —</option>
                  {zones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Kind" htmlFor="lo-inc-kind">
                <input
                  id="lo-inc-kind"
                  value={kind}
                  onChange={(event) => setKind(event.target.value)}
                  placeholder="Barrier breach"
                />
              </Field>
            </div>
            <Field label="Narrative" htmlFor="lo-inc-narrative">
              <textarea
                id="lo-inc-narrative"
                value={narrative}
                onChange={(event) => setNarrative(event.target.value)}
                placeholder="What was observed, by whom, and what was done. Facts, not conclusions."
              />
            </Field>
            <button
              type="button"
              className="lo-btn is-primary"
              disabled={command.inFlight}
              onClick={() => void openIncident()}
            >
              Open incident
            </button>
            {problem !== null ? <Problem>{problem}</Problem> : null}
            {notice !== null ? <p className="lo-ok">{notice}</p> : null}
          </Panel>

          <Panel title="Append to the log" className="lo-col-6">
            <Field label="Incident" htmlFor="lo-inc-target">
              <select
                id="lo-inc-target"
                value={activityIncidentId}
                onChange={(event) => setActivityIncidentId(event.target.value)}
              >
                <option value="">— select —</option>
                {incidents.map((incident) => (
                  <option key={incident.id} value={incident.id}>
                    {incident.severity} · {incident.kind} · {incident.open ? "open" : "closed"}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Entry"
              htmlFor="lo-inc-activity"
              hint="Append-only. To correct an earlier entry, write a new one that says what was wrong. Nothing is edited."
            >
              <textarea
                id="lo-inc-activity"
                value={activityNarrative}
                onChange={(event) => setActivityNarrative(event.target.value)}
              />
            </Field>
            <button
              type="button"
              className="lo-btn is-primary"
              disabled={command.inFlight}
              onClick={() => void addActivity()}
            >
              Append entry
            </button>

            <Field label="Resolution (to close)" htmlFor="lo-inc-res">
              <input
                id="lo-inc-res"
                value={resolution}
                onChange={(event) => setResolution(event.target.value)}
              />
            </Field>
            <button
              type="button"
              className="lo-btn"
              disabled={command.inFlight}
              onClick={() => void closeIncident()}
            >
              Close incident
            </button>
            <p className="lo-note">
              Closing an incident does not remove its entries and does not conclude that it was
              handled correctly. It records that somebody decided it was over.
            </p>
          </Panel>

          <Panel title="Chronology" sub={String(incidents.length) + " incidents"} className="lo-col-12">
            {incidents.length === 0 ? (
              <p className="lo-empty">No incidents recorded.</p>
            ) : (
              incidents.map((incident) => (
                <article className={"lo-incident s-" + incident.severity} key={incident.id}>
                  <h3>
                    <span className={"lo-sev s-" + incident.severity}>{incident.severity}</span>
                    {incident.kind}
                    <span className="lo-note">
                      · zone {incident.zoneId} · {incident.open ? "OPEN" : "closed"}
                    </span>
                  </h3>
                  <p className="lo-note">
                    Opened at seq {incident.openedAtSeq}
                    {incident.closedAtSeq !== null ? " · closed at seq " + String(incident.closedAtSeq) : ""}
                  </p>
                  <div className="lo-scroll">
                    <table className="lo-table">
                      <thead>
                        <tr>
                          <th className="lo-mono">Recorded seq</th>
                          <th className="lo-mono">Device time</th>
                          <th>Actor</th>
                          <th>Role</th>
                          <th>Notable activity</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...incident.activities]
                          .sort((a, b) => a.seq - b.seq)
                          .map((entry) => (
                            <tr key={String(entry.seq)}>
                              <td className="lo-mono">{String(entry.seq)}</td>
                              <td className="lo-mono">{entry.occurredAt}</td>
                              <td>{entry.actor}</td>
                              <td>{entry.role}</td>
                              <td>{entry.narrative}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="lo-note">
                    Ordered by recorded sequence. The device time column is evidence, never an
                    ordering key.
                  </p>
                </article>
              ))
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
