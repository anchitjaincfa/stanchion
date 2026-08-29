"use client";

/**
 * Replay.
 *
 * The strongest thing this product can show: stand anywhere in the recorded
 * stream and see exactly what was true, and exactly what had been promised, at
 * that point. Not what we now think was true.
 *
 * Three rules are visible in the code below.
 *
 *  - The slider is over RECORDED SEQUENCE. There is no time axis. A device that
 *    was offline submits events whose clock precedes events already recorded,
 *    so a time slider would let a viewer stand at a moment that never existed.
 *  - The audience travels with the query. The server materialises a separately
 *    redacted projection per audience, so scrubbing as the brand cannot reveal
 *    an operator field; the union type here means a component written for one
 *    projection cannot silently read another.
 *  - A `projectorVersion` change discards local state rather than merging it.
 */
import { Fragment, useCallback, useEffect, useMemo, useReducer } from "react";
import type { ReactElement } from "react";
import "./after-action.css";
import { createHttpSource } from "./projection-source";
import type { ReplaySnapshot } from "./projection-source";
import { AUDIENCES, AUDIENCE_LABEL } from "./projection-source";
import { createFallbackSource, createFixtureSource } from "./fixture/source";
import {
  SCRUB_DEBOUNCE_MS,
  displayedEnvelope,
  initialReplayState,
  replayReducer,
} from "./replay-state";
import { REPLAY_MARKERS, markerAt } from "./markers";
import { InlineMetric, InlineTextMetric } from "./metric-view";
import { AfterActionNav, LoadError, OriginBanner } from "./chrome";
import { mapMetric, measured, unavailable } from "./metrics";
import type { Metric } from "./metrics";
import { AfterActionSurfaceNote } from "./notes";

function textOf(value: string | null, absentReason: string): Metric<string> {
  return value === null
    ? unavailable("not_applicable", absentReason)
    : measured(value, "OBSERVED");
}

function ConsoleCards({ snapshot }: { snapshot: Extract<ReplaySnapshot, { kind: "console" }> }): ReactElement {
  const state = snapshot.state;
  const byState = state.inventory.byState;
  return (
    <div className="aa-state-grid">
      <div className="aa-card">
        <h3>Crowd</h3>
        <dl className="aa-kv">
          <InlineMetric label="Checked in" metric={state.checkedIn} />
          <InlineMetric label="Wait median" metric={mapMetric(state.waitMinutes, (v) => v.median)} decimals={1} unit="min" />
          <InlineMetric label="Wait p90" metric={mapMetric(state.waitMinutes, (v) => v.p90)} decimals={1} unit="min" />
          <InlineMetric label="Wait samples" metric={mapMetric(state.waitMinutes, (v) => v.samples)} />
        </dl>
      </div>

      <div className="aa-card">
        <h3>Promise ledger</h3>
        <dl className="aa-kv">
          <InlineTextMetric
            label="Contiguous firm through"
            metric={textOf(
              state.ledger.contiguousFirmThrough,
              "No contiguous firm frontier existed at this sequence.",
            )}
          />
          <InlineTextMetric
            label="Central forecast"
            metric={
              state.ledger.forecast.centralThrough === null
                ? unavailable("not_measured", "No forecast existed at this sequence.")
                : measured(state.ledger.forecast.centralThrough, "ESTIMATE", {
                    source: state.ledger.forecast.throughputMethod,
                    caveat: "An estimate. It was never a commitment.",
                  })
            }
          />
          <InlineMetric
            label="At risk"
            metric={measured(state.ledger.atRiskCount, "OBSERVED", { inputSeqs: [state.throughSeq] })}
          />
          <InlineMetric
            label="Firm exceptions"
            metric={measured(state.ledger.firmExceptions.length, "OBSERVED", {
              inputSeqs: [state.throughSeq],
              caveat: "Approved overrides. They never extend the contiguous frontier.",
            })}
          />
          <InlineMetric label="Safety buffer" metric={state.ledger.safetyBuffer} />
          <InlineTextMetric
            label="Cutoff through"
            metric={textOf(state.ledger.cutoffThrough, "No cutoff was approved at this sequence.")}
          />
          <InlineTextMetric
            label="Cutoff approved by"
            metric={textOf(state.ledger.cutoffApprovedBy, "No cutoff approval at this sequence.")}
          />
        </dl>
      </div>

      <div className="aa-card">
        <h3>Inventory</h3>
        <dl className="aa-kv">
          <InlineMetric label="Expected" metric={measured(byState.expected, "OBSERVED", { inputSeqs: [state.throughSeq] })} />
          <InlineMetric label="Saleable" metric={measured(byState.saleable, "OBSERVED", { inputSeqs: [state.throughSeq] })} />
          <InlineMetric label="Reserved" metric={measured(byState.reserved, "OBSERVED", { inputSeqs: [state.throughSeq] })} />
          <InlineMetric label="Withdrawn" metric={measured(byState.withdrawn, "OBSERVED", { inputSeqs: [state.throughSeq] })} />
          <InlineMetric
            label="Count age"
            metric={
              state.inventory.countAgeSec === null
                ? unavailable("not_measured", "No physical count had been recorded at this sequence.")
                : measured(state.inventory.countAgeSec, "OBSERVED")
            }
            unit="s"
          />
        </dl>
        {state.inventory.uncertain ? (
          <p className="aa-guidance">Flagged uncertain: {state.inventory.uncertaintyReasons.join(" ")}</p>
        ) : null}
      </div>

      <div className="aa-card">
        <h3>Zones</h3>
        <dl className="aa-kv">
          {state.zones.map((zone) => (
            <Fragment key={zone.id}>
              <dt>{zone.label}</dt>
              <dd>
                <span className="aa-state" data-state={zone.state}>
                  {zone.state}
                </span>
              </dd>
            </Fragment>
          ))}
        </dl>
        {state.zones.length === 0 ? (
          <div className="aa-empty">No zone graph had been published at this sequence.</div>
        ) : null}
      </div>

      <div className="aa-card">
        <h3>Open required actions</h3>
        {state.requiredActions.filter((a) => a.resolvedAtSeq === null).length === 0 ? (
          <div className="aa-empty">
            None open at this sequence. That is a recorded state, not an absence of data.
          </div>
        ) : (
          <ul className="aa-notes">
            {state.requiredActions
              .filter((a) => a.resolvedAtSeq === null)
              .map((a) => (
                <li key={a.kind + String(a.raisedAtSeq)}>
                  <strong>{a.label}</strong> — raised at sequence {a.raisedAtSeq}. {a.detail}
                </li>
              ))}
          </ul>
        )}
      </div>

      <div className="aa-card">
        <h3>Communications</h3>
        <dl className="aa-kv">
          <InlineMetric
            label="Attempts failed"
            metric={measured(state.comms.failed, "OBSERVED", {
              caveat: "A failed attempt is never removed by a later success.",
            })}
          />
          <InlineMetric
            label="Manual announcements"
            metric={measured(state.comms.manualAnnouncementsObserved, "OBSERVED")}
          />
          <InlineMetric
            label="Staff acknowledgements"
            metric={measured(state.comms.staffAcknowledgements, "OBSERVED")}
          />
          <InlineMetric label="Deliveries confirmed" metric={state.comms.deliveryConfirmed} />
        </dl>
      </div>

      <div className="aa-card">
        <h3>Incidents</h3>
        {state.incidents.length === 0 ? (
          <div className="aa-empty">No incident had been opened at this sequence.</div>
        ) : (
          <ul className="aa-notes">
            {state.incidents.map((incident) => (
              <li key={incident.id}>
                {incident.id} · {incident.severity} · {incident.zoneId} ·{" "}
                {incident.open ? "open" : "closed at sequence " + String(incident.closedAtSeq)} ·{" "}
                {incident.activities.length} activity entries
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ClientCards({ snapshot }: { snapshot: Extract<ReplaySnapshot, { kind: "client" }> }): ReactElement {
  const state = snapshot.state;
  return (
    <div className="aa-state-grid">
      <div className="aa-card">
        <h3>What the brand could see</h3>
        <dl className="aa-kv">
          <InlineMetric label="Checked in" metric={state.checkedIn} />
          <InlineMetric label="Units reserved" metric={measured(state.unitsReserved, "OBSERVED")} />
          <InlineMetric label="Units withdrawn" metric={measured(state.unitsWithdrawn, "OBSERVED")} />
          <InlineMetric label="Open incidents" metric={measured(state.openIncidents, "OBSERVED")} />
          <InlineMetric label="Policy version" metric={measured(state.policyVersion, "OBSERVED")} />
          <InlineTextMetric
            label="Cutoff through"
            metric={textOf(state.cutoffThrough, "No cutoff approved at this sequence.")}
          />
          <InlineTextMetric
            label="Cutoff approved by"
            metric={textOf(state.cutoffApprovedBy, "No cutoff approval at this sequence.")}
          />
        </dl>
      </div>
      <div className="aa-card">
        <h3>Incidents by severity</h3>
        <dl className="aa-kv">
          <InlineMetric label="S1 Critical" metric={measured(state.incidentCounts.S1, "OBSERVED")} />
          <InlineMetric label="S2 Major" metric={measured(state.incidentCounts.S2, "OBSERVED")} />
          <InlineMetric label="S3 Minor" metric={measured(state.incidentCounts.S3, "OBSERVED")} />
          <InlineMetric label="S4 Low" metric={measured(state.incidentCounts.S4, "OBSERVED")} />
        </dl>
      </div>
      <div className="aa-card">
        <h3>Last update published</h3>
        <p className="aa-guidance">
          {state.lastUpdateHeadline ?? "No update had been published to any audience at this sequence."}
        </p>
      </div>
      <div className="aa-card">
        <h3>Not in this payload</h3>
        <p className="aa-guidance">
          The brand projection carries no contact data, no accommodation data, no credential
          internals and no risk register. Those fields are absent from the payload, not hidden in
          the view: scrubbing to any sequence cannot reveal them because they were never sent.
        </p>
      </div>
    </div>
  );
}

function StationCards({ snapshot }: { snapshot: Extract<ReplaySnapshot, { kind: "station" }> }): ReactElement {
  const state = snapshot.state;
  return (
    <div className="aa-state-grid">
      <div className="aa-card">
        <h3>Station {state.station}</h3>
        <dl className="aa-kv">
          <dt>Zone state</dt>
          <dd>
            <span className="aa-state" data-state={state.zoneState}>
              {state.zoneState}
            </span>
          </dd>
          <InlineMetric label="Script version" metric={measured(state.scriptVersion, "OBSERVED")} />
          <InlineTextMetric
            label="Acknowledged"
            metric={measured(state.acknowledged ? "yes" : "not yet", "OBSERVED")}
          />
          <InlineTextMetric
            label="Cutoff through"
            metric={textOf(state.cutoffThrough, "No cutoff at this sequence.")}
          />
          <InlineTextMetric label="Units" metric={measured(state.unitsRemainingLabel, "OBSERVED")} />
        </dl>
      </div>
      <div className="aa-card">
        <h3>Script in force at this sequence</h3>
        <ul className="aa-notes">
          {state.script.map((line, i) => (
            <li key={String(i)}>{line}</li>
          ))}
        </ul>
      </div>
      <div className="aa-card">
        <h3>Not in this payload</h3>
        <p className="aa-guidance">
          A station handset never receives unit counts, commercial data or client identities. It is
          given the position it may admit through and the words to say.
        </p>
      </div>
    </div>
  );
}

export function ReplayView({ launchId }: { launchId: string }): ReactElement {
  const source = useMemo(() => createFallbackSource(createHttpSource(), createFixtureSource()), []);
  const [state, dispatch] = useReducer(replayReducer, initialReplayState());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [first, head] = await Promise.all([source.firstSeq(launchId), source.headSeq(launchId)]);
      if (!cancelled) dispatch({ type: "boundsLoaded", firstSeq: first, headSeq: head });
    })();
    return () => {
      cancelled = true;
    };
  }, [source, launchId]);

  const seq = state.requestedSeq;
  const audience = state.audience;

  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(() => {
      dispatch({ type: "loadStarted", seq });
      void source
        .asOf({ launchId, audience, seq })
        .then((envelope) => {
          if (!cancelled) dispatch({ type: "loadSucceeded", envelope });
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          dispatch({
            type: "loadFailed",
            seq,
            message: e instanceof Error ? e.message : "The projection could not be read.",
          });
        });
    }, SCRUB_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [source, launchId, seq, audience]);

  const onScrub = useCallback((value: string) => {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) dispatch({ type: "scrub", seq: parsed });
  }, []);

  const marker = markerAt(seq);
  const head = state.headSeq;
  const envelope = displayedEnvelope(state);

  return (
    <main className="aa">
      <div className="aa-wrap">
        <header className="aa-head">
          <p className="aa-kicker">After the launch — the proof</p>
          <h1>Replay</h1>
          <p>
            Stand anywhere in the recorded stream and see what was true, and what had been promised,
            at that position. The axis is recorded sequence, never a clock: an offline handset
            submits events whose device time precedes events already recorded, so a time slider
            would let you stand at a moment the system was never in.
          </p>
          <AfterActionNav launchId={launchId} current="replay" />
        </header>

        {envelope ? <OriginBanner origin={envelope.origin} /> : null}

        {state.discardedForProjectorChange ? (
          <div className="aa-banner stop">
            <strong>Local replay state was discarded.</strong> The projector version changed while
            this page was open. The same sequence means something different under a new projector, so
            everything held locally was thrown away rather than merged, and the scrubber has returned
            to the open baseline.
          </div>
        ) : null}

        <div className="aa-scrubber aa-noprint">
          <div className="aa-scrub-top">
            <div className="aa-seq">
              <small>Recorded sequence</small>
              {seq}
              {head !== null ? <small>of {head} recorded</small> : <small>stream length unknown</small>}
            </div>
            <div className="aa-audience" role="group" aria-label="Audience">
              {AUDIENCES.map((a) => (
                <button
                  key={a}
                  type="button"
                  aria-pressed={a === audience}
                  onClick={() => dispatch({ type: "setAudience", audience: a })}
                >
                  {AUDIENCE_LABEL[a]}
                </button>
              ))}
            </div>
          </div>

          <input
            type="range"
            min={state.firstSeq}
            max={head ?? state.firstSeq}
            value={seq}
            step={1}
            disabled={head === null}
            aria-label="Recorded sequence"
            onChange={(event) => onScrub(event.target.value)}
          />

          <div className="aa-markers">
            {REPLAY_MARKERS.map((m) => (
              <button
                key={m.seq}
                type="button"
                className="aa-marker"
                data-active={m.seq === seq}
                onClick={() => dispatch({ type: "scrub", seq: m.seq })}
                title={m.detail}
              >
                {m.seq} — {m.label}
              </button>
            ))}
          </div>
        </div>

        {marker ? (
          <div className="aa-banner">
            <strong>
              {marker.seq} — {marker.label}.
            </strong>{" "}
            {marker.detail}
          </div>
        ) : null}

        {envelope === null && state.status !== "error" ? (
          <div className="aa-skeleton">Reading the projection as of sequence {seq}…</div>
        ) : null}

        {state.status === "error" && state.error !== null ? <LoadError message={state.error} /> : null}

        {envelope !== null ? (
          <>
            <div className="aa-banner">
              As of recorded sequence <strong>{envelope.requestedSeq}</strong>, audience{" "}
              <strong>{AUDIENCE_LABEL[envelope.snapshot.audience]}</strong>, projector version{" "}
              {envelope.projectorVersion}. The projection ran through sequence {envelope.throughSeq}.
              Every field below came from that single as-of read.
            </div>
            {envelope.snapshot.kind === "console" ? <ConsoleCards snapshot={envelope.snapshot} /> : null}
            {envelope.snapshot.kind === "client" ? <ClientCards snapshot={envelope.snapshot} /> : null}
            {envelope.snapshot.kind === "station" ? <StationCards snapshot={envelope.snapshot} /> : null}
          </>
        ) : null}

        <AfterActionSurfaceNote
          heading="What this proves, and what it does not"
          points={[
            "Every value on this page was read from a single as-of query at the sequence shown. Nothing is carried over from a previous position on the slider.",
            "Changing the audience refetches rather than filters. The payload for the brand is materialised separately and never contained the operator fields in the first place, so no amount of scrubbing can reveal them.",
            "If the projector version changes, everything held locally is discarded and the scrubber resets. Merging across projector versions would produce a view that was never true under either.",
            "Replay reconstructs what the system RECORDED. It cannot show what nobody wrote down: concurrent queue depth is not observed anywhere in this launch, so no position on this slider will ever produce one.",
          ]}
        />
      </div>
    </main>
  );
}
