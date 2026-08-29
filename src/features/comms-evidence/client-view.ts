/**
 * The brand's read-only window.
 *
 * This surface consumes `ClientProjection` and nothing else. It never requests
 * the operator projection and then hides fields in React — rule 6 says that is
 * not redaction, and it is also the mechanism by which a screenshot taken in a
 * client meeting ends up containing a guest's accommodation note.
 *
 * The narrowing happens server-side. What happens here is verification: the
 * payload is scanned for `CLIENT_FORBIDDEN_FIELDS`, and if any appear the view
 * refuses to render and reports a redaction failure, loudly, instead of
 * papering over a server bug.
 */
import type { ClientProjection } from "../../contracts/projections";
import type { IncidentSeverity, LaunchPhase } from "../../contracts/events";
import type { MetricDisplay } from "./metric";
import { displayCount, displayRecordCount } from "./metric";

export const PHASE_COPY: Readonly<Record<LaunchPhase, string>> = {
  planning: "Planning",
  ready: "Ready",
  open: "Open",
  hold: "On hold",
  closed: "Closed",
  reported: "Reported",
};

export const SEVERITY_ORDER: readonly IncidentSeverity[] = ["S1", "S2", "S3", "S4"];

export const SEVERITY_COPY: Readonly<Record<IncidentSeverity, string>> = {
  S1: "S1 — life safety",
  S2: "S2 — serious",
  S3: "S3 — significant",
  S4: "S4 — minor",
};

export interface ClientFact {
  readonly key: string;
  readonly label: string;
  readonly display: MetricDisplay;
  /** Shown under the value. Never empty: a figure with no context is a rumour. */
  readonly note: string;
  /** Set when the figure is present but something about it is unresolved. */
  readonly warning: string | null;
}

export interface ClientView {
  readonly launchId: string;
  readonly name: string;
  readonly throughSeq: number;
  readonly phase: LaunchPhase;
  readonly phaseLabel: string;
  readonly facts: readonly ClientFact[];
  readonly incidents: readonly { readonly severity: IncidentSeverity; readonly label: string; readonly count: number }[];
  readonly lastUpdateHeadline: string | null;
  readonly cutoffApproverMissing: boolean;
}

function textFact(
  key: string,
  label: string,
  text: string,
  note: string,
  warning: string | null = null,
): ClientFact {
  return {
    key,
    label,
    display: {
      available: true,
      text,
      note: "observed — recorded on the launch stream",
      provenance: "OBSERVED",
      formula: null,
      inputSeqs: [],
      observationAgeSec: null,
      caveat: null,
    },
    note,
    warning,
  };
}

export function buildClientView(projection: ClientProjection): ClientView {
  const cutoffApproverMissing =
    projection.cutoffThrough !== null && projection.cutoffApprovedBy === null;

  const facts: ClientFact[] = [
    {
      key: "checkedIn",
      label: "Checked in",
      display: displayCount(projection.checkedIn),
      note: "Parties recorded at a check-in point. Not a headcount of people on the street.",
      warning: null,
    },
    projection.cutoffThrough === null
      ? textFact(
          "cutoff",
          "Cutoff position",
          "none approved",
          "No cutoff has been approved for this launch. Every checked-in party is still eligible under the current policy.",
        )
      : textFact(
          "cutoff",
          "Cutoff position",
          projection.cutoffThrough,
          "The last position eligible to be served under the current policy. This is an eligibility line, not a record of who has been contacted.",
        ),
    textFact(
      "cutoffApprovedBy",
      "Cutoff approved by",
      projection.cutoffApprovedBy === null
        ? projection.cutoffThrough === null
          ? "not applicable"
          : "not recorded"
        : projection.cutoffApprovedBy,
      "A cutoff is a decision with a name against it, not a system output.",
      cutoffApproverMissing
        ? "A cutoff is in force with no approver recorded. This must be resolved before the launch report is frozen."
        : null,
    ),
    // Deliberately a separate fact from "Cutoff position". An approved cutoff
    // is a policy decision; it is not evidence that anyone was contacted. This
    // fact reports only what this projection actually carries evidence of: a
    // manually published update (see `lastUpdateHeadline`). It never infers an
    // attempt or a delivery from the cutoff's existence alone.
    projection.cutoffThrough === null
      ? textFact(
          "cutoffCommunication",
          "Communication to parties after cutoff",
          "not applicable",
          "No cutoff is in force, so there is nothing to communicate about it.",
        )
      : projection.lastUpdateHeadline === null
        ? textFact(
            "cutoffCommunication",
            "Communication to parties after cutoff",
            "no announcement recorded",
            "No manual announcement has been published on this launch. Delivery to parties after the cutoff cannot be confirmed from this view.",
            "A cutoff is in force but nothing has been published announcing it. Delivery to affected parties cannot be confirmed.",
          )
        : textFact(
            "cutoffCommunication",
            "Communication to parties after cutoff",
            "accepted — delivery unverified",
            'A manual announcement has been published (see "Latest published update"). Acceptance by the messaging system is not proof that any individual guest received it.',
          ),
    {
      key: "unitsReserved",
      label: "Units reserved",
      display: displayRecordCount(projection.unitsReserved),
      note: "Physically backed reservations held against named positions.",
      warning: null,
    },
    {
      key: "unitsWithdrawn",
      label: "Units withdrawn",
      display: displayRecordCount(projection.unitsWithdrawn),
      note: "Units the brand pulled back out of saleable stock, with a reason on the record.",
      warning: null,
    },
    {
      key: "openIncidents",
      label: "Open incidents",
      display: displayRecordCount(projection.openIncidents),
      note: "Incidents not yet closed. Narratives are internal and are not shown here.",
      warning: null,
    },
    textFact(
      "policyVersion",
      "Policy version in force",
      "v" + projection.policyVersion,
      "The published rules every decision on this launch was made under.",
    ),
  ];

  return {
    launchId: projection.launchId,
    name: projection.name,
    throughSeq: projection.throughSeq,
    phase: projection.phase,
    phaseLabel: PHASE_COPY[projection.phase],
    facts,
    incidents: SEVERITY_ORDER.map((severity) => ({
      severity,
      label: SEVERITY_COPY[severity],
      count: projection.incidentCounts[severity],
    })),
    lastUpdateHeadline: projection.lastUpdateHeadline,
    cutoffApproverMissing,
  };
}

/**
 * The exact sentence shown when the server hands this surface a payload it
 * should never have produced. Deliberately blunt: a quiet fallback would leave a
 * real leak in place and unnoticed.
 */
export const REDACTION_FAILURE_HEADLINE = "This view has been withheld.";

export function redactionFailureDetail(fields: readonly string[]): string {
  return (
    "The client projection arrived carrying " +
    fields.length +
    (fields.length === 1 ? " field" : " fields") +
    " that no client-audience payload may contain (" +
    fields.join(", ") +
    "). Redaction is a server responsibility, so this page has discarded the payload rather than render a filtered copy of it. Report this before the next launch."
  );
}
