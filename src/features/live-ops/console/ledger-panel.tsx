"use client";

/**
 * The promise ledger panel. The most important thing on the screen.
 *
 * Three frontiers, drawn three different ways, never added together:
 *
 *  - the FORECAST is an estimate with a range, assumptions and an observation
 *    age. Nobody is owed service because they fall inside it.
 *  - the CONTIGUOUS FIRM frontier is the last position where every preceding
 *    active party is physically backed. It is the only promise.
 *  - FIRM EXCEPTIONS are approved overrides that do not extend that frontier.
 *
 * Collapsing these into one "serviceable through N" is the failure the product
 * exists to prevent, so the layout makes collapsing them impossible.
 */
import type { InventoryProjection, PromiseLedgerProjection } from "../../../contracts/projections";
import { isMeasured } from "../../../kernel/ports/provenance";
import { formatAge, ProvenanceChip } from "../components/chrome";

function CodeList({ codes, empty }: { codes: readonly string[]; empty: string }) {
  if (codes.length === 0) return <p className="lo-empty">{empty}</p>;
  return (
    <div className="lo-codes">
      {codes.map((code) => (
        <span className="lo-code" key={code}>
          {code}
        </span>
      ))}
    </div>
  );
}

export function LedgerPanel({
  ledger,
  inventory,
  throughSeq,
}: {
  ledger: PromiseLedgerProjection;
  inventory: InventoryProjection;
  throughSeq: number;
}) {
  const forecast = ledger.forecast;
  const hasForecast =
    forecast.lowThrough !== null || forecast.centralThrough !== null || forecast.highThrough !== null;

  const forecastRange =
    forecast.lowThrough !== null && forecast.highThrough !== null
      ? forecast.lowThrough + " – " + forecast.highThrough
      : forecast.centralThrough !== null
        ? forecast.centralThrough
        : null;

  return (
    <section className="lo-panel lo-col-12" id="ledger">
      <header>
        <h2>Promise ledger</h2>
        <span className="lo-sub">computed at seq {throughSeq}</span>
      </header>
      <div className="lo-panel-body">
        {ledger.inventoryUncertain ? (
          <div className="lo-freeze" role="alert">
            <h4>Frozen — inventory uncertain</h4>
            <p>
              <b>No new firm promises may be issued.</b> Existing promises are untouched: a freeze
              withholds new commitments, it never revokes one that has already been made.
            </p>
            {inventory.uncertaintyReasons.length > 0 ? (
              <ul>
                {inventory.uncertaintyReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            ) : (
              <p className="lo-note">The projection did not name a reason for the freeze.</p>
            )}
            <p className="lo-note">
              Count age {formatAge(inventory.countAgeSec)}. A count older than 60 minutes, an
              unresolved offline outbox, conflicting device transitions, an unresolved physical
              discrepancy, or reserved stock that can no longer be matched each freeze new promises
              on their own.
            </p>
          </div>
        ) : null}

        {ledger.unresolvedOrder ? (
          <div className="lo-freeze" role="alert">
            <h4>Frozen — queue order unresolved</h4>
            <p>
              Offline issuance or a lane merge has not reconciled, so there is no defensible queue
              frontier. Offline-issued positions stay <b>provisional</b> and receive no
              position-based firm promise until reconciliation completes. Unique ids do not
              establish fair order.
            </p>
          </div>
        ) : null}

        <div className="lo-frontiers">
          <article className="lo-frontier is-forecast">
            <h3>
              Forecast through <ProvenanceChip tag="ESTIMATE" />
            </h3>
            <div className={"lo-value" + (hasForecast ? "" : " is-absent")}>
              {forecastRange ?? "not forecastable"}
            </div>
            <dl>
              <dt>central</dt>
              <dd>{forecast.centralThrough ?? "—"}</dd>
              <dt>method</dt>
              <dd>{forecast.throughputMethod !== "" ? forecast.throughputMethod : "unstated"}</dd>
              <dt>basis</dt>
              <dd>seq {forecast.basisSeq}</dd>
              <dt>obs age</dt>
              <dd>{formatAge(forecast.observationAgeSec)}</dd>
            </dl>
            <p className="lo-note">
              An estimate that this part of the queue is <i>likely</i> to be served. It is not a
              promise, not an eligibility decision, and nobody is owed service because they appear
              inside the range.
            </p>
          </article>

          <article className="lo-frontier is-firm">
            <h3>
              Contiguous firm through <ProvenanceChip tag="DERIVED" />
            </h3>
            <div className={"lo-value" + (ledger.contiguousFirmThrough === null ? " is-absent" : "")}>
              {ledger.contiguousFirmThrough ?? "no firm frontier"}
            </div>
            <p className="lo-note">
              The greatest queue anchor for which <b>every</b> preceding active party holds a
              currently firm, physically-backed reservation and throughput coverage. This is the
              only line on this panel that is a commitment.
            </p>
            <dl>
              <dt>buffer</dt>
              <dd>
                {isMeasured(ledger.safetyBuffer)
                  ? String(ledger.safetyBuffer.value) + " units"
                  : "unavailable"}
              </dd>
              <dt>tier</dt>
              <dd>{bufferTier(inventory.countAgeSec)}</dd>
            </dl>
            {isMeasured(ledger.safetyBuffer) ? (
              <p className="lo-note">
                <ProvenanceChip tag={ledger.safetyBuffer.provenance} />{" "}
                {ledger.safetyBuffer.formula ??
                  "Buffer is withheld from free inventory backing NEW commitments only. It never revokes an existing promise."}
              </p>
            ) : null}
          </article>

          <article className="lo-frontier is-exception">
            <h3>Firm exceptions</h3>
            <div className={"lo-value" + (ledger.firmExceptions.length === 0 ? " is-absent" : "")}>
              {ledger.firmExceptions.length === 0
                ? "none"
                : String(ledger.firmExceptions.length) + " approved"}
            </div>
            <CodeList codes={ledger.firmExceptions} empty="No override promises issued." />
            <p className="lo-note">
              Parties promised later by approved override. They hold real commitments and they{" "}
              <b>do not extend the contiguous frontier</b>. Listing them here rather than folding
              them in is the whole point.
            </p>
          </article>

          <article className="lo-frontier is-risk">
            <h3>At risk</h3>
            <div className={"lo-value" + (ledger.atRiskCount === 0 ? " is-absent" : "")}>
              {ledger.atRiskCount === 0 ? "none" : String(ledger.atRiskCount)}
            </div>
            <CodeList
              codes={ledger.atRisk}
              empty="No issued commitment currently has impaired backing."
            />
            <p className="lo-note">
              Issued commitments whose backing has been impaired. The projection changes; the
              original <code>PromiseIssued</code> event is never rewritten or deleted. On restoration
              these are re-backed <b>before</b> any new promise is allocated.
            </p>
          </article>
        </div>

        <div className="lo-row">
          <div className="lo-fig">
            <dt>Cutoff through</dt>
            <dd className={ledger.cutoffThrough === null ? "is-absent is-small" : "is-small"}>
              {ledger.cutoffThrough ?? "no cutoff approved"}
            </dd>
            <div className="lo-fig-meta">
              {ledger.cutoffThrough === null
                ? "Service has not been cut."
                : "Approved by " +
                  (ledger.cutoffApprovedBy ?? "unrecorded actor") +
                  " under " +
                  (ledger.cutoffAuthority ?? "unrecorded authority") +
                  "."}
            </div>
            <div className="lo-fig-meta">
              A cutoff records a decision about future service. It does not rewrite promises already
              issued.
            </div>
          </div>
          <div className="lo-fig">
            <dt>Freeze state</dt>
            <dd className="is-small">
              {ledger.inventoryUncertain || ledger.unresolvedOrder ? "FROZEN" : "issuing"}
            </dd>
            <div className="lo-fig-meta">
              inventory_uncertain {String(ledger.inventoryUncertain)} · unresolved_order{" "}
              {String(ledger.unresolvedOrder)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function bufferTier(countAgeSec: number | null): string {
  if (countAgeSec === null) return "unknown count age";
  if (countAgeSec <= 15 * 60) return "≤15 min tier";
  if (countAgeSec <= 60 * 60) return "15–60 min tier";
  return ">60 min — freeze";
}
