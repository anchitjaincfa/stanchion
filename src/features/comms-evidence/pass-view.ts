/**
 * The guest pass.
 *
 * This is the back of the line. Everything else in this product is machinery
 * for producing the four or five sentences on this page, and when a cutoff
 * lands this is where a person standing on a pavement in the cold finds out
 * they will not be served today.
 *
 * The copy rules, in order of importance:
 *
 *   1. Never imply service that is not backed. A forecast is not a promise, and
 *      the page says which one it is holding, in words, every time.
 *   2. Never an exact wait. A range, or nothing. An exact figure reads as an
 *      appointment and the ledger's must-never-promise list forbids it.
 *   3. When the answer is no, say no in the first line. Burying it under
 *      "thanks for your patience" wastes the time of someone who could still
 *      make other plans, which is the only thing left that we can give them.
 *   4. Always say what they can do next, even when the answer is no.
 *
 * The server owns `headline` and `detail` — they are policy-versioned text and
 * they render first, unchanged. What this module adds is the constant part: the
 * meaning of the state and what to do about it.
 */
import type { GuestPassState } from "../../contracts/events";
import type { GuestPassProjection } from "../../contracts/projections";
import type { MetricDisplay } from "./metric";
import { displaySpan } from "./metric";

export type PassTone = "firm" | "forecast" | "at-risk" | "ended" | "done";

/** What the pass is actually holding. The distinction the whole product exists for. */
export type PromiseKind = "commitment" | "forecast" | "none" | "closed";

export interface PassStateCopy {
  readonly state: GuestPassState;
  /** The status word shown in the banner. */
  readonly statusLabel: string;
  readonly promiseKind: PromiseKind;
  /** One sentence: what this status is, and what it is not. */
  readonly meaning: string;
  readonly nextSteps: readonly string[];
  readonly tone: PassTone;
  /** A wait range is meaningless once the outcome is settled. */
  readonly showWaitRange: boolean;
}

export const PASS_STATE_COPY: Readonly<Record<GuestPassState, PassStateCopy>> = {
  waiting_forecast_only: {
    state: "waiting_forecast_only",
    statusLabel: "In line — nothing reserved yet",
    promiseKind: "forecast",
    meaning:
      "Our current estimate is that this part of the line will be served. That is an estimate, not a reservation. Nothing has been set aside for you yet, and the estimate can change if stock or the rate of service changes.",
    nextSteps: [
      "Stay in line and keep this page open. It updates on its own.",
      "Check the range below before you decide how long to wait.",
      "If the status changes, this page changes with it. Nobody has to find you to tell you.",
    ],
    tone: "forecast",
    showWaitRange: true,
  },
  waiting_firm_promise: {
    state: "waiting_firm_promise",
    statusLabel: "Reserved for you",
    promiseKind: "commitment",
    meaning:
      "An item has been physically set aside for you and the crew has the capacity to serve you. This is a commitment, not an estimate. It is a commitment to an item under the policy below, not to a particular time.",
    nextSteps: [
      "Stay in line. Your reservation is held against your position, and leaving the line can end it.",
      "Have this page ready when you reach the front.",
      "If anything changes on our side, it will show here before you get to the door.",
    ],
    tone: "firm",
    showWaitRange: true,
  },
  waiting_no_promise: {
    state: "waiting_no_promise",
    statusLabel: "In line — we cannot say yet",
    promiseKind: "none",
    meaning:
      "You are in the queue, but we are not able to say whether you will be served. Nothing is reserved for you and we do not currently have a reliable enough picture of stock or service rate to give you an honest estimate.",
    nextSteps: [
      "You are welcome to wait, but please make your decision knowing we have not promised you anything.",
      "This page will change the moment we can say more.",
      "Ask any crew member in a marked vest if you want the position explained.",
    ],
    tone: "forecast",
    showWaitRange: true,
  },
  at_risk: {
    state: "at_risk",
    statusLabel: "Your reservation is at risk",
    promiseKind: "commitment",
    meaning:
      "Something has changed with the stock behind your reservation. Your reservation has not been cancelled and it has not been taken away from you, but we can no longer say it is fully backed. We would rather tell you now than let you find out at the door.",
    nextSteps: [
      "Please speak to a crew member in a marked vest. They have the same information as this page.",
      "Do not leave the line on the strength of this message alone — the position may still be recoverable.",
      "This page will be updated as soon as the position is resolved either way.",
    ],
    tone: "at-risk",
    showWaitRange: true,
  },
  cutoff_ineligible: {
    state: "cutoff_ineligible",
    statusLabel: "We will not be able to serve you today",
    promiseKind: "closed",
    meaning:
      "A cutoff has been approved and your position is past it. This is a decision, not a queue update, and it will not reverse later in the day. We are sorry. You waited on the strength of what we told you, and this is the earliest point at which we could tell you honestly.",
    nextSteps: [
      "You do not need to keep waiting. Nothing further will be released to this part of the line today.",
      "If you were told something different earlier, that is on us, and a crew member can record it as a complaint on the spot.",
      "Keep this page. It shows the policy version and the position the cutoff was set at, which is the record of what you were told.",
    ],
    tone: "ended",
    showWaitRange: false,
  },
  admitted: {
    state: "admitted",
    statusLabel: "You are through the door",
    promiseKind: "commitment",
    meaning:
      "You have been admitted. Anything reserved for you is held inside under the policy below.",
    nextSteps: [
      "Follow the crew's directions inside.",
      "Keep this page open until you have collected.",
    ],
    tone: "firm",
    showWaitRange: false,
  },
  redeemed: {
    state: "redeemed",
    statusLabel: "Collected",
    promiseKind: "closed",
    meaning: "This pass has been used. There is nothing further outstanding against it.",
    nextSteps: [
      "Nothing further is needed here.",
      "If something went wrong, a crew member can open a claim against this pass code.",
    ],
    tone: "done",
    showWaitRange: false,
  },
};

/** The exact promise-kind sentence shown next to the status. */
export const PROMISE_KIND_COPY: Readonly<Record<PromiseKind, string>> = {
  commitment: "This is a commitment.",
  forecast: "This is an estimate, not a promise.",
  none: "Nothing has been promised to you.",
  closed: "This is settled and will not change today.",
};

export const NO_WAIT_RANGE_TEXT =
  "We cannot give you an honest range right now. We would rather say that than invent one.";

export const WAIT_RANGE_CAVEAT =
  "A range, not an appointment. We do not give exact times because we cannot keep them.";

export interface PassView {
  readonly credentialCode: string;
  readonly state: GuestPassState;
  readonly copy: PassStateCopy;
  readonly promiseSentence: string;
  /** Server-authored, policy-versioned. Rendered first and unchanged. */
  readonly headline: string;
  readonly detail: string;
  readonly positionBand: string;
  readonly policyVersion: number;
  readonly waitRange: MetricDisplay | null;
  readonly waitCaveat: string | null;
}

export function buildPassView(projection: GuestPassProjection): PassView {
  const copy = PASS_STATE_COPY[projection.state];
  const waitRange = copy.showWaitRange
    ? displaySpan(projection.waitRangeMin, "minutes")
    : null;
  return {
    credentialCode: projection.credentialCode,
    state: projection.state,
    copy,
    promiseSentence: PROMISE_KIND_COPY[copy.promiseKind],
    headline: projection.headline,
    detail: projection.detail,
    positionBand: projection.positionBand,
    policyVersion: projection.policyVersion,
    waitRange,
    waitCaveat: waitRange !== null && waitRange.available ? WAIT_RANGE_CAVEAT : null,
  };
}

/**
 * The pass shows a band, never a number, because an exact position invites the
 * arithmetic that turns "you are 312th" into "so I will be served".
 */
export function positionBandLabel(band: string): string {
  return band.trim() === "" ? "not published for this pass" : band;
}
