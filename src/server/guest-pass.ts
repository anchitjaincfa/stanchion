/**
 * The public guest pass projection. CONFIRMED #8.
 *
 * `GET /api/pass/{code}` is the one endpoint in this product with no session
 * and no audience class: anyone holding a display code can ask it "where do
 * I stand". That makes it the most heavily redacted read path in the
 * codebase -- server-redacted to the bone, per the must-never-promise list in
 * docs/PROMISE-LEDGER.md:
 *
 *   - a POSITION BAND, never an exact position
 *   - one of the seven guest-facing STATEs -- an explicit
 *     `GuestPassStateChanged` always wins over anything derived here, because
 *     that is how a human corrects a pass the derivation gets wrong (lost,
 *     replaced, quarantined) without the system pretending it is never wrong
 *   - the governing POLICY VERSION
 *   - a headline/detail sentence this module owns outright -- never an
 *     operator note, a broadcast body or a staff script line
 *   - a wait RANGE built only from an OBSERVED historical spread, never a
 *     personal ETA, and only while the outcome is still open
 *
 * No credential secret, no contact field and no operator figure is read by
 * this module in the first place: it is handed the already-computed
 * `ProjectorState` and the operator `ConsoleProjection`'s ledger, and
 * produces a `GuestPassProjection` field by field. Nothing wider ever
 * touches the return value.
 */
import type { GuestPassState } from "../contracts/events";
import type { ConsoleProjection, GuestPassProjection } from "../contracts/projections";
import { isMeasured, measured, unavailable, type Metric } from "../kernel/ports/provenance";
import type { CredentialRecord, ProjectorState } from "./projector-core";

/** Coarse enough that no arithmetic on it recovers an exact position. */
const POSITION_BAND_SIZE = 50;

export function positionBand(rank: number): string {
  const lo = Math.floor((rank - 1) / POSITION_BAND_SIZE) * POSITION_BAND_SIZE + 1;
  const hi = lo + POSITION_BAND_SIZE - 1;
  return lo + "-" + hi;
}

/** Every credential, ordered by issuance -- the order the queue was formed in. */
function rankedCredentials(state: ProjectorState): readonly CredentialRecord[] {
  return state.credentials.slice().sort((a, b) => a.issuedAtSeq - b.issuedAtSeq);
}

function rankOf(ordered: readonly CredentialRecord[], code: string | null): number | null {
  if (code === null) return null;
  const index = ordered.findIndex((c) => c.code === code);
  return index === -1 ? null : index + 1;
}

/**
 * The guest-facing state, derived only when no explicit `GuestPassStateChanged`
 * has been recorded for this code.
 */
export function derivePassState(
  record: CredentialRecord,
  ledger: ConsoleProjection["ledger"],
  hasFirmPromise: boolean,
  rank: number | null,
  cutoffRank: number | null,
  forecastRank: number | null,
): GuestPassState {
  if (record.guestPass !== null) return record.guestPass;

  if (record.state === "redeemed" || record.credentialState === "redeemed") return "redeemed";
  if (record.state === "admitted") return "admitted";

  if (rank !== null && cutoffRank !== null && rank > cutoffRank) return "cutoff_ineligible";
  if (ledger.atRisk.includes(record.code)) return "at_risk";
  if (hasFirmPromise) return "waiting_firm_promise";
  if (rank !== null && forecastRank !== null && rank <= forecastRank) return "waiting_forecast_only";

  // Covers "unlocated" (active, per the ledger's own rule: inactivity alone
  // is not departure) and any terminal state (void, expired, confirmed_left)
  // that was never given an explicit GuestPassStateChanged. None of those
  // warrant a positive claim of a reservation, a forecast or a cutoff, so the
  // honest answer is "we cannot say".
  return "waiting_no_promise";
}

interface PassCopy {
  readonly headline: string;
  readonly detail: (policyVersion: number) => string;
  /** A wait range is meaningless once the outcome is settled. */
  readonly showWait: boolean;
}

const PASS_COPY: Readonly<Record<GuestPassState, PassCopy>> = {
  waiting_forecast_only: {
    headline: "You are in line.",
    detail: (v) =>
      "Our current estimate under policy version " +
      v +
      " is that this part of the line is likely to be served. That is an estimate, not a reservation, and nothing has been set aside for you yet.",
    showWait: true,
  },
  waiting_firm_promise: {
    headline: "An item is reserved for you.",
    detail: (v) =>
      "Inventory has been physically set aside for you under policy version " +
      v +
      ". This is a commitment to an item under that policy, not to a particular time.",
    showWait: true,
  },
  waiting_no_promise: {
    headline: "You are in line.",
    detail: () =>
      "We cannot currently give you a reliable estimate for this position. Nothing has been promised to you yet, and we would rather say that than guess.",
    showWait: true,
  },
  at_risk: {
    headline: "Your reservation is at risk.",
    detail: (v) =>
      "Stock behind your reservation under policy version " +
      v +
      " has changed. It has not been cancelled, but we can no longer say it is fully backed. Please speak to a crew member.",
    showWait: true,
  },
  cutoff_ineligible: {
    headline: "We will not be able to serve you today.",
    detail: (v) =>
      "A cutoff has been approved under policy version " +
      v +
      " and this position falls after it. This is a decision, not a queue update, and it will not reverse today.",
    showWait: false,
  },
  admitted: {
    headline: "You are through the door.",
    detail: () => "Anything reserved for you is held for collection inside.",
    showWait: false,
  },
  redeemed: {
    headline: "This pass has been collected.",
    detail: () => "There is nothing further outstanding against this pass.",
    showWait: false,
  },
};

/**
 * A wait RANGE, never an exact figure -- built only from the OBSERVED spread
 * of wait times already sampled for other parties today. It is explicitly
 * not a personal prediction: the caveat says so, and the metric is
 * `unavailable` rather than a fabricated number when nothing has been sampled.
 */
function waitRangeFrom(
  waitMinutes: ConsoleProjection["waitMinutes"],
): Metric<{ low: number; high: number }> {
  if (!isMeasured(waitMinutes)) {
    return unavailable("not_measured", "No wait samples have been recorded for this launch yet.");
  }
  return measured(
    { low: waitMinutes.value.min, high: waitMinutes.value.p90 },
    "OBSERVED",
    {
      inputSeqs: waitMinutes.inputSeqs,
      observationAgeSec: waitMinutes.observationAgeSec,
      caveat:
        "The spread of wait times sampled for other parties today. Not a personal prediction for this pass, and never an exact figure.",
    },
  );
}

export interface GuestPassContext {
  readonly state: ProjectorState;
  readonly console: ConsoleProjection;
}

/**
 * `null` means the code is not a credential this launch has ever issued.
 * The route answers that identically to a malformed code -- a generic 404 --
 * so a caller cannot use the response to learn the display-code format.
 */
export function buildGuestPassProjection(ctx: GuestPassContext, code: string): GuestPassProjection | null {
  const ordered = rankedCredentials(ctx.state);
  const record = ordered.find((c) => c.code === code) ?? null;
  if (record === null) return null;

  const rank = rankOf(ordered, code);
  const cutoffRank = rankOf(ordered, ctx.console.ledger.cutoffThrough);
  const forecastRank = rankOf(ordered, ctx.console.ledger.forecast.centralThrough);
  const hasFirmPromise = ctx.state.promises.some((p) => p.credentialCode === code);

  const state = derivePassState(record, ctx.console.ledger, hasFirmPromise, rank, cutoffRank, forecastRank);
  const copy = PASS_COPY[state];

  return {
    credentialCode: record.code,
    state,
    positionBand: rank === null ? "" : positionBand(rank),
    policyVersion: ctx.console.policyVersion,
    headline: copy.headline,
    detail: copy.detail(ctx.console.policyVersion),
    waitRangeMin: copy.showWait ? waitRangeFrom(ctx.console.waitMinutes) : null,
  };
}
