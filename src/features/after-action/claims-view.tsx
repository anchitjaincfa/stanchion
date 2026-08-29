"use client";

/**
 * The claims register.
 *
 * Each claim is resolved against the projection AS OF THE SEQUENCE IT WAS
 * OPENED AT, not against the end of the stream. That is the whole point: the
 * question "what governed this party at the moment they were turned away" has a
 * different answer from "what is true now", and only the first one is fair.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactElement } from "react";
import "./after-action.css";
import { createHttpSource } from "./projection-source";
import { createFallbackSource, createFixtureSource } from "./fixture/source";
import type { SnapshotOrigin } from "./projection-source";
import {
  CLAIM_KIND_LABEL,
  CLAIM_STATUS_LABEL,
  DEMO_CLAIMS,
  LEDGER_POSITION_LABEL,
  currentStatus,
  resolveClaimContext,
} from "./claims-model";
import type { ClaimContext, ClaimRecord } from "./claims-model";
import { AfterActionNav, LoadError, OriginBanner } from "./chrome";
import { AfterActionSurfaceNote } from "./notes";
import { InlineMetric } from "./metric-view";
import { updateClaimCommand, submitCommand } from "./commands";

interface ResolvedClaim {
  readonly claim: ClaimRecord;
  readonly context: ClaimContext;
}

function ClaimCard({ resolved }: { resolved: ResolvedClaim }): ReactElement {
  const { claim, context } = resolved;
  const status = currentStatus(claim);
  return (
    <article className="aa-claim" data-kind={claim.kind}>
      <div className="aa-claim-head">
        <h3>{CLAIM_KIND_LABEL[claim.kind]}</h3>
        <span className="aa-claim-id">{claim.id}</span>
        <span className="aa-status">{CLAIM_STATUS_LABEL[status]}</span>
        <span className="aa-claim-id">opened at sequence {claim.openedAtSeq}</span>
        <span className="aa-claim-id">assigned to {claim.assignedTo}</span>
      </div>
      <p>{claim.narrative}</p>

      <dl className="aa-kv">
        <dt>Credential</dt>
        <dd>{claim.credentialCode ?? "none supplied"}</dd>
        <dt>Ledger position at the sequence this was opened</dt>
        <dd>{LEDGER_POSITION_LABEL[context.ledgerPosition]}</dd>
        <InlineMetric label="Governing policy version" metric={context.policyVersion} />
        <dt>Cutoff in force</dt>
        <dd>
          {context.cutoffThrough === null
            ? "none"
            : context.cutoffThrough + " by " + (context.cutoffApprovedBy ?? "an unrecorded approver")}
        </dd>
      </dl>

      <div className="aa-links">
        <div className="aa-link-group">
          <h4>Related incidents</h4>
          {context.relatedIncidentIds.length === 0 ? (
            <p className="aa-guidance">
              No open incident covered the sequence this claim points at.
            </p>
          ) : (
            <ul>
              {context.relatedIncidentIds.map((id) => (
                <li key={id}>{id}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="aa-link-group">
          <h4>Staff actions on the record</h4>
          {context.staffActions.length === 0 ? (
            <p className="aa-guidance">No staff activity is linked to this claim.</p>
          ) : (
            <ul>
              {context.staffActions.map((action) => (
                <li key={String(action.seq) + action.actor}>
                  <span className="aa-seqref">{action.seq}</span> — {action.actor} ({action.role}):{" "}
                  {action.narrative}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="aa-link-group">
          <h4>What the party was told</h4>
          {context.toldTheParty.length === 0 ? (
            <p className="aa-guidance">Nothing had been published to any audience by this sequence.</p>
          ) : (
            <ul>
              {context.toldTheParty.map((told) => (
                <li key={told.broadcastId + String(told.seq)}>
                  <span className="aa-seqref">{told.seq}</span> — {told.broadcastId} ({told.status})
                </li>
              ))}
            </ul>
          )}
          <p className="aa-guidance">{context.reachabilityCaveat}</p>
        </div>

        <div className="aa-link-group">
          <h4>Evidence</h4>
          <ul>
            {claim.evidence.map((item) => (
              <li key={item.id}>
                {item.seq === null ? (
                  <span className="aa-late">no sequence</span>
                ) : (
                  <span className="aa-seqref">{item.seq}</span>
                )}{" "}
                — {item.label}: {item.detail}
              </li>
            ))}
          </ul>
        </div>

        <div className="aa-link-group">
          <h4>Status history</h4>
          <ul>
            {claim.history.map((entry) => (
              <li key={String(entry.seq)}>
                <span className="aa-seqref">{entry.seq}</span> — {CLAIM_STATUS_LABEL[entry.status]} ·{" "}
                {entry.actor}: {entry.note}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  );
}

export function ClaimsRegisterView({ launchId }: { launchId: string }): ReactElement {
  const source = useMemo(() => createFallbackSource(createHttpSource(), createFixtureSource()), []);
  const [resolved, setResolved] = useState<readonly ResolvedClaim[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState<SnapshotOrigin>("api");
  const [commandMessage, setCommandMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const envelopes = await Promise.all(
          DEMO_CLAIMS.map((claim) =>
            source.asOf({ launchId, audience: "auditor", seq: claim.openedAtSeq }),
          ),
        );
        if (cancelled) return;
        const rows: ResolvedClaim[] = [];
        for (let i = 0; i < DEMO_CLAIMS.length; i += 1) {
          const envelope = envelopes[i];
          if (envelope.snapshot.kind !== "console") continue;
          rows.push({
            claim: DEMO_CLAIMS[i],
            context: resolveClaimContext(DEMO_CLAIMS[i], envelope.snapshot.state),
          });
        }
        setOrigin(envelopes.length > 0 ? envelopes[0].origin : "api");
        setResolved(rows);
        setStatus("ready");
      } catch (e) {
        if (cancelled) return;
        setStatus("error");
        setError(e instanceof Error ? e.message : "The projection could not be read.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source, launchId]);

  const onDemoUpdate = useCallback(async () => {
    const claim = DEMO_CLAIMS[0];
    const result = await submitCommand(
      updateClaimCommand(
        launchId,
        claim.id,
        "referred_to_brand",
        "Bundle re-sent to the brand with the withdrawal record attached.",
      ),
    );
    setCommandMessage(
      result.ok
        ? "UpdateClaim accepted, recorded through sequence " +
            String(result.throughSeq) +
            (result.replayed ? " (idempotent replay)." : ".")
        : "Not written. " + result.error.message,
    );
  }, [launchId]);

  return (
    <main className="aa">
      <div className="aa-wrap">
        <header className="aa-head">
          <p className="aa-kicker">After the launch — the proof</p>
          <h1>Claims register</h1>
          <p>
            A complaint, an injury, a denied purchase, a lost position or a refund request, each
            linked to the credential the party held, the policy version that governed them, the
            incident they were caught in, what staff did, and what they were told. Resolved against
            the projection as of the sequence the claim was opened at, not against the end of the
            stream.
          </p>
          <AfterActionNav launchId={launchId} current="claims" />
        </header>

        <div className="aa-banner stop">
          <strong>This is not insurance claims processing.</strong> Nothing here adjudicates
          liability, values a loss, calculates a settlement or forms a view on whether a claim should
          succeed. Stanchion is not an insurer, a broker or a loss adjuster. The register assembles
          the evidence that already exists in the operational record and tracks where the bundle
          went. Everything after that happens somewhere else, between people.
        </div>

        <OriginBanner origin={origin} />

        {status === "loading" ? (
          <div className="aa-skeleton">Resolving each claim against its own basis sequence…</div>
        ) : null}

        {status === "error" && error !== null ? <LoadError message={error} /> : null}

        {status === "ready" ? (
          <>
            <div className="aa-actions aa-noprint">
              <button
                type="button"
                className="aa-btn"
                onClick={() => {
                  void onDemoUpdate();
                }}
              >
                Write a status update through the command endpoint
              </button>
            </div>
            {commandMessage ? <div className="aa-banner warn">{commandMessage}</div> : null}

            <div className="aa-claims">
              {resolved.map((row) => (
                <ClaimCard key={row.claim.id} resolved={row} />
              ))}
            </div>
          </>
        ) : null}

        <AfterActionSurfaceNote
          heading="How a claim is resolved here"
          points={[
            "Each claim names the recorded sequence it was opened at. The register reads the projection as of that sequence, so the policy version, the ledger position and the cutoff are the ones that actually governed the party.",
            "Ledger position is stated in the ledger's own vocabulary. Inside the contiguous firm frontier, at risk, beyond the cutoff and forecast-only are four different answers, and collapsing them into 'was promised' is the failure this product exists to prevent.",
            "A broadcast listed under 'what the party was told' is evidence that a message was sent or announced. It is never evidence that this particular party received it, and the caveat on each claim says so.",
            "Status is durable and append-only. A claim that closes and reopens keeps both entries with the actor and the sequence, because the sequence of positions taken is itself the thing an insurer asks about.",
          ]}
        />
      </div>
    </main>
  );
}
