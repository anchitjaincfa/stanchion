"use client";

/**
 * Broadcast composer and dispatch evidence.
 *
 * "Product limits change. Nobody tells the back of the line." This surface is
 * how the back of the line gets told, and how the agency proves it told them.
 * The proof matters more than the feature surface, so three things are true of
 * every pixel here:
 *
 *   - The status vocabulary is closed and honest. An adapter acceptance renders
 *     as "accepted — delivery unverified" and the word "delivered" appears
 *     nowhere as a claim about a simulated send.
 *   - Attempts are appended, never replaced. A failure stays on the record for
 *     good, including after a manual announcement later works.
 *   - The audience is snapshotted at approval, so the record cannot drift as
 *     the queue moves underneath it.
 */
import { useCallback, useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import type { CommsProjection } from "../../contracts/projections";
import type { AudienceSegmentKind, AudienceSnapshot } from "./audience";
import {
  AUDIENCE_SEGMENTS,
  UNANCHORED_BASIS_SEQ,
  audienceSegmentDef,
  encodeAudienceSnapshot,
} from "./audience";
import type { BroadcastRow } from "./comms-view";
import { buildCommsView } from "./comms-view";
import { sendCommand } from "./data";
import { COMMS_VIEW, projectionEndpoint } from "./endpoints";
import { idempotencyKey } from "./idempotency";
import { parseCommsProjection } from "./read-model";
import { containsDeliveryClaim } from "./status";
import {
  Chip,
  DemoNav,
  Field,
  LoadingOrError,
  MetricValue,
  Notice,
  Panel,
  SurfaceHeader,
} from "./shell";
import { usePolledProjection } from "./use-projection";
import "./comms.css";

type Adapter = "SIMULATED" | "MANUAL";

interface Feedback {
  readonly ok: boolean;
  readonly message: string;
}

function splitCodes(raw: string): readonly string[] {
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const trimmed = part.trim();
    if (trimmed !== "") out.push(trimmed);
  }
  return out;
}

function segmentLabel(kind: AudienceSegmentKind, from: string, to: string): string {
  if (kind !== "position_band") return audienceSegmentDef(kind).label;
  const a = from.trim();
  const b = to.trim();
  if (a === "" && b === "") return "Position band — bounds not stated";
  if (b === "") return "Positions from " + a;
  if (a === "") return "Positions up to " + b;
  return "Positions " + a + " to " + b;
}

export function BroadcastConsole({ launchId }: { launchId: string }) {
  const url = projectionEndpoint(launchId, "operator", COMMS_VIEW);
  const { state, refresh } = usePolledProjection<CommsProjection>(url, parseCommsProjection);

  const [segment, setSegment] = useState<AudienceSegmentKind>("position_band");
  const [bandFrom, setBandFrom] = useState("");
  const [bandTo, setBandTo] = useState("");
  const [memberText, setMemberText] = useState("");
  const [membersComplete, setMembersComplete] = useState(false);
  const [body, setBody] = useState("");
  const [approver, setApprover] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const projection = state.kind === "ready" ? state.data : null;
  const throughSeq = state.kind === "ready" ? state.throughSeq : null;

  const view = useMemo(
    () => (projection === null ? null : buildCommsView(projection, approver.trim())),
    [projection, approver],
  );

  const members = useMemo(() => splitCodes(memberText), [memberText]);
  const basisSeq = throughSeq === null ? UNANCHORED_BASIS_SEQ : throughSeq;

  const snapshot: AudienceSnapshot = useMemo(
    () => ({
      kind: segment,
      label: segmentLabel(segment, bandFrom, bandTo),
      basisSeq,
      size: members.length > 0 ? members.length : null,
      members,
      membersComplete: members.length > 0 && membersComplete,
      capturedBy: approver.trim(),
    }),
    [segment, bandFrom, bandTo, basisSeq, members, membersComplete, approver],
  );

  const bodyClean = body.trim();
  const approverClean = approver.trim();
  const canApprove =
    projection !== null && bodyClean !== "" && approverClean !== "" && pending === null;

  const run = useCallback(
    async (label: string, work: () => Promise<void>) => {
      setPending(label);
      setFeedback(null);
      try {
        await work();
      } finally {
        setPending(null);
      }
    },
    [],
  );

  const approve = useCallback(() => {
    if (projection === null) return;
    void run("approve", async () => {
      const payload = { audience: encodeAudienceSnapshot(snapshot), body: bodyClean };
      const outcome = await sendCommand(
        launchId,
        "ApproveBroadcastDraft",
        payload,
        idempotencyKey(
          "ApproveBroadcastDraft",
          launchId,
          projection.broadcasts.length,
          payload,
        ),
      );
      if (outcome.ok) {
        setFeedback({
          ok: true,
          message:
            "Approved and recorded. The audience snapshot is frozen. Nothing has been sent yet.",
        });
        setBody("");
        refresh();
      } else {
        setFeedback({
          ok: false,
          message:
            outcome.message + " Nothing was recorded, so treat this draft as unapproved.",
        });
      }
    });
  }, [projection, run, snapshot, bodyClean, launchId, refresh]);

  const dispatch = useCallback(
    (row: BroadcastRow, adapter: Adapter) => {
      void run("dispatch:" + row.id, async () => {
        const payload = { broadcastId: row.id, adapter };
        const outcome = await sendCommand(
          launchId,
          "AttemptDispatch",
          payload,
          idempotencyKey("AttemptDispatch", launchId, row.attempts.length, payload),
        );
        setFeedback(
          outcome.ok
            ? {
                ok: true,
                message:
                  "Attempt recorded against " +
                  row.id +
                  ". Whatever the adapter returned is now permanent evidence.",
              }
            : { ok: false, message: outcome.message },
        );
        if (outcome.ok) refresh();
      });
    },
    [launchId, run, refresh],
  );

  const logManual = useCallback(
    (row: BroadcastRow, observedBy: string, zoneId: string) => {
      void run("manual:" + row.id, async () => {
        const payload = { broadcastId: row.id, observedBy, zoneId };
        const outcome = await sendCommand(
          launchId,
          "LogManualAnnouncement",
          payload,
          idempotencyKey("LogManualAnnouncement", launchId, row.attempts.length, payload),
        );
        setFeedback(
          outcome.ok
            ? {
                ok: true,
                message:
                  "Manual announcement recorded. The earlier failure stays on the record.",
              }
            : { ok: false, message: outcome.message },
        );
        if (outcome.ok) refresh();
      });
    },
    [launchId, run, refresh],
  );

  return (
    <main className="ce">
      <div className="ce-inner">
        <SurfaceHeader
          kicker="Communications"
          title="Broadcasts and dispatch evidence"
          lede="Product limits change and nobody tells the back of the line. This is where the back of the line gets told, and where the agency proves it told them. Every attempt is appended and permanent, and no adapter here can prove that a message reached anyone."
          throughSeq={throughSeq}
        />

        {state.kind !== "ready" ? (
          <LoadingOrError
            kind={state.kind === "loading" ? "loading" : "unavailable"}
            detail={state.kind === "unavailable" ? state.detail : undefined}
            what="the communications projection"
          />
        ) : null}

        {feedback === null ? null : (
          <Notice level={feedback.ok ? "good" : "bad"}>{feedback.message}</Notice>
        )}

        {view === null ? null : (
          <>
            <Panel
              title="Counters"
              note="Every figure below states how it was obtained. Confirmed receipts is the only one that would be evidence that a person got the message, and no simulated adapter can produce it."
            >
              <div className="ce-grid">
                {view.counters.map((counter) => (
                  <div className="ce-cell" key={counter.key}>
                    <h3>{counter.label}</h3>
                    <MetricValue display={counter.display} />
                    <p>{counter.explanation}</p>
                  </div>
                ))}
              </div>
            </Panel>

            {view.unannouncedFailures.length === 0 ? null : (
              <Notice level="bad">
                <strong>
                  {view.unannouncedFailures.length}{" "}
                  {view.unannouncedFailures.length === 1 ? "broadcast has" : "broadcasts have"} a
                  failed attempt and no manual announcement.
                </strong>{" "}
                Nobody in those segments has been told. Announce it in the zone and record who
                observed it.
              </Notice>
            )}
          </>
        )}

        <div className="ce-two-col">
          <Panel
            title="Compose"
            note="Wording and audience are approved together. The audience is resolved once, at approval, and frozen — a broadcast that says 'the last forty positions' means nothing an hour later, because the queue moved."
          >
            <Field
              label="Audience segment"
              hint={audienceSegmentDef(segment).description}
            >
              <select
                className="ce-select"
                value={segment}
                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                  setSegment(e.target.value as AudienceSegmentKind)
                }
              >
                {AUDIENCE_SEGMENTS.map((def) => (
                  <option key={def.kind} value={def.kind}>
                    {def.label}
                  </option>
                ))}
              </select>
            </Field>

            {segment === "position_band" ? (
              <div className="ce-row">
                <Field label="From position">
                  <input
                    className="ce-input ce-mono"
                    value={bandFrom}
                    placeholder="CR-0301"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setBandFrom(e.target.value)}
                  />
                </Field>
                <Field label="To position">
                  <input
                    className="ce-input ce-mono"
                    value={bandTo}
                    placeholder="CR-0340"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setBandTo(e.target.value)}
                  />
                </Field>
              </div>
            ) : null}

            <Field
              label="Resolved members"
              hint="Optional. This console reads the communications projection, which does not carry the queue, so it cannot enumerate membership on its own. Paste the codes from the live console if you want the members frozen into the record; leave it empty and the snapshot freezes the definition and the basis sequence only."
            >
              <textarea
                className="ce-textarea ce-mono"
                value={memberText}
                placeholder="CR-0301 CR-0302 CR-0303"
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setMemberText(e.target.value)}
              />
            </Field>

            <label className="ce-row ce-check">
              <input
                type="checkbox"
                checked={membersComplete}
                disabled={members.length === 0}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setMembersComplete(e.target.checked)
                }
              />
              <span>This list is complete at the basis sequence below</span>
            </label>

            <Field label="Message">
              <textarea
                className="ce-textarea"
                value={body}
                placeholder="Say the thing that is true, in the fewest words that carry it."
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setBody(e.target.value)}
              />
            </Field>

            {bodyClean !== "" && containsDeliveryClaim(bodyClean) ? (
              <Notice level="warn">
                This wording asserts that something reached someone. Stanchion cannot observe
                receipt, so the record will not support the claim. Consider rewording.
              </Notice>
            ) : null}

            <Field
              label="Approver"
              hint="The person taking responsibility for this wording. The server records the authenticated actor as the authoritative approver; if the two differ, the broadcast says so."
            >
              <input
                className="ce-input"
                value={approver}
                placeholder="Name and role"
                onChange={(e: ChangeEvent<HTMLInputElement>) => setApprover(e.target.value)}
              />
            </Field>
          </Panel>

          <Panel
            title="Review before approval"
            note="This is the exact record that will be frozen. It cannot be edited afterwards."
          >
            <div className="ce-review">
              <dl>
                <dt>segment</dt>
                <dd>{snapshot.label}</dd>
                <dt>basis sequence</dt>
                <dd>
                  {basisSeq === UNANCHORED_BASIS_SEQ
                    ? "not anchored — the projection did not report a recorded sequence"
                    : String(basisSeq)}
                </dd>
                <dt>members</dt>
                <dd>
                  {members.length === 0
                    ? "not enumerated"
                    : members.length +
                      (snapshot.membersComplete ? " — stated complete" : " — stated partial")}
                </dd>
                <dt>approver</dt>
                <dd>{approverClean === "" ? "not yet stated" : approverClean}</dd>
                <dt>message</dt>
                <dd>{bodyClean === "" ? "empty" : bodyClean}</dd>
              </dl>
            </div>

            {basisSeq === UNANCHORED_BASIS_SEQ ? (
              <Notice level="warn">
                The projection did not report a recorded sequence, so the snapshot cannot be
                anchored to a point in the launch stream. It will be recorded as unanchored
                rather than given a sequence it does not have.
              </Notice>
            ) : null}

            <div className="ce-row">
              <button
                type="button"
                className="ce-btn ce-btn-primary"
                disabled={!canApprove}
                onClick={approve}
              >
                {pending === "approve" ? "Recording…" : "Approve and freeze the audience"}
              </button>
              <span className="ce-empty">Approving does not send anything.</span>
            </div>
          </Panel>
        </div>

        {view === null ? null : (
          <Panel
            title="Dispatch evidence"
            note="Ordered by recorded sequence. Nothing in this list is ever updated or removed."
          >
            {view.broadcasts.length === 0 ? (
              <p className="ce-empty">No broadcast has been approved on this launch yet.</p>
            ) : (
              view.broadcasts.map((row) => (
                <BroadcastCard
                  key={row.id}
                  row={row}
                  busy={pending !== null}
                  onDispatch={dispatch}
                  onManual={logManual}
                />
              ))
            )}
          </Panel>
        )}

        <DemoNav launchId={launchId} />
      </div>
    </main>
  );
}

function BroadcastCard({
  row,
  busy,
  onDispatch,
  onManual,
}: {
  row: BroadcastRow;
  busy: boolean;
  onDispatch: (row: BroadcastRow, adapter: Adapter) => void;
  onManual: (row: BroadcastRow, observedBy: string, zoneId: string) => void;
}) {
  const [adapter, setAdapter] = useState<Adapter>("SIMULATED");
  const [observedBy, setObservedBy] = useState("");
  const [zoneId, setZoneId] = useState("");

  return (
    <article className="ce-broadcast">
      <div className="ce-broadcast-top">
        <div>
          <p className="ce-broadcast-audience">{row.audienceLabel}</p>
          <p className="ce-broadcast-meta">
            {row.audienceNote}
            <br />
            {row.id}
            {row.adapter === null ? "" : " · adapter " + row.adapter}
            {row.approvedBy === null ? "" : " · approved by " + row.approvedBy}
          </p>
        </div>
        <Chip tone={row.tone}>{row.statusLabel}</Chip>
      </div>

      {row.audienceSnapshot === null || row.audienceSnapshot.members.length === 0 ? null : (
        <details className="ce-members">
          <summary>
            {row.audienceSnapshot.members.length} member
            {row.audienceSnapshot.members.length === 1 ? "" : "s"} frozen at approval
          </summary>
          <ul>
            {row.audienceSnapshot.members.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
        </details>
      )}

      <p className="ce-broadcast-body">{row.body}</p>
      <p className="ce-evidence-summary">
        {row.evidenceSummary} {row.statusMeaning}
      </p>

      {row.approverNote === null ? null : <Notice level="warn">{row.approverNote}</Notice>}

      {row.attempts.length === 0 ? (
        <p className="ce-empty">No dispatch has been attempted.</p>
      ) : (
        <table className="ce-attempts">
          <caption>Attempts, by recorded sequence</caption>
          <thead>
            <tr>
              <th scope="col">seq</th>
              <th scope="col">outcome</th>
              <th scope="col">what it proves</th>
              <th scope="col">detail</th>
            </tr>
          </thead>
          <tbody>
            {row.attempts.map((attempt) => (
              <tr key={attempt.seq}>
                <td className="ce-seq-cell">{attempt.seq}</td>
                <td>
                  <Chip tone={attempt.tone}>{attempt.label}</Chip>
                </td>
                <td>{attempt.meaning}</td>
                <td>{attempt.detail === "" ? "—" : attempt.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {row.hasFailedAttempt ? (
        <p className="ce-permanent">
          {row.failedAttemptCount} failed attempt
          {row.failedAttemptCount === 1 ? "" : "s"} on this record. This stays here permanently,
          including now that a later route worked.
        </p>
      ) : null}

      <div className="ce-dispatch">
        <Field label="Adapter">
          <select
            className="ce-select"
            value={adapter}
            onChange={(e: ChangeEvent<HTMLSelectElement>) => setAdapter(e.target.value as Adapter)}
          >
            <option value="SIMULATED">SIMULATED</option>
            <option value="MANUAL">MANUAL</option>
          </select>
        </Field>
        <button
          type="button"
          className="ce-btn"
          disabled={busy || !row.canDispatch}
          onClick={() => onDispatch(row, adapter)}
        >
          Attempt dispatch
        </button>
        <span className="ce-empty">
          The outcome is appended. It cannot be retried over the top of itself.
        </span>
      </div>

      {row.needsManualAnnouncement ? (
        <div className="ce-recovery">
          <h4>Nobody has been told. Announce it.</h4>
          <p>
            The dispatch failed and no manual announcement is on record for this segment. Go to
            the zone, announce it out loud, and record who observed it happening. Logging this
            does not clear the failure above; both stay on the record.
          </p>
          <div className="ce-recovery-fields">
            <Field label="Observed by">
              <input
                className="ce-input"
                value={observedBy}
                placeholder="Name and role"
                onChange={(e: ChangeEvent<HTMLInputElement>) => setObservedBy(e.target.value)}
              />
            </Field>
            <Field label="Zone">
              <input
                className="ce-input ce-mono"
                value={zoneId}
                placeholder="switchback-2"
                onChange={(e: ChangeEvent<HTMLInputElement>) => setZoneId(e.target.value)}
              />
            </Field>
            <button
              type="button"
              className="ce-btn ce-btn-danger"
              disabled={busy || observedBy.trim() === "" || zoneId.trim() === ""}
              onClick={() => onManual(row, observedBy.trim(), zoneId.trim())}
            >
              Record the announcement
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
