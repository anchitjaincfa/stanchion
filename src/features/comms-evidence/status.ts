/**
 * The dispatch status vocabulary, and the only words the product is allowed to
 * use about it.
 *
 * Rule 7 of AGENTS.md is the reason this file exists as a module rather than as
 * strings scattered through JSX. A mock adapter accepting a message is not
 * evidence that a person received it. The moment "accepted" is rendered as
 * "delivered" anywhere on any surface, the launch report becomes a document that
 * asserts something nobody observed, and the agency's proof is worthless.
 *
 * The vocabulary is closed. It is exactly `DispatchStatus` from the frozen
 * contract, and every rendering of a status goes through this table.
 */
import type { DispatchStatus } from "../../contracts/events";

/**
 * Tone maps a status onto the frozen state colours. `accepted_delivery_unverified`
 * is deliberately NOT the "good" colour: an adapter acceptance sits in the same
 * epistemic class as a forecast, so it wears the forecast colour.
 */
export type EvidenceTone = "neutral" | "pending" | "unverified" | "bad" | "observed";

/** What a status actually proves. Ordered from weakest to strongest. */
export type EvidenceStrength =
  | "none"
  | "attempt_made"
  | "adapter_acceptance"
  | "announcement_observed"
  | "human_acknowledgement";

export interface DispatchStatusCopy {
  readonly status: DispatchStatus;
  /** The exact string rendered to a human. */
  readonly label: string;
  /** One sentence saying what this does and does not prove. */
  readonly meaning: string;
  readonly tone: EvidenceTone;
  readonly evidence: EvidenceStrength;
  /** True when the record shows an attempt that did not succeed. */
  readonly isFailure: boolean;
}

export const DISPATCH_STATUS_COPY: Readonly<Record<DispatchStatus, DispatchStatusCopy>> = {
  drafted: {
    status: "drafted",
    label: "drafted",
    meaning: "Composed but not approved. Nobody has been told anything.",
    tone: "neutral",
    evidence: "none",
    isFailure: false,
  },
  approved: {
    status: "approved",
    label: "approved",
    meaning:
      "An approver signed off on the wording and the audience snapshot. No send has been attempted.",
    tone: "pending",
    evidence: "none",
    isFailure: false,
  },
  attempted: {
    status: "attempted",
    label: "attempted",
    meaning: "A send was attempted. The adapter has not returned an outcome.",
    tone: "pending",
    evidence: "attempt_made",
    isFailure: false,
  },
  accepted_delivery_unverified: {
    status: "accepted_delivery_unverified",
    label: "accepted — delivery unverified",
    meaning:
      "The adapter accepted the message for sending. That is all it proves. No handset, inbox or person has been observed receiving it.",
    tone: "unverified",
    evidence: "adapter_acceptance",
    isFailure: false,
  },
  failed: {
    status: "failed",
    label: "failed",
    meaning:
      "The attempt did not succeed. This record is permanent and stays visible even after a later announcement works.",
    tone: "bad",
    evidence: "attempt_made",
    isFailure: true,
  },
  acknowledged: {
    status: "acknowledged",
    label: "acknowledged by a person",
    meaning: "A named person confirmed back that they have the message. The strongest evidence available.",
    tone: "observed",
    evidence: "human_acknowledgement",
    isFailure: false,
  },
  announced_manually: {
    status: "announced_manually",
    label: "announced manually",
    meaning:
      "A named crew member announced this out loud in a named zone and someone observed it. It proves the announcement happened, not who heard it.",
    tone: "observed",
    evidence: "announcement_observed",
    isFailure: false,
  },
};

/** Presentation order for legends and filters. Not an ordering of the ledger. */
export const DISPATCH_STATUS_ORDER: readonly DispatchStatus[] = [
  "drafted",
  "approved",
  "attempted",
  "accepted_delivery_unverified",
  "failed",
  "acknowledged",
  "announced_manually",
];

export function dispatchStatusCopy(status: DispatchStatus): DispatchStatusCopy {
  return DISPATCH_STATUS_COPY[status];
}

export function dispatchStatusLabel(status: DispatchStatus): string {
  return DISPATCH_STATUS_COPY[status].label;
}

export function dispatchStatusMeaning(status: DispatchStatus): string {
  return DISPATCH_STATUS_COPY[status].meaning;
}

export function dispatchStatusTone(status: DispatchStatus): EvidenceTone {
  return DISPATCH_STATUS_COPY[status].tone;
}

/**
 * Phrases that assert a message reached somebody. None of them may appear in
 * this workstream's rendered output, because nothing in the system can observe
 * receipt except an explicit human acknowledgement.
 *
 * Note that "delivery unverified" deliberately does not match: it is a denial of
 * delivery, not a claim of it.
 */
export const DELIVERY_CLAIM_PATTERN =
  /(delivered|delivery confirmed|confirmed delivery|successfully sent|sent successfully|message received|receipt confirmed|reached everyone|everyone was told|everybody was told|guaranteed receipt)/i;

export function containsDeliveryClaim(text: string): boolean {
  return DELIVERY_CLAIM_PATTERN.test(text);
}

/**
 * A guard for anything about to be rendered as a status. Returns the text
 * unchanged, or throws in development if a delivery claim slipped in. Used by
 * the view builders so a bad string cannot reach a screen unnoticed.
 */
export function assertNoDeliveryClaim(text: string, where: string): string {
  if (containsDeliveryClaim(text)) {
    throw new Error(
      "comms-evidence: refused to render a delivery claim at " + where + ": " + JSON.stringify(text),
    );
  }
  return text;
}
