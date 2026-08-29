"use client";

/**
 * Open required actions.
 *
 * These are the things the system believes a human must decide. They are drawn
 * as prominent cards with the control attached, because an action list that
 * needs to be hunted for is a list that gets missed at 6am in the rain.
 *
 * Resolution is not a UI concern: an action closes when the command that
 * satisfies it is committed and the next poll brings back the resolved
 * projection. Nothing here marks anything done optimistically.
 */
import Link from "next/link";
import type { RequiredActionKind } from "../../../contracts/events";
import type { RequiredActionProjection } from "../../../contracts/projections";
import { Panel } from "../components/chrome";

const KIND_LABEL: Readonly<Record<RequiredActionKind, string>> = {
  HOLD_ENTRY: "Hold entry",
  APPROVE_CUTOFF: "Approve a cutoff",
  PUBLISH_UPDATE: "Publish an update",
  MANUAL_ANNOUNCEMENT: "Announce manually",
  RECONCILE_OFFLINE: "Reconcile offline issuance",
};

const KIND_WHY: Readonly<Record<RequiredActionKind, string>> = {
  HOLD_ENTRY:
    "Stop admitting into the affected zone until density falls. A hold is a safety decision and is never gated on commercial certainty.",
  APPROVE_CUTOFF:
    "Record the last position that can be served. The cutoff records a decision; it never rewrites a promise already issued.",
  PUBLISH_UPDATE:
    "The line has been told something that is no longer true. Publish the correction rather than letting the old message stand.",
  MANUAL_ANNOUNCEMENT:
    "A dispatch failed or was never verified. Somebody has to say it out loud, and that has to be logged as an observation.",
  RECONCILE_OFFLINE:
    "Offline-issued credentials have not reconciled. Until they do, positions stay provisional and no position-based firm promise may be issued.",
};

export function RequiredActions({
  actions,
  launchId,
  onHoldEntry,
  onApproveCutoff,
}: {
  actions: readonly RequiredActionProjection[];
  launchId: string;
  onHoldEntry: () => void;
  onApproveCutoff: () => void;
}) {
  const open = actions.filter((action) => action.resolvedAtSeq === null);
  const resolved = actions.filter((action) => action.resolvedAtSeq !== null);

  return (
    <Panel
      title="Required actions"
      sub={String(open.length) + " open"}
      className="lo-col-12"
      id="required-actions"
    >
      {open.length === 0 ? (
        <p className="lo-empty">
          Nothing is waiting on a human decision. That is a claim about the projection, not a
          statement that the launch is safe.
        </p>
      ) : (
        <div className="lo-actions">
          {open.map((action) => (
            <article className="lo-action" key={action.kind + String(action.raisedAtSeq)}>
              <h3>{KIND_LABEL[action.kind] ?? action.kind}</h3>
              <p>{action.label}</p>
              {action.detail !== "" ? <p className="lo-note">{action.detail}</p> : null}
              <p className="lo-note">{KIND_WHY[action.kind]}</p>
              <div className="lo-action-foot">
                <span className="lo-seq">raised at seq {action.raisedAtSeq}</span>
                {action.kind === "HOLD_ENTRY" ? (
                  <button type="button" className="lo-btn is-primary" onClick={onHoldEntry}>
                    Set a zone to hold
                  </button>
                ) : null}
                {action.kind === "APPROVE_CUTOFF" ? (
                  <button type="button" className="lo-btn is-primary" onClick={onApproveCutoff}>
                    Open the line-cut calculator
                  </button>
                ) : null}
                {action.kind === "PUBLISH_UPDATE" || action.kind === "MANUAL_ANNOUNCEMENT" ? (
                  <Link className="lo-btn" href={"/demo/" + launchId + "/comms"}>
                    Open comms
                  </Link>
                ) : null}
                {action.kind === "RECONCILE_OFFLINE" ? (
                  <Link className="lo-btn" href={"/demo/" + launchId + "/check-in#reconcile"}>
                    Open reconciliation
                  </Link>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}

      {resolved.length > 0 ? (
        <details>
          <summary className="lo-note is-strong">
            {String(resolved.length)} resolved action(s) — kept, never deleted
          </summary>
          <table className="lo-table">
            <thead>
              <tr>
                <th>Action</th>
                <th className="lo-mono">raised</th>
                <th className="lo-mono">resolved</th>
              </tr>
            </thead>
            <tbody>
              {resolved.map((action) => (
                <tr key={action.kind + String(action.raisedAtSeq)}>
                  <td>{KIND_LABEL[action.kind] ?? action.kind}</td>
                  <td className="lo-mono">seq {action.raisedAtSeq}</td>
                  <td className="lo-mono">seq {String(action.resolvedAtSeq)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </Panel>
  );
}
