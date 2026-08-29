"use client";

/**
 * The station view. A phone, held by one person, at one position on the line.
 *
 * It shows the zone state, the verbatim script at its current version, the
 * cutoff position, a units-remaining LABEL and the open actions. It shows no
 * commercial figure, no client identity and no operator-only field, and the
 * redaction that guarantees that is server-side: the station audience gets its
 * own materialised projection.
 *
 * This surface additionally refuses to render a payload carrying operator-only
 * keys. That is a tripwire, not a redaction mechanism — if it ever fires, the
 * read endpoint sent the wrong audience's projection and the fix belongs there.
 */
import { useMemo, useState } from "react";
import type { StationProjection } from "../../../contracts/projections";
import { ActorProvider, useActor } from "../components/actor";
import { Panel, Problem } from "../components/chrome";
import { ConnectionStrip, LiveOpsTopBar, PollDiagnostics } from "../components/nav";
import { useCommand } from "../hooks/use-command";
import { useConsolePoll } from "../hooks/use-console-poll";
import { inspectStationPayload } from "../lib/station-redaction";
import { readStationSnapshot } from "../lib/snapshot";
import { ZONE_STATE_MEANING } from "../lib/reference";
import "../live-ops.css";

export function StationPage({ launchId, station }: { launchId: string; station: string }) {
  return (
    <ActorProvider>
      <StationView launchId={launchId} station={station} />
    </ActorProvider>
  );
}

function StationView({ launchId, station }: { launchId: string; station: string }) {
  const { state, refresh, resync } = useConsolePoll<StationProjection>({
    launchId,
    view: "station",
    station,
    readSnapshot: readStationSnapshot,
  });
  const command = useCommand(launchId);
  const { actor } = useActor();
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const snapshot = state.snapshot;
  // The tripwire has to run on whatever the server actually sent, not only on
  // a payload that already parsed as a StationProjection — a wrong-audience
  // payload is exactly the case that fails `readStationSnapshot`'s shape
  // guard, and that must not read as "still waiting".
  const rawCandidate = state.rawSnapshot;
  const leak = useMemo(() => {
    if (snapshot !== null) return inspectStationPayload(snapshot);
    if (rawCandidate !== null && rawCandidate !== undefined) return inspectStationPayload(rawCandidate);
    return null;
  }, [snapshot, rawCandidate]);
  const tripwireFired = snapshot === null && leak !== null && !leak.clean;

  const acknowledge = async (): Promise<void> => {
    setProblem(null);
    setNotice(null);
    if (snapshot === null) return;
    if (actor.name.trim() === "") {
      setProblem("Enter your name before acknowledging the script.");
      return;
    }
    const outcome = await command.send(
      "AcknowledgeStaffScript",
      { scriptVersion: snapshot.scriptVersion, station: snapshot.station },
      snapshot.throughSeq,
    );
    if (outcome.ok) {
      setNotice("Acknowledged script v" + String(snapshot.scriptVersion) + " at seq " + String(outcome.throughSeq) + ".");
    } else {
      setProblem(outcome.code + ": " + outcome.message);
    }
  };

  return (
    <div className="lo">
      <LiveOpsTopBar launchId={launchId} title={"Station " + station} current="station">
        <ConnectionStrip state={state} onRefresh={refresh} onResync={resync} />
      </LiveOpsTopBar>

      <div className="lo-phone-page">
        <div className="lo-phone">
          {snapshot === null && !tripwireFired ? (
            <div className="lo-phone-foot">
              <p className="lo-note is-strong">Waiting for the station projection.</p>
              <p className="lo-note">
                Polling <code>?audience=station&amp;station={station}</code> at since{" "}
                {String(state.since)}. Nothing is rendered from an unrecognised payload.
              </p>
              <p className="lo-note">{state.error ?? "no transport error"}</p>
            </div>
          ) : leak !== null && !leak.clean ? (
            <div className="lo-phone-foot">
              <Problem>
                This payload carries fields a station must never receive, so it has not been
                rendered. The station audience projection is materialised server-side and this is a
                server-side redaction failure, not something to hide in the view.
              </Problem>
              <p className="lo-note">
                Forbidden keys: {leak.forbidden.join(", ") || "none"}.
                <br />
                Unexpected top-level keys: {leak.unexpectedTopLevel.join(", ") || "none"}.
              </p>
            </div>
          ) : snapshot !== null ? (
            <>
              <div className="lo-phone-top">
                <span className="lo-station-name">{snapshot.station}</span>
                <span className="lo-station-sub">
                  script v{String(snapshot.scriptVersion)} · seq {String(snapshot.throughSeq)}
                </span>
              </div>

              <div className={"lo-phone-state z-" + snapshot.zoneState}>
                <span className="lo-station-sub">Zone state</span>
                <span className="lo-big">{snapshot.zoneState}</span>
                <span className="lo-note">{ZONE_STATE_MEANING[snapshot.zoneState]}</span>
              </div>

              <ul className="lo-script">
                {snapshot.script.length === 0 ? (
                  <li className="lo-empty">No script published for this station.</li>
                ) : (
                  snapshot.script.map((line, index) => <li key={String(index) + line}>{line}</li>)
                )}
              </ul>

              <div className="lo-phone-foot">
                <dl className="lo-kv">
                  <dt>cutoff</dt>
                  <dd>{snapshot.cutoffThrough ?? "none approved"}</dd>
                  <dt>units</dt>
                  <dd>{snapshot.unitsRemainingLabel}</dd>
                  <dt>ack</dt>
                  <dd>{snapshot.acknowledged ? "acknowledged" : "NOT acknowledged"}</dd>
                </dl>

                <button
                  type="button"
                  className="lo-btn is-primary"
                  disabled={command.inFlight}
                  onClick={() => void acknowledge()}
                >
                  {snapshot.acknowledged
                    ? "Acknowledge again"
                    : "Acknowledge script v" + String(snapshot.scriptVersion)}
                </button>

                {snapshot.openActions.length > 0 ? (
                  <>
                    <p className="lo-station-sub">Open actions</p>
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {snapshot.openActions.map((action) => (
                        <li
                          key={action.kind + String(action.raisedAtSeq)}
                          style={{ fontSize: 13, lineHeight: 1.5, color: "var(--s-text-dim)" }}
                        >
                          <b>{action.label}</b>
                          {action.detail !== "" ? " — " + action.detail : ""}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="lo-empty">No open actions for this station.</p>
                )}

                <p className="lo-note">
                  Read the script as written. Do not give an exact wait, do not promise a specific
                  colourway or size, and do not quote a number of units. If someone asks for a figure
                  you do not have, say you do not have it.
                </p>

                {problem !== null ? <Problem>{problem}</Problem> : null}
                {notice !== null ? <p className="lo-ok">{notice}</p> : null}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="lo-shell">
        <PollDiagnostics state={state} />
        <Panel title="What this phone is not shown" className="lo-col-12">
          <p className="lo-note is-strong">
            No commercial data, no client or brand identity, no ledger internals, no headcount, no
            incident list, no staffing, and no credential internals. Those live in the operator
            projection and never reach this audience.
          </p>
          <p className="lo-note">
            Units are shown as a label rather than a figure, so a station cannot be pressed into
            disclosing stock levels to somebody standing in front of it.
          </p>
        </Panel>
      </div>
    </div>
  );
}

export function StationPicker({ launchId }: { launchId: string }) {
  const stations = ["ENTRY-1", "ENTRY-2", "BAG-CHECK", "ACCESSIBLE", "SALES-FLOOR", "EXIT"];
  return (
    <div className="lo">
      <div className="lo-shell">
        <h2 className="lo-heading">Choose a station</h2>
        <p className="lo-lede">
          Each station gets its own restricted projection. Pick the one this phone is standing at.
        </p>
        <div className="lo-actions">
          {stations.map((station) => (
            <a
              className="lo-action"
              key={station}
              href={"/demo/" + launchId + "/station?station=" + encodeURIComponent(station)}
              style={{ textDecoration: "none" }}
            >
              <h3>{station}</h3>
              <p>Open the restricted station view for {station}.</p>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
