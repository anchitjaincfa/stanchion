"use client";

/**
 * Call a standby in to cover a failed shift.
 *
 * The validation is the real `applyBackfill` from ./roster, so the same
 * preconditions the server will apply are the ones the operator sees: the failed
 * shift has to be recorded as failed first, the standby has to be a standby, and
 * the roles have to match. The alternative -- letting the form succeed and the
 * command fail -- teaches operators that the screen is decorative.
 *
 * Nothing here commits. It stages the BackfillStandby envelope.
 */
import { useState } from "react";
import type { CrewRoster } from "./model";
import { isCovering } from "./model";
import { applyBackfill } from "./roster";
import { roleRef } from "./reference";
import { buildBackfillStandby, describeEnvelope, stableHash } from "./commands";
import { hourLabel } from "./time";

export function BackfillControl({ roster, launchId }: { roster: CrewRoster; launchId: string }) {
  const failed = roster.shifts.filter((shift) => !shift.standby && !isCovering(shift.status));
  const standbys = roster.shifts.filter(
    (shift) => shift.standby && isCovering(shift.status) && shift.backfilledForShiftId === null,
  );

  const [replacedShiftId, setReplacedShiftId] = useState(failed.length > 0 ? failed[0].id : "");
  const [standbyShiftId, setStandbyShiftId] = useState("");
  const [approvedBy, setApprovedBy] = useState("");
  const [approvedAt, setApprovedAt] = useState("");
  const [reason, setReason] = useState("");
  const [staged, setStaged] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedFailed = roster.shifts.find((shift) => shift.id === replacedShiftId);
  const offsetSuffix =
    selectedFailed !== undefined ? selectedFailed.callTime.slice(16) : "";
  const eligible =
    selectedFailed === undefined
      ? standbys
      : standbys.filter((shift) => shift.role === selectedFailed.role);

  function submit() {
    if (replacedShiftId.length === 0 || standbyShiftId.length === 0) {
      setError("Choose the shift that failed and the standby taking it.");
      setStaged(null);
      setSummary(null);
      return;
    }
    if (approvedBy.trim().length === 0) {
      setError("A replacement needs the name of the person who approved it.");
      setStaged(null);
      setSummary(null);
      return;
    }
    if (approvedAt.length === 0) {
      setError("A replacement needs the instant it was approved.");
      setStaged(null);
      setSummary(null);
      return;
    }
    const outcome = applyBackfill(roster, {
      replacedShiftId,
      standbyShiftId,
      reason: reason.trim().length > 0 ? reason.trim() : "No reason recorded.",
      approvedBy: approvedBy.trim(),
      approvedAt: approvedAt + offsetSuffix,
      recordId: "bf-" + stableHash(replacedShiftId + "|" + standbyShiftId),
    });
    if (!outcome.ok) {
      setError(outcome.reason);
      setStaged(null);
      setSummary(null);
      return;
    }
    setError(null);
    setSummary(
      outcome.record.standbyPerson + " would take " + outcome.record.replacedShiftId + " from " +
        outcome.record.replacedPerson + " (" + roleRef(outcome.record.role).label +
        "), approved by " + outcome.record.approvedBy + " at " + outcome.record.approvedAt + ".",
    );
    setStaged(describeEnvelope(buildBackfillStandby(launchId, replacedShiftId, standbyShiftId)));
  }

  if (failed.length === 0) {
    return (
      <p className="wf-empty">
        No shift is currently recorded as a no-show or cancellation. Record the failure first: the
        gap in cover has to exist on the record before the cover for it does.
      </p>
    );
  }

  return (
    <div className="wf-form">
      <div className="wf-row-2">
        <div className="wf-field">
          <label htmlFor="wf-replaced">Shift that failed</label>
          <select
            id="wf-replaced"
            value={replacedShiftId}
            onChange={(event) => {
              setReplacedShiftId(event.target.value);
              setStandbyShiftId("");
            }}
          >
            {failed.map((shift) => (
              <option key={shift.id} value={shift.id}>
                {shift.id} &middot; {roleRef(shift.role).label} &middot; {shift.person} &middot;{" "}
                {shift.status}
              </option>
            ))}
          </select>
        </div>
        <div className="wf-field">
          <label htmlFor="wf-standby">Standby to call in</label>
          <select
            id="wf-standby"
            value={standbyShiftId}
            onChange={(event) => setStandbyShiftId(event.target.value)}
          >
            <option value="">Select a standby</option>
            {eligible.map((shift) => (
              <option key={shift.id} value={shift.id}>
                {shift.id} &middot; {shift.person} &middot; {hourLabel(shift.callTime)}-
                {hourLabel(shift.endTime)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="wf-row-2">
        <div className="wf-field">
          <label htmlFor="wf-approver">Approved by</label>
          <input
            id="wf-approver"
            type="text"
            value={approvedBy}
            placeholder="Full name"
            onChange={(event) => setApprovedBy(event.target.value)}
          />
        </div>
        <div className="wf-field">
          <label htmlFor="wf-approved-at">Approved at ({offsetSuffix})</label>
          <input
            id="wf-approved-at"
            type="datetime-local"
            value={approvedAt}
            onChange={(event) => setApprovedAt(event.target.value)}
          />
        </div>
      </div>

      <div className="wf-field">
        <label htmlFor="wf-backfill-reason">Reason</label>
        <input
          id="wf-backfill-reason"
          type="text"
          value={reason}
          placeholder="Unreachable at call time"
          onChange={(event) => setReason(event.target.value)}
        />
      </div>

      <button type="button" className="wf-button" onClick={submit} disabled={eligible.length === 0}>
        Stage backfill
      </button>

      {eligible.length === 0 ? (
        <p className="wf-error">
          No standby of that role is available. The role stays short until someone is found; the grid
          will keep saying so.
        </p>
      ) : null}

      {error !== null ? <p className="wf-error">{error}</p> : null}

      {staged !== null ? (
        <div className="wf-staged">
          <h4>Staged, not committed</h4>
          <p>{summary}</p>
          <p>
            The frozen BackfillStandby payload carries only the two shift ids. The approver, the
            instant and the reason travel on the command envelope and the resulting StandbyBackfilled
            event, which is where the authority is recorded.
          </p>
          <pre>{staged}</pre>
        </div>
      ) : null}
    </div>
  );
}
