"use client";

/**
 * Zone state strip and the state-change control.
 *
 * A zone state is an operator judgement recorded with actor, authority and
 * reason. The density bands sit beside the choice as education. Stanchion does
 * not measure density and does not ask staff to eyeball persons per square
 * metre as if it were instrumentation, so the bands never appear as a live
 * reading.
 */
import { useState } from "react";
import type { ZoneState } from "../../../contracts/events";
import type { ZoneProjection } from "../../../contracts/projections";
import { isMeasured } from "../../../kernel/ports/provenance";
import { useActor } from "../components/actor";
import { Dialog, Field, Panel, Problem, ProvenanceChip } from "../components/chrome";
import type { CommandHandle } from "../hooks/use-command";
import { DENSITY_METHODS, ZONE_STATE_MEANING, ZONE_STATE_NOTE } from "../lib/reference";

const STATES: readonly ZoneState[] = ["open", "constrained", "hold", "evacuate"];

export function ZoneStrip({
  zones,
  command,
  basisSeq,
  frozen,
}: {
  zones: readonly ZoneProjection[];
  command: CommandHandle;
  basisSeq: number;
  frozen: boolean;
}) {
  const [selected, setSelected] = useState<ZoneProjection | null>(null);

  return (
    <Panel
      title="Zones"
      sub={String(zones.length) + " zones"}
      className="lo-col-8"
    >
      {zones.length === 0 ? (
        <p className="lo-empty">No zone graph published for this launch yet.</p>
      ) : (
        <div className="lo-zones">
          {zones.map((zone) => (
            <button
              type="button"
              key={zone.id}
              className={"lo-zone z-" + zone.state}
              onClick={() => setSelected(zone)}
            >
              <span className="lo-zone-head">
                <span className="lo-zone-label">{zone.label}</span>
                <span className={"lo-state z-" + zone.state}>{zone.state}</span>
              </span>
              <span className="lo-zone-meta">
                {zone.type} · {String(zone.areaSqFt)} ft²
                {zone.requiresAttendant ? " · attendant required" : ""}
                <br />
                capacity{" "}
                {isMeasured(zone.capacity)
                  ? String(zone.capacity.value) + " (" + zone.capacity.provenance + ")"
                  : "unavailable"}
              </span>
              <span className="lo-zone-why">
                {zone.stateReason !== undefined && zone.stateReason !== ""
                  ? '"' + zone.stateReason + '"'
                  : "No reason recorded for the current state."}
                <br />
                {zone.stateChangedBy !== undefined && zone.stateChangedBy !== ""
                  ? "set by " + zone.stateChangedBy
                  : "actor not recorded"}
              </span>
            </button>
          ))}
        </div>
      )}
      <p className="lo-note">{ZONE_STATE_NOTE}</p>

      <ZoneStateDialog
        zone={selected}
        onClose={() => setSelected(null)}
        command={command}
        basisSeq={basisSeq}
        frozen={frozen}
      />
    </Panel>
  );
}

export function ZoneStateDialog({
  zone,
  onClose,
  command,
  basisSeq,
  frozen,
  initialState,
}: {
  zone: ZoneProjection | null;
  onClose: () => void;
  command: CommandHandle;
  basisSeq: number;
  frozen: boolean;
  initialState?: ZoneState;
}) {
  const { actor, holds } = useActor();
  const [to, setTo] = useState<ZoneState>(initialState ?? "constrained");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);

  if (zone === null) return null;

  const submit = async (): Promise<void> => {
    setProblem(null);
    setAccepted(null);
    if (actor.name.trim() === "") {
      setProblem("Enter the operator at this terminal before changing a zone state.");
      return;
    }
    if (!holds("SAFETY_OFFICER")) {
      setProblem(
        "ChangeZoneState requires the SAFETY_OFFICER authority. Confirm it on this terminal, or hand the decision to whoever holds it.",
      );
      return;
    }
    if (reason.trim() === "") {
      setProblem("A zone state change requires a reason. The reason is what the report explains.");
      return;
    }
    if (to === zone.state) {
      setProblem("The zone is already " + zone.state + ".");
      return;
    }
    const outcome = await command.send("ChangeZoneState", { zoneId: zone.id, to, reason: reason.trim() }, basisSeq);
    if (outcome.ok) {
      setAccepted(
        "Recorded at seq " +
          String(outcome.throughSeq) +
          (outcome.replayed ? " (replay of an identical command)." : "."),
      );
      setReason("");
    } else {
      setProblem(outcome.code + ": " + outcome.message);
    }
  };

  return (
    <Dialog
      title={"Zone state — " + zone.label}
      open={true}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="lo-btn is-ghost" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="lo-btn is-primary"
            disabled={command.inFlight}
            onClick={() => void submit()}
          >
            {command.inFlight ? "Recording…" : "Record state change"}
          </button>
        </>
      }
    >
      <p className="lo-note is-strong">
        Current state <span className={"lo-state z-" + zone.state}>{zone.state}</span> —{" "}
        {ZONE_STATE_MEANING[zone.state]}
      </p>

      {frozen ? (
        <p className="lo-note">
          The ledger is frozen for new promises. A zone state change is still permitted: safety
          decisions are never gated on commercial certainty.
        </p>
      ) : null}

      <Field label="New state" htmlFor="lo-zone-to">
        <select
          id="lo-zone-to"
          value={to}
          onChange={(event) => setTo(event.target.value as ZoneState)}
        >
          {STATES.map((state) => (
            <option key={state} value={state}>
              {state} — {ZONE_STATE_MEANING[state]}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Reason"
        htmlFor="lo-zone-reason"
        hint="Recorded verbatim with your actor and authority. It appears in the launch report."
      >
        <textarea
          id="lo-zone-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Switchback flow degraded at the third turn; metering entry."
        />
      </Field>

      <details>
        <summary className="lo-note is-strong">Density bands — education, not a reading</summary>
        <div className="lo-scroll">
          {DENSITY_METHODS.map((method) => (
            <div key={method.id} style={{ marginTop: 10 }}>
              <p className="lo-note is-strong">
                {method.label} <ProvenanceChip tag={method.provenance} /> {method.source}
              </p>
              <table className="lo-table">
                <thead>
                  <tr>
                    <th className="lo-mono">{method.unit}</th>
                    <th>Condition</th>
                    <th>Suggests</th>
                  </tr>
                </thead>
                <tbody>
                  {method.bands.map((band) => (
                    <tr key={String(band.value) + band.label}>
                      <td className="lo-mono">{String(band.value)}</td>
                      <td>
                        {band.label}
                        {band.note !== undefined ? <div className="lo-note">{band.note}</div> : null}
                      </td>
                      <td>
                        <span className={"lo-state z-" + band.state}>{band.state}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {method.caveat !== undefined ? <p className="lo-note">{method.caveat}</p> : null}
            </div>
          ))}
        </div>
        <p className="lo-note">{ZONE_STATE_NOTE}</p>
      </details>

      {problem !== null ? <Problem>{problem}</Problem> : null}
      {accepted !== null ? <p className="lo-ok">{accepted}</p> : null}
    </Dialog>
  );
}
