/**
 * The broadcast evidence view model.
 *
 * Everything the comms surface renders is computed here, as pure functions over
 * the projection, so that the honesty rules are testable without a DOM. A
 * component that formats a status itself is a component that can drift; there
 * is nothing to format in the JSX because the strings arrive already decided.
 *
 * Two invariants live here and are asserted in tests:
 *
 *   - An attempt is never replaced. `attempts` is append-only evidence ordered
 *     by RECORDED SEQUENCE, and a failure stays in the list forever, including
 *     after a later manual announcement succeeds.
 *   - `deliveryConfirmed` is a `Metric`, so when receipt cannot be confirmed the
 *     counter reads "unavailable" and never "0".
 */
import type { CommsProjection } from "../../contracts/projections";
import type { DispatchStatus } from "../../contracts/events";
import type { AudienceSnapshot } from "./audience";
import { describeAudience } from "./audience";
import type { MetricDisplay } from "./metric";
import { displayCount, displayRecordCount } from "./metric";
import type { EvidenceStrength, EvidenceTone } from "./status";
import { assertNoDeliveryClaim, dispatchStatusCopy } from "./status";

export interface AttemptRow {
  readonly seq: number;
  readonly status: DispatchStatus;
  readonly label: string;
  readonly meaning: string;
  readonly tone: EvidenceTone;
  readonly detail: string;
  readonly isFailure: boolean;
}

export interface BroadcastRow {
  readonly id: string;
  readonly body: string;
  readonly audienceRaw: string;
  readonly audienceLabel: string;
  readonly audienceNote: string;
  readonly audienceSnapshot: AudienceSnapshot | null;
  /** The server-derived approver. Authoritative; the console-entered name is not. */
  readonly approvedBy: string | null;
  readonly approverNote: string | null;
  readonly status: DispatchStatus;
  readonly statusLabel: string;
  readonly statusMeaning: string;
  readonly tone: EvidenceTone;
  readonly adapter: string | null;
  /** Append-only, ordered by recorded sequence. Never mutated, never pruned. */
  readonly attempts: readonly AttemptRow[];
  readonly failedAttemptCount: number;
  /** Permanent. Stays true after a later manual announcement. */
  readonly hasFailedAttempt: boolean;
  readonly manualAnnouncementLogged: boolean;
  readonly needsManualAnnouncement: boolean;
  readonly evidence: EvidenceStrength;
  /** The single sentence the row leads with about what is actually proven. */
  readonly evidenceSummary: string;
  readonly canDispatch: boolean;
}

export interface CommsCounterRow {
  readonly key: string;
  readonly label: string;
  readonly display: MetricDisplay;
  readonly explanation: string;
}

export interface CommsView {
  readonly broadcasts: readonly BroadcastRow[];
  readonly counters: readonly CommsCounterRow[];
  readonly unannouncedFailures: readonly BroadcastRow[];
}

const EVIDENCE_SUMMARY: Readonly<Record<EvidenceStrength, string>> = {
  none: "Nobody has been told anything yet.",
  attempt_made: "An attempt is on record. Nothing about receipt is known.",
  adapter_acceptance:
    "An adapter accepted the message. No person has been observed receiving it.",
  announcement_observed:
    "A crew member announced this in a zone and it was observed. Who heard it is unknown.",
  human_acknowledgement: "A named person confirmed they have this message.",
};

/** Ordering is by recorded sequence, never by any wall-clock field. */
export function orderAttempts(
  attempts: CommsProjection["broadcasts"][number]["attempts"],
): readonly CommsProjection["broadcasts"][number]["attempts"][number][] {
  return [...attempts].sort((a, b) => a.seq - b.seq);
}

function buildAttemptRow(
  attempt: CommsProjection["broadcasts"][number]["attempts"][number],
): AttemptRow {
  const copy = dispatchStatusCopy(attempt.status);
  return {
    seq: attempt.seq,
    status: attempt.status,
    label: assertNoDeliveryClaim(copy.label, "attempt label"),
    meaning: assertNoDeliveryClaim(copy.meaning, "attempt meaning"),
    tone: copy.tone,
    detail: attempt.detail,
    isFailure: copy.isFailure,
  };
}

/** Strongest evidence anywhere in the record. Never lowered by a later attempt. */
function strongestEvidence(rows: readonly AttemptRow[], current: DispatchStatus): EvidenceStrength {
  const rank: Readonly<Record<EvidenceStrength, number>> = {
    none: 0,
    attempt_made: 1,
    adapter_acceptance: 2,
    announcement_observed: 3,
    human_acknowledgement: 4,
  };
  let best: EvidenceStrength = dispatchStatusCopy(current).evidence;
  for (const row of rows) {
    const candidate = dispatchStatusCopy(row.status).evidence;
    if (rank[candidate] > rank[best]) best = candidate;
  }
  return best;
}

export function buildBroadcastRow(
  broadcast: CommsProjection["broadcasts"][number],
  consoleApprover?: string,
): BroadcastRow {
  const attempts = orderAttempts(broadcast.attempts).map(buildAttemptRow);
  const audience = describeAudience(broadcast.audience);
  const copy = dispatchStatusCopy(broadcast.status);

  let failedAttemptCount = 0;
  let manualAnnouncementLogged = broadcast.status === "announced_manually";
  for (const row of attempts) {
    if (row.status === "failed") failedAttemptCount += 1;
    if (row.status === "announced_manually") manualAnnouncementLogged = true;
  }
  const hasFailedAttempt = failedAttemptCount > 0 || broadcast.status === "failed";

  const stated = consoleApprover ?? audience.snapshot?.capturedBy ?? "";
  let approverNote: string | null = null;
  if (broadcast.approvedBy === null && broadcast.status !== "drafted") {
    approverNote = "No approver recorded on the server. This must be resolved before the report is frozen.";
  } else if (
    broadcast.approvedBy !== null &&
    stated !== "" &&
    stated !== broadcast.approvedBy
  ) {
    approverNote =
      "The console recorded " +
      stated +
      " as approver; the server recorded " +
      broadcast.approvedBy +
      ". The server record is authoritative.";
  }

  const evidence = strongestEvidence(attempts, broadcast.status);

  return {
    id: broadcast.id,
    body: broadcast.body,
    audienceRaw: broadcast.audience,
    audienceLabel: audience.label,
    audienceNote: audience.note,
    audienceSnapshot: audience.snapshot,
    approvedBy: broadcast.approvedBy,
    approverNote,
    status: broadcast.status,
    statusLabel: assertNoDeliveryClaim(copy.label, "broadcast status label"),
    statusMeaning: assertNoDeliveryClaim(copy.meaning, "broadcast status meaning"),
    tone: copy.tone,
    adapter: broadcast.adapter,
    attempts,
    failedAttemptCount,
    hasFailedAttempt,
    manualAnnouncementLogged,
    needsManualAnnouncement: hasFailedAttempt && !manualAnnouncementLogged,
    evidence,
    evidenceSummary: EVIDENCE_SUMMARY[evidence],
    canDispatch: broadcast.status !== "drafted",
  };
}

export function buildCommsCounters(projection: CommsProjection): readonly CommsCounterRow[] {
  let attemptRecords = 0;
  let accepted = 0;
  for (const b of projection.broadcasts) {
    for (const a of b.attempts) {
      attemptRecords += 1;
      if (a.status === "accepted_delivery_unverified") accepted += 1;
    }
  }

  return [
    {
      key: "attempts",
      label: "Attempts on record",
      display: displayRecordCount(attemptRecords),
      explanation: "Every attempt ever made, including the ones that failed. Nothing is removed.",
    },
    {
      key: "accepted",
      label: "Accepted by an adapter",
      display: displayRecordCount(accepted),
      explanation:
        "The adapter took the message. This is not evidence that anyone received it.",
    },
    {
      key: "failed",
      label: "Failed attempts",
      display: displayRecordCount(projection.failed),
      explanation: "Permanent. A later manual announcement does not clear these.",
    },
    {
      key: "manual",
      label: "Manual announcements observed",
      display: displayRecordCount(projection.manualAnnouncementsObserved),
      explanation: "A named crew member announced it in a named zone and someone observed it.",
    },
    {
      key: "acknowledgements",
      label: "Staff acknowledgements",
      display: displayRecordCount(projection.staffAcknowledgements),
      explanation: "A station confirmed back that it has the current script.",
    },
    {
      key: "receipts",
      label: "Receipts confirmed by a person",
      display: displayCount(projection.deliveryConfirmed),
      explanation:
        "The only figure here that would be evidence of receipt. No simulated adapter can produce it, so it is normally unavailable — which is a different statement from zero.",
    },
  ];
}

export function buildCommsView(
  projection: CommsProjection,
  consoleApprover?: string,
): CommsView {
  const broadcasts = projection.broadcasts.map((b) => buildBroadcastRow(b, consoleApprover));
  return {
    broadcasts,
    counters: buildCommsCounters(projection),
    unannouncedFailures: broadcasts.filter((b) => b.needsManualAnnouncement),
  };
}

/**
 * After `ApproveBroadcastDraft` the server allocates the id, and `CommandResult`
 * does not carry it. The console therefore re-reads the projection and matches
 * on the exact approved audience string and body.
 */
export function findBroadcast(
  projection: CommsProjection,
  audienceRaw: string,
  body: string,
): CommsProjection["broadcasts"][number] | null {
  for (const b of projection.broadcasts) {
    if (b.audience === audienceRaw && b.body === body) return b;
  }
  return null;
}
