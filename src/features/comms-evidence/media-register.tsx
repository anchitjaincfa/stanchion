"use client";

/**
 * Media link and consent register.
 *
 * A registry of external links, not a digital asset manager. Nothing is
 * uploaded, nothing is transcoded, there is no gallery and there is no rights
 * management. Stanchion holds a URL and the circumstances it was captured
 * under; the asset lives somewhere else and can disappear without this system
 * knowing.
 *
 * Consent withdrawal adds a record. It never deletes one — a report that cited
 * the asset while consent was cleared is a fact about the past, and the register
 * would be worthless if it could be made to say otherwise.
 */
import { useCallback, useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import type { ConsentState } from "../../contracts/events";
import { sendCommand } from "./data";
import { idempotencyKey } from "./idempotency";
import type { MediaRow } from "./media-view";
import {
  CONSENT_COPY,
  CONSENT_ORDER,
  HISTORY_NOT_EXPOSED,
  WITHDRAWAL_NOTE,
  buildMediaView,
} from "./media-view";
import type { MediaSelection } from "./read-model";
import { selectMedia } from "./read-model";
import { Chip, DemoNav, Field, LoadingOrError, Notice, Panel, SurfaceHeader } from "./shell";
import { usePolledAudience } from "./use-projection";
import "./media.css";

interface Feedback {
  readonly ok: boolean;
  readonly message: string;
}

function consentTone(consent: ConsentState): "neutral" | "pending" | "observed" | "bad" {
  if (consent === "cleared") return "observed";
  if (consent === "rejected") return "bad";
  if (consent === "restricted") return "pending";
  return "neutral";
}

export function MediaRegister({ launchId }: { launchId: string }) {
  const { state, refresh } = usePolledAudience(launchId, "operator");

  const [linkUrl, setLinkUrl] = useState("");
  const [capturer, setCapturer] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [mediaType, setMediaType] = useState("photo");
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const selection = useMemo<MediaSelection | null>(
    () => (state.kind === "ready" ? selectMedia(state.data) : null),
    [state],
  );

  const view = useMemo(
    () =>
      selection !== null && selection.kind === "ready"
        ? buildMediaView(selection.projection, selection.evidence)
        : null,
    [selection],
  );

  const registerLink = useCallback(() => {
    if (view === null) return;
    const payload = {
      url: linkUrl.trim(),
      capturer: capturer.trim(),
      zoneId: zoneId.trim(),
      mediaType: mediaType.trim(),
    };
    setPending("register");
    setFeedback(null);
    void (async () => {
      const outcome = await sendCommand(
        launchId,
        "RegisterMediaLink",
        payload,
        idempotencyKey("RegisterMediaLink", launchId, view.items.length, payload),
      );
      setPending(null);
      if (outcome.ok) {
        setFeedback({
          ok: true,
          message:
            "Link registered. Stanchion now holds the URL and the circumstances, not the asset.",
        });
        setLinkUrl("");
        refresh();
      } else {
        setFeedback({ ok: false, message: outcome.message });
      }
    })();
  }, [view, linkUrl, capturer, zoneId, mediaType, launchId, refresh]);

  const changeConsent = useCallback(
    (row: MediaRow, to: ConsentState, reason: string) => {
      const payload = { mediaId: row.id, to, reason };
      const ordinal = row.consentHistory === null ? 0 : row.consentHistory.length;
      setPending("consent:" + row.id);
      setFeedback(null);
      void (async () => {
        const outcome = await sendCommand(
          launchId,
          "ChangeConsentState",
          payload,
          idempotencyKey("ChangeConsentState", launchId, ordinal, payload),
        );
        setPending(null);
        if (outcome.ok) {
          setFeedback({
            ok: true,
            message:
              "Consent change recorded. The previous state, the actor and the reason all remain on the record.",
          });
          refresh();
        } else {
          setFeedback({ ok: false, message: outcome.message });
        }
      })();
    },
    [launchId, refresh],
  );

  const canRegister =
    linkUrl.trim() !== "" && capturer.trim() !== "" && zoneId.trim() !== "" && pending === null;

  return (
    <main className="ce">
      <div className="ce-inner">
        <SurfaceHeader
          kicker="Evidence"
          title="Media links and consent"
          lede="A register of external links and the consent recorded against them. Stanchion does not hold the files, does not preserve them, and does not decide whether anything may lawfully be used — it records who captured what, where, and what consent was stated at the time."
          throughSeq={state.kind === "ready" ? state.throughSeq : null}
        />

        {state.kind !== "ready" ? (
          <LoadingOrError
            kind={state.kind === "loading" ? "loading" : "unavailable"}
            detail={state.kind === "unavailable" ? state.detail : undefined}
            what="the media register"
          />
        ) : null}

        {selection !== null && selection.kind === "absent" ? (
          <Notice level="warn">
            <strong>No media register reached this page.</strong> The operator payload carried no
            media field, so there is nothing to show — which is a different statement from an
            empty register, and this page will not present it as one.
          </Notice>
        ) : null}

        {selection !== null && selection.kind === "malformed" ? (
          <Notice level="warn">
            <strong>Nothing to show.</strong> A media register arrived but did not match the shape
            this page consumes, and it will not guess at the parts it recognises.
          </Notice>
        ) : null}

        {feedback === null ? null : (
          <Notice level={feedback.ok ? "good" : "bad"}>{feedback.message}</Notice>
        )}

        {view === null ? null : (
          <>
            <Notice level="info">{view.externalHostingNote}</Notice>
            {view.note === "" ? null : <Notice level="info">{view.note}</Notice>}

            {view.conflicts.length === 0 ? null : (
              <Notice level="bad">
                <strong>
                  {view.conflicts.length} item
                  {view.conflicts.length === 1 ? " is" : "s are"} cited in the launch report
                  without cleared consent.
                </strong>{" "}
                Freezing the report does not resolve this; it preserves it.
              </Notice>
            )}

            <Panel
              title="Register a link"
              note="Paste the address of an asset that is already hosted somewhere. Nothing is uploaded and no copy is made."
            >
              <Field label="URL" hint="The asset stays where it is. This records where that is.">
                <input
                  className="ce-input ce-mono"
                  value={linkUrl}
                  placeholder="https://…"
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setLinkUrl(e.target.value)}
                />
              </Field>
              <div className="ce-row">
                <Field label="Captured by">
                  <input
                    className="ce-input"
                    value={capturer}
                    placeholder="Name and role"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setCapturer(e.target.value)}
                  />
                </Field>
                <Field label="Zone">
                  <input
                    className="ce-input ce-mono"
                    value={zoneId}
                    placeholder="media-pen"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setZoneId(e.target.value)}
                  />
                </Field>
                <Field label="Media type">
                  <select
                    className="ce-select"
                    value={mediaType}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setMediaType(e.target.value)}
                  >
                    <option value="photo">photo</option>
                    <option value="video">video</option>
                    <option value="audio">audio</option>
                    <option value="document">document</option>
                  </select>
                </Field>
              </div>
              <Notice level="warn">
                The command that records this carries no capture timestamp, so the register cannot
                state when the asset was captured. It says so on each row rather than substituting
                the time it was pasted in.
              </Notice>
              <button
                type="button"
                className="ce-btn ce-btn-primary"
                disabled={!canRegister}
                onClick={registerLink}
              >
                {pending === "register" ? "Recording…" : "Register the link"}
              </button>
            </Panel>

            <Panel title="Register" note={WITHDRAWAL_NOTE}>
              {view.items.length === 0 ? (
                <p className="ce-empty">No media has been registered on this launch.</p>
              ) : (
                view.items.map((row) => (
                  <MediaCard
                    key={row.id}
                    row={row}
                    busy={pending !== null}
                    onConsentChange={changeConsent}
                  />
                ))
              )}
            </Panel>
          </>
        )}

        <DemoNav launchId={launchId} />
      </div>
    </main>
  );
}

function MediaCard({
  row,
  busy,
  onConsentChange,
}: {
  row: MediaRow;
  busy: boolean;
  onConsentChange: (row: MediaRow, to: ConsentState, reason: string) => void;
}) {
  const [to, setTo] = useState<ConsentState>("rejected");
  const [reason, setReason] = useState("");

  return (
    <article className="ce-media-item">
      <div className="ce-media-top">
        <div>
          <a
            className="ce-media-url"
            href={row.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
          >
            {row.url}
          </a>
          <p className="ce-media-host">
            externally hosted at {row.host} — opens outside Stanchion
          </p>
        </div>
        <Chip tone={consentTone(row.consent)}>consent: {row.consentLabel}</Chip>
      </div>

      <dl className="ce-media-facts">
        <div>
          <dt>captured by</dt>
          <dd>{row.capturer}</dd>
        </div>
        <div>
          <dt>capture time</dt>
          <dd className={row.capturedAtRecorded ? "" : "ce-unrecorded"}>{row.capturedAt}</dd>
        </div>
        <div>
          <dt>zone</dt>
          <dd>{row.zoneId}</dd>
        </div>
        <div>
          <dt>type</dt>
          <dd>{row.mediaType}</dd>
        </div>
        <div>
          <dt>in launch report</dt>
          <dd>{row.includedInReport ? "cited" : "not cited"}</dd>
        </div>
      </dl>

      <p className="ce-consent-meaning">{row.consentMeaning}</p>

      {row.conflict === null ? null : <Notice level="bad">{row.conflict}</Notice>}

      <div className="ce-trail">
        <h4>Consent record</h4>
        {row.consentHistory === null ? (
          <p className="ce-empty">{HISTORY_NOT_EXPOSED}</p>
        ) : row.consentHistory.length === 0 ? (
          <p className="ce-empty">No consent change has been recorded against this item.</p>
        ) : (
          <ol>
            {row.consentHistory.map((entry) => (
              <li key={entry.seq}>
                <span className="ce-trail-seq">seq {entry.seq}</span> — {entry.text}, by{" "}
                {entry.actor}. {entry.reason}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="ce-trail">
        <h4>Share attempts</h4>
        {row.shareAttempts === null ? (
          <p className="ce-empty">{HISTORY_NOT_EXPOSED}</p>
        ) : row.shareAttempts.length === 0 ? (
          <p className="ce-empty">No share attempt has been recorded against this item.</p>
        ) : (
          <ol>
            {row.shareAttempts.map((attempt) => (
              <li key={attempt.seq}>
                <span className="ce-trail-seq">seq {attempt.seq}</span> — to {attempt.recipient}:{" "}
                {attempt.label}. {attempt.meaning} {attempt.detail}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="ce-consent-form">
        <Field label="Change consent to">
          <select
            className="ce-select"
            value={to}
            onChange={(e: ChangeEvent<HTMLSelectElement>) => setTo(e.target.value as ConsentState)}
          >
            {CONSENT_ORDER.map((consent) => (
              <option key={consent} value={consent}>
                {CONSENT_COPY[consent].label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reason" hint="Recorded permanently against this item.">
          <input
            className="ce-input"
            value={reason}
            placeholder="Who said what, and when"
            onChange={(e: ChangeEvent<HTMLInputElement>) => setReason(e.target.value)}
          />
        </Field>
        <button
          type="button"
          className="ce-btn"
          disabled={busy || reason.trim() === "" || to === row.consent}
          onClick={() => onConsentChange(row, to, reason.trim())}
        >
          Record the change
        </button>
      </div>
    </article>
  );
}
