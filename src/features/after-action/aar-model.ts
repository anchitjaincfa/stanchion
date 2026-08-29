/**
 * The after-action report, in the six sections that
 * `contracts/reference/incident.json` names.
 *
 * The distinction that matters here is which sections are AUTHORED by a human
 * and which are DERIVED from the recorded stream. Sections 2 and 6 are derived
 * and carry the sequences they were built from; a reader can check them.
 * Sections 1, 3, 4 and 5 are a person's judgement, and are labelled as such so
 * that "the crew handled the withdrawal well" is never read as a system finding.
 *
 * Section 4 is framed around process, per the reference contract. Individual
 * names appear in the derived chronology because ICS-214 requires an actor per
 * entry; they do not appear in the improvement findings.
 */
import type { ConsoleProjection } from "../../contracts/projections";
import type { IncidentSeverity } from "../../contracts/events";

export type AarSourceKind = "authored" | "derived";

export interface AarTimelineRow {
  /** Recorded sequence. The only ordering key used anywhere in this file. */
  readonly seq: number;
  /** Device or authoring instant, where the projection carries one. Evidence only. */
  readonly occurredAt: string | null;
  readonly actor: string;
  readonly role: string;
  readonly what: string;
  readonly stream: "incident" | "action" | "comms" | "ledger" | "inventory" | "zone";
  /**
   * True where this entry's device clock is EARLIER than an entry recorded
   * before it. The row stays exactly where the recorded sequence puts it; the
   * flag exists so a reader is told the clocks disagree rather than being
   * quietly shown a timeline that never happened.
   */
  readonly clockPrecedesEarlierEntry: boolean;
}

export interface AarSupportingDoc {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly present: boolean;
}

export interface AarSmartItem {
  readonly id: string;
  readonly action: string;
  readonly owner: string;
  readonly measure: string;
  readonly due: string;
  readonly status: "open" | "in_progress" | "done";
}

export interface AuthoredAar {
  readonly overview: {
    readonly purpose: string;
    readonly dates: string;
    readonly location: string;
    readonly participants: readonly string[];
    readonly objectives: readonly string[];
  };
  readonly strengths: readonly string[];
  readonly improvements: readonly string[];
  readonly actionPlan: readonly AarSmartItem[];
  readonly authoredBy: string;
  readonly authoredRole: string;
}

export interface AarSection {
  readonly n: number;
  readonly title: string;
  readonly source: AarSourceKind;
  readonly guidance: string;
  readonly paragraphs: readonly string[];
  readonly bullets: readonly string[];
  readonly timeline: readonly AarTimelineRow[];
  readonly documents: readonly AarSupportingDoc[];
  readonly smartItems: readonly AarSmartItem[];
  /** Recorded sequences a derived section was built from. Empty for authored. */
  readonly inputSeqs: readonly number[];
}

export interface AfterActionReport {
  readonly basisSeq: number;
  readonly sections: readonly AarSection[];
  readonly authoredBy: string;
  readonly authoredRole: string;
}

const EMPTY_SECTION = {
  paragraphs: [] as readonly string[],
  bullets: [] as readonly string[],
  timeline: [] as readonly AarTimelineRow[],
  documents: [] as readonly AarSupportingDoc[],
  smartItems: [] as readonly AarSmartItem[],
  inputSeqs: [] as readonly number[],
};

// ---------------------------------------------------------------------------
// Section 2, derived
// ---------------------------------------------------------------------------

function credentialOrdinal(code: string | null): number | null {
  if (!code) return null;
  const match = /(\d+)\s*$/.exec(code);
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Build the chronology. Ordered by recorded sequence, and only by recorded
 * sequence. Where a device clock is available it is carried alongside, and a
 * clock that runs backwards against the recorded order is flagged rather than
 * resorted.
 */
export function deriveTimeline(state: ConsoleProjection): AarTimelineRow[] {
  const rows: Omit<AarTimelineRow, "clockPrecedesEarlierEntry">[] = [];

  for (const incident of state.incidents) {
    rows.push({
      seq: incident.openedAtSeq,
      occurredAt: null,
      actor: incident.activities.length > 0 ? incident.activities[0].actor : "unknown",
      role: incident.activities.length > 0 ? incident.activities[0].role : "unknown",
      what:
        "Incident " +
        incident.id +
        " opened, severity " +
        incident.severity +
        ", zone " +
        incident.zoneId +
        ", kind " +
        incident.kind +
        ".",
      stream: "incident",
    });
    for (const activity of incident.activities) {
      rows.push({
        seq: activity.seq,
        occurredAt: activity.occurredAt,
        actor: activity.actor,
        role: activity.role,
        what: activity.narrative,
        stream: "incident",
      });
    }
    if (incident.closedAtSeq !== null) {
      rows.push({
        seq: incident.closedAtSeq,
        occurredAt: null,
        actor: "supervisor",
        role: "supervisor",
        what: "Incident " + incident.id + " closed.",
        stream: "incident",
      });
    }
  }

  for (const action of state.requiredActions) {
    rows.push({
      seq: action.raisedAtSeq,
      occurredAt: null,
      actor: "system",
      role: "projection",
      what: "Required action raised: " + action.label + ". " + action.detail,
      stream: "action",
    });
    if (action.resolvedAtSeq !== null) {
      rows.push({
        seq: action.resolvedAtSeq,
        occurredAt: null,
        actor: "supervisor",
        role: "supervisor",
        what: "Required action resolved: " + action.label + ".",
        stream: "action",
      });
    }
  }

  for (const broadcast of state.comms.broadcasts) {
    for (const attempt of broadcast.attempts) {
      rows.push({
        seq: attempt.seq,
        occurredAt: null,
        actor: broadcast.approvedBy ?? "unknown",
        role: "supervisor",
        what:
          "Broadcast " +
          broadcast.id +
          " to " +
          broadcast.audience +
          ": " +
          attempt.status +
          ". " +
          attempt.detail,
        stream: "comms",
      });
    }
  }

  rows.sort((a, b) => (a.seq === b.seq ? compareStream(a.stream, b.stream) : a.seq - b.seq));

  // Flag, do not reorder: a clock that precedes an earlier-recorded entry.
  let highWaterClock = Number.NEGATIVE_INFINITY;
  const out: AarTimelineRow[] = [];
  for (const row of rows) {
    let flagged = false;
    if (row.occurredAt !== null) {
      const t = Date.parse(row.occurredAt);
      if (Number.isFinite(t)) {
        if (t < highWaterClock) flagged = true;
        else highWaterClock = t;
      }
    }
    out.push({ ...row, clockPrecedesEarlierEntry: flagged });
  }
  return out;
}

const STREAM_ORDER: Record<AarTimelineRow["stream"], number> = {
  inventory: 0,
  ledger: 1,
  incident: 2,
  zone: 3,
  action: 4,
  comms: 5,
};

function compareStream(a: AarTimelineRow["stream"], b: AarTimelineRow["stream"]): number {
  return STREAM_ORDER[a] - STREAM_ORDER[b];
}

/** Deviations from plan, read off the projection rather than narrated. */
export function deriveDeviations(state: ConsoleProjection): string[] {
  const out: string[] = [];
  const byState = state.inventory.byState;
  const physical =
    byState.received +
    byState.inspected +
    byState.saleable +
    byState.reserved +
    byState.redeemed +
    byState.held +
    byState.damaged +
    byState.staff_allocated +
    byState.withdrawn;
  if (byState.expected > physical) {
    out.push(
      "Inventory shortfall against plan: " +
        String(byState.expected) +
        " units expected, " +
        String(physical) +
        " units accounted for on the floor. " +
        String(byState.expected - physical) +
        " units never arrived and were never promised against.",
    );
  }
  if (byState.withdrawn > 0) {
    out.push(
      String(byState.withdrawn) +
        " units were withdrawn after release to saleable. The buffer that backed the tail of the line was consumed by the withdrawal, not by sales.",
    );
  }
  if (state.ledger.atRiskCount > 0) {
    const firm = credentialOrdinal(state.ledger.contiguousFirmThrough);
    out.push(
      String(state.ledger.atRiskCount) +
        " issued credentials lost firm backing" +
        (firm === null ? "" : "; the contiguous firm frontier held at position " + String(firm)) +
        ". Forecast positions beyond the frontier were never commitments and were not presented as such.",
    );
  }
  if (state.comms.failed > 0) {
    out.push(
      String(state.comms.failed) +
        " dispatch attempt(s) failed. The failure remains on the record; a manual announcement later carried the message but did not undo the failed attempt.",
    );
  }
  for (const conflict of state.staffing.conflicts) out.push("Staffing: " + conflict);
  for (const gate of state.readiness.gates) {
    if (gate.blocking && !gate.satisfied) {
      out.push("Readiness gate not satisfied at the basis sequence: " + gate.label + ".");
    }
  }
  if (state.inventory.uncertain) {
    out.push(
      "Inventory was flagged uncertain at the basis sequence: " +
        state.inventory.uncertaintyReasons.join(" "),
    );
  }
  return out;
}

function severityLine(state: ConsoleProjection): string {
  const counts: Record<IncidentSeverity, number> = { S1: 0, S2: 0, S3: 0, S4: 0 };
  for (const incident of state.incidents) counts[incident.severity] += 1;
  return (
    "Incidents opened through the basis sequence: S1 " +
    String(counts.S1) +
    ", S2 " +
    String(counts.S2) +
    ", S3 " +
    String(counts.S3) +
    ", S4 " +
    String(counts.S4) +
    "."
  );
}

// ---------------------------------------------------------------------------
// Section 6, derived
// ---------------------------------------------------------------------------

export function deriveSupportingDocuments(
  state: ConsoleProjection,
  attendanceSampleCount: number,
): AarSupportingDoc[] {
  const activityCount = state.incidents.reduce((n, i) => n + i.activities.length, 0);
  return [
    {
      id: "ics214",
      title: "Incident chronology (ICS-214 form)",
      detail:
        activityCount > 0
          ? String(activityCount) +
            " activity entries across " +
            String(state.incidents.length) +
            " incident(s), ordered by recorded sequence with actor and role on every row."
          : "No incident activity was recorded through the basis sequence.",
      present: activityCount > 0,
    },
    {
      id: "headcount",
      title: "Raw headcount series",
      detail:
        String(attendanceSampleCount) +
        " as-of samples of the check-in count, each taken at a recorded sequence rather than a wall-clock time.",
      present: attendanceSampleCount > 0,
    },
    {
      id: "wait",
      title: "Wait sample distribution",
      detail:
        state.waitMinutes.kind === "measured"
          ? "Distribution over " + String(state.waitMinutes.value.samples) + " staff-taken point samples."
          : "No wait distribution is available at the basis sequence.",
      present: state.waitMinutes.kind === "measured",
    },
    {
      id: "broadcasts",
      title: "Communications log with every attempt",
      detail:
        state.comms.broadcasts.length > 0
          ? String(state.comms.broadcasts.length) +
            " approved broadcast(s), every attempt retained including failures."
          : "No broadcast was approved through the basis sequence.",
      present: state.comms.broadcasts.length > 0,
    },
    {
      id: "readiness",
      title: "Readiness gate evidence",
      detail:
        String(state.readiness.gates.filter((g) => g.satisfied).length) +
        " of " +
        String(state.readiness.gates.length) +
        " gates satisfied, each with a named owner.",
      present: state.readiness.gates.length > 0,
    },
    {
      id: "media",
      title: "Cleared media links",
      detail:
        "Not available on this surface. Media and consent state are held by the evidence workstream and are not exposed by the console projection, so this report cannot list cleared assets. It does not mean no media exists.",
      present: false,
    },
    {
      id: "witness",
      title: "Witness statements",
      detail:
        "Not held in the operational stream. The reference contract expects these in the evidence pack; they are collected outside Stanchion.",
      present: false,
    },
  ];
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export function buildAfterActionReport(
  state: ConsoleProjection,
  basisSeq: number,
  authored: AuthoredAar,
  attendanceSampleCount: number,
): AfterActionReport {
  const timeline = deriveTimeline(state);
  const deviations = deriveDeviations(state);
  const documents = deriveSupportingDocuments(state, attendanceSampleCount);

  const sections: AarSection[] = [
    {
      ...EMPTY_SECTION,
      n: 1,
      title: "Event Overview",
      source: "authored",
      guidance: "Purpose, dates, location, key participants, planned objectives.",
      paragraphs: [authored.overview.purpose],
      bullets: [
        "Dates: " + authored.overview.dates,
        "Location: " + authored.overview.location,
        "Key participants: " + authored.overview.participants.join("; "),
        ...authored.overview.objectives.map((o) => "Objective: " + o),
      ],
    },
    {
      ...EMPTY_SECTION,
      n: 2,
      title: "What Actually Happened",
      source: "derived",
      guidance:
        "Timeline of key events, actions taken, deviations from plan. Auto-populated from the operational event stream.",
      paragraphs: [
        "Every row below is ordered by recorded sequence. Where a device clock is available it is shown beside the sequence, and a clock that runs behind an earlier-recorded entry is flagged rather than resorted.",
        severityLine(state),
      ],
      bullets: deviations,
      timeline,
      inputSeqs: timeline.map((r) => r.seq),
    },
    {
      ...EMPTY_SECTION,
      n: 3,
      title: "Strengths / What Went Well",
      source: "authored",
      guidance: "A person's judgement, not a system finding.",
      bullets: authored.strengths,
    },
    {
      ...EMPTY_SECTION,
      n: 4,
      title: "Areas for Improvement",
      source: "authored",
      guidance: "Framed around process and system deficiencies, not individual blame.",
      bullets: authored.improvements,
    },
    {
      ...EMPTY_SECTION,
      n: 5,
      title: "Action Plan / Recommendations",
      source: "authored",
      guidance: "Specific, measurable, owned, and dated.",
      smartItems: authored.actionPlan,
    },
    {
      ...EMPTY_SECTION,
      n: 6,
      title: "Supporting Documentation",
      source: "derived",
      guidance: "Logs, checklists, media links, raw headcount and queue data.",
      paragraphs: [
        "An entry marked not present is a gap in the evidence pack, stated so a reader knows to go and find it. It is not an assertion that nothing happened.",
      ],
      documents,
      inputSeqs: [basisSeq],
    },
  ];

  return {
    basisSeq,
    sections,
    authoredBy: authored.authoredBy,
    authoredRole: authored.authoredRole,
  };
}

/**
 * The authored half for the demo launch.
 *
 * In production this is written by the event lead and stored with the report.
 * There is no event type in the frozen catalog that carries after-action prose,
 * and `FreezeLaunchReport` takes only `{ basisSeq }`, so the authored sections
 * currently have no persistence path. That gap is flagged in the workstream
 * report rather than papered over with an invented event.
 */
export const DEMO_AUTHORED_AAR: AuthoredAar = {
  overview: {
    purpose:
      "Cinder x Rook LA flagship drop. A capacity-constrained release of a single colourway, run by a white-label city crew on behalf of the agency, with the brand attending as client. The operational objective was to serve the line in a published order, to tell every party the truth about their position, and to be able to prove afterwards which of those two things held.",
    dates: "29 August 2026, 05:00 crew call, 09:00 doors, close on stock exhaustion or 13:00.",
    location: "Cinder flagship, Los Angeles. Entry pen and switchback on the north forecourt, overflow holding on the loading bay approach.",
    participants: [
      "Maya Chen, event lead and cutoff approver",
      "Priya Nadar, safety officer and crowd manager lead",
      "Dev Raman, inventory controller",
      "J. Okafor, line captain",
      "M. Rivera, medic",
      "Rook brand team, client observers",
    ],
    objectives: [
      "Publish the queue rules before the first guest arrives and never change them without a version.",
      "Never issue a commitment the floor cannot back.",
      "Reach every party in the line with any change to what they were told, and record what could not be reached.",
      "Leave the launch with an evidence pack an insurer could read.",
    ],
  },
  strengths: [
    "The distinction between forecast and firm commitment held under pressure. When 76 units were withdrawn mid-drop, the contiguous firm frontier moved and the forecast moved with it, but no party who had been given a firm position lost it.",
    "The cutoff was approved by a named person with the authority to approve it, and the approval is on the record with a reason attached.",
    "When the queue-wide dispatch failed, the crew fell back to a hand announcement within two minutes and logged an observer for it. The failure was not hidden by the later success.",
    "The overflow zone was opened before the switchback reached its planning capacity rather than after.",
  ],
  improvements: [
    "The withdrawal reached the floor before it reached the ledger. There is no supplier-side notification path, so a brand decision made off-platform arrives as a surprise to the promise engine. This is a missing integration, not a crew failure.",
    "The gate 3 handheld submitted a duplicate check-in batch on reconnect, which took a correction and a second report version to unwind. Offline submission needs an idempotency key generated on the device at capture time.",
    "One medic activity was recorded 25 sequences after it happened because the bay approach has no signal. The chronology is correct but the delay is a coverage gap in the venue, and it should be surveyed before the next activation at this site.",
    "check_in was staffed 5 against a plan of 6 for the whole operating period. The standby cover worked, but the roster gate passed with a known shortfall rather than blocking on it.",
    "Nothing in the system observes concurrent queue depth or admission scans, so the report cannot state a peak queue or a total admitted. Those sections read as unavailable, which is honest but not useful to the brand.",
  ],
  actionPlan: [
    {
      id: "AP-1",
      action:
        "Add a supplier inventory-change webhook so a brand-side withdrawal raises a required action before stock physically moves.",
      owner: "Dev Raman",
      measure: "Withdrawal reaches the ledger before the floor in a rehearsal test.",
      due: "2026-10-15",
      status: "open",
    },
    {
      id: "AP-2",
      action: "Generate idempotency keys on the capture device at scan time, not at submission time.",
      owner: "Platform",
      measure: "A forced reconnect during a rehearsal produces no duplicate batch.",
      due: "2026-09-30",
      status: "in_progress",
    },
    {
      id: "AP-3",
      action: "Survey signal coverage on the loading bay approach and site a repeater or issue a runner protocol.",
      owner: "Priya Nadar",
      measure: "No activity recorded more than 5 sequences after it occurred at the next LA activation.",
      due: "2026-11-01",
      status: "open",
    },
    {
      id: "AP-4",
      action:
        "Make an unmet non-safety staffing bucket block the roster gate unless a named person waives it with a reason.",
      owner: "J. Okafor",
      measure: "Roster gate cannot pass with an unwaived shortfall.",
      due: "2026-10-01",
      status: "open",
    },
    {
      id: "AP-5",
      action:
        "Record admission scans and periodic queue-depth counts so peak queue and total admitted stop reading as unavailable.",
      owner: "Platform",
      measure: "Both figures render as OBSERVED in the next launch report.",
      due: "2026-11-15",
      status: "open",
    },
  ],
  authoredBy: "Maya Chen",
  authoredRole: "Event lead",
};
