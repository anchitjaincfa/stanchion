"use client";

/**
 * Zone counters and their corrections.
 *
 * A correction never overwrites a count. The original row stays on screen with
 * the actor who recorded it, and the correction is drawn beneath it as a
 * compensating entry carrying the prior value, the corrected value, the reason
 * and who corrected it. A headcount that can be silently rewritten is not
 * evidence of anything.
 *
 * ConsoleProjection publishes no counter history, so this panel keeps a
 * session-local log of what this terminal recorded, keyed on the sequence the
 * command bus returned. It is deliberately labelled as session-local rather
 * than presented as the launch's counter record.
 */
import { Fragment, useRef, useState } from "react";
import type { ZoneProjection } from "../../../contracts/projections";
import { useActor } from "../components/actor";
import { Field, Panel, Problem } from "../components/chrome";
import type { CommandHandle } from "../hooks/use-command";
import {
  buildCounterCorrection,
  netCounts,
  type CounterCorrection,
  type CounterDirection,
  type CounterEntry,
} from "../lib/counters";

export function CounterPanel({
  zones,
  command,
  basisSeq,
}: {
  zones: readonly ZoneProjection[];
  command: CommandHandle;
  basisSeq: number;
}) {
  const { actor } = useActor();
  const localIdRef = useRef(0);
  const [entries, setEntries] = useState<readonly CounterEntry[]>([]);
  const [corrections, setCorrections] = useState<readonly CounterCorrection[]>([]);

  const [zoneId, setZoneId] = useState(zones.length > 0 ? zones[0].id : "");
  const [direction, setDirection] = useState<CounterDirection>("in");
  const [count, setCount] = useState("1");
  const [problem, setProblem] = useState<string | null>(null);

  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [correctedCount, setCorrectedCount] = useState("");
  const [reason, setReason] = useState("");

  const nextLocalId = (): string => {
    localIdRef.current += 1;
    return "local-" + String(localIdRef.current);
  };

  const record = async (): Promise<void> => {
    setProblem(null);
    if (actor.name.trim() === "") {
      setProblem("Enter the operator at this terminal before recording a count.");
      return;
    }
    const parsed = Number(count);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setProblem("A count must be a positive whole number of people.");
      return;
    }
    if (zoneId === "") {
      setProblem("Select a zone.");
      return;
    }
    const outcome = await command.send("RecordCounter", { zoneId, direction, count: parsed }, basisSeq);
    if (!outcome.ok) {
      setProblem(outcome.code + ": " + outcome.message);
      return;
    }
    setEntries((previous) => [
      {
        localId: nextLocalId(),
        // A single-event command lands at the sequence the bus reports back.
        recordedSeq: outcome.throughSeq,
        zoneId,
        direction,
        count: parsed,
        actorId: actor.name,
      },
      ...previous,
    ]);
  };

  const correct = async (): Promise<void> => {
    setProblem(null);
    const entry = entries.find((candidate) => candidate.localId === correctingId) ?? null;
    const built = buildCounterCorrection({
      entry,
      correctedCount: Number(correctedCount),
      reason,
      correctedByActorId: actor.name,
      localId: nextLocalId(),
    });
    if (!built.ok) {
      setProblem(built.message);
      return;
    }
    if (actor.name.trim() === "") {
      setProblem("Enter the operator at this terminal before correcting a count.");
      return;
    }
    const outcome = await command.send(
      "CorrectCounter",
      {
        counterEventSeq: built.correction.counterEventSeq,
        correctedCount: built.correction.correctedCount,
        reason: built.correction.reason,
      },
      basisSeq,
    );
    if (!outcome.ok) {
      setProblem(outcome.code + ": " + outcome.message);
      return;
    }
    setCorrections((previous) => [built.correction, ...previous]);
    setCorrectingId(null);
    setCorrectedCount("");
    setReason("");
  };

  const totals = netCounts(entries, corrections);

  return (
    <Panel
      title="Counters"
      sub={"session net " + String(totals.occupancy)}
      className="lo-col-6"
    >
      <div className="lo-row">
        <Field label="Zone" htmlFor="lo-counter-zone">
          <select id="lo-counter-zone" value={zoneId} onChange={(event) => setZoneId(event.target.value)}>
            {zones.map((zone) => (
              <option key={zone.id} value={zone.id}>
                {zone.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Direction" htmlFor="lo-counter-dir">
          <select
            id="lo-counter-dir"
            value={direction}
            onChange={(event) => setDirection(event.target.value as CounterDirection)}
          >
            <option value="in">in</option>
            <option value="out">out</option>
          </select>
        </Field>
        <Field label="People" htmlFor="lo-counter-count">
          <input
            id="lo-counter-count"
            inputMode="numeric"
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
        </Field>
      </div>
      <button
        type="button"
        className="lo-btn is-primary"
        disabled={command.inFlight}
        onClick={() => void record()}
      >
        Record count
      </button>

      {problem !== null ? <Problem>{problem}</Problem> : null}

      {entries.length === 0 ? (
        <p className="lo-empty">
          Nothing recorded from this terminal yet. This log is session-local; the launch record is
          the event stream.
        </p>
      ) : (
        <div className="lo-scroll">
          <table className="lo-table">
            <thead>
              <tr>
                <th className="lo-mono">seq</th>
                <th>Zone</th>
                <th className="lo-mono">Dir</th>
                <th className="lo-mono">Count</th>
                <th>Actor</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const applied = corrections.filter(
                  (correction) => correction.counterEventSeq === entry.recordedSeq,
                );
                return (
                  <Fragment key={entry.localId}>
                    <tr className={applied.length > 0 ? "is-superseded" : undefined}>
                      <td className="lo-mono">{entry.recordedSeq ?? "—"}</td>
                      <td>{entry.zoneId}</td>
                      <td className="lo-mono">{entry.direction}</td>
                      <td className="lo-mono">{String(entry.count)}</td>
                      <td>{entry.actorId}</td>
                      <td>
                        <button
                          type="button"
                          className="lo-btn is-ghost"
                          onClick={() => {
                            setCorrectingId(entry.localId);
                            setCorrectedCount(String(entry.count));
                          }}
                        >
                          Correct
                        </button>
                      </td>
                    </tr>
                    {applied.map((correction) => (
                      <tr key={correction.localId} className="is-correction">
                        <td className="lo-mono">↳ {String(correction.counterEventSeq)}</td>
                        <td colSpan={5}>
                          Compensating entry: prior <b>{String(correction.priorCount)}</b> by{" "}
                          {correction.priorActorId} → corrected{" "}
                          <b>{String(correction.correctedCount)}</b> (delta{" "}
                          {correction.delta > 0 ? "+" : ""}
                          {String(correction.delta)}) by {correction.correctedByActorId}.
                          <div className="lo-note">Reason: {correction.reason}</div>
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {correctingId !== null ? (
        <div className="lo-form" style={{ borderTop: "1px dashed var(--s-border)", paddingTop: 12 }}>
          <Field
            label="Corrected count"
            htmlFor="lo-correct-count"
            hint="The prior value, the actor who recorded it and this reason are all retained."
          >
            <input
              id="lo-correct-count"
              inputMode="numeric"
              value={correctedCount}
              onChange={(event) => setCorrectedCount(event.target.value)}
            />
          </Field>
          <Field label="Reason" htmlFor="lo-correct-reason">
            <textarea
              id="lo-correct-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Clicker double-counted a group re-entering through the accessible lane."
            />
          </Field>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="lo-btn is-primary"
              disabled={command.inFlight}
              onClick={() => void correct()}
            >
              Record correction
            </button>
            <button type="button" className="lo-btn is-ghost" onClick={() => setCorrectingId(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <p className="lo-note">{totals.formula}</p>
    </Panel>
  );
}
