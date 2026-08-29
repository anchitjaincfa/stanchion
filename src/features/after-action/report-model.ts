/**
 * The frozen launch report.
 *
 * This is the document the agency hands the brand to justify the invoice, and
 * the one an insurer reads if something went wrong. Two properties give it
 * whatever credibility it has, and both are enforced here rather than in the
 * UI:
 *
 * 1. It is built from `asOf(basisSeq)` and from nothing else. `buildFrozenReport`
 *    is a pure function of snapshots that were already read; it cannot reach a
 *    projection, let alone a current one. `loadFrozenReport` is handed a
 *    `FrozenReportSource`, an interface with no method that returns current
 *    state. A report frozen at sequence N is therefore byte-identical after
 *    event N+1 arrives, because nothing in its construction can see N+1.
 *
 * 2. Every number states how it was obtained, and an absent number says so.
 *    There is no path in this file from a missing value to a zero. Where the
 *    frozen `ConsoleProjection` has nowhere to record something - concurrent
 *    queue depth, admission scans, clocked staff time - the figure is
 *    `unavailable` with the reason, and an optional-field probe picks the value
 *    up automatically if the projection ever grows it.
 */
import type { ConsoleProjection } from "../../contracts/projections";
import type { IncidentSeverity, InventoryState } from "../../contracts/events";
import type { Metric } from "../../kernel/ports/provenance";
import { isMeasured, measured, unavailable } from "../../kernel/ports/provenance";
import { mapMetric } from "./metrics";
import { contentDigest } from "./digest";
import { sampleLadder } from "./markers";
import type {
  AsOfRequest,
  FrozenReportSource,
  ReportVersionRecord,
  SnapshotEnvelope,
  SnapshotOrigin,
} from "./projection-source";
import { probeNumber } from "./projection-source";
import type { AttendancePoint, ReportFigure, ReportSection, ReportTable } from "./report-types";
import { numberFigure, textFigure } from "./report-types";
import type { AfterActionReport, AuthoredAar } from "./aar-model";
import { buildAfterActionReport } from "./aar-model";

export interface FrozenReportMeta {
  readonly launchId: string;
  readonly launchName: string;
  readonly version: number;
  readonly basisSeq: number;
  readonly projectorVersion: number;
  readonly frozenAtSeq: number;
  readonly frozenAt: string;
  readonly signatory: string;
  readonly authority: string;
  readonly reason: string | null;
  readonly supersedes: number | null;
  /** Digest recorded on the freeze event, where the source carries one. */
  readonly recordedDigest: string | null;
  /** The as-of sequences the attendance curve was sampled at. */
  readonly ladderSeqs: readonly number[];
  readonly phaseAtBasis: string;
}

/** Series the charts draw, carried on the report so they are digested with it. */
export interface ReportChartData {
  readonly attendance: readonly AttendancePoint[];
  readonly wait: Metric<{
    readonly min: number;
    readonly median: number;
    readonly p90: number;
    readonly max: number;
    readonly samples: number;
  }>;
  readonly inventory: readonly { readonly state: string; readonly units: number }[];
}

export interface FrozenReport {
  readonly meta: FrozenReportMeta;
  readonly sections: readonly ReportSection[];
  readonly attendance: readonly AttendancePoint[];
  readonly charts: ReportChartData;
  readonly aar: AfterActionReport;
  /** Digest of everything above except the digest itself and the read origin. */
  readonly contentDigest: string;
  /** Where the snapshots came from. Deliberately outside the digest. */
  readonly origin: SnapshotOrigin;
}

export interface FrozenReportInput {
  readonly version: ReportVersionRecord;
  readonly basis: SnapshotEnvelope;
  readonly ladder: readonly SnapshotEnvelope[];
  readonly authored: AuthoredAar;
}

export class ReportBuildError extends Error {}

function consoleStateOf(envelope: SnapshotEnvelope): ConsoleProjection {
  if (envelope.snapshot.kind !== "console") {
    throw new ReportBuildError(
      "A launch report is built from the operator or auditor projection. Received a " +
        envelope.snapshot.kind +
        " projection, which is redacted for a different audience and would silently under-report.",
    );
  }
  return envelope.snapshot.state;
}

// ---------------------------------------------------------------------------
// Small derivations
// ---------------------------------------------------------------------------

export function credentialOrdinal(code: string | null): number | null {
  if (code === null || code === "") return null;
  const match = /(\d+)\s*$/.exec(code);
  if (match === null) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) ? n : null;
}

function hoursBetween(fromHour: string, toHour: string): number | null {
  const parse = (v: string): number | null => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v);
    if (m === null) return null;
    const h = Number.parseInt(m[1], 10);
    const min = Number.parseInt(m[2], 10);
    if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
    return h + min / 60;
  };
  const a = parse(fromHour);
  const b = parse(toHour);
  if (a === null || b === null) return null;
  const span = b - a;
  return span > 0 ? span : null;
}

const PHYSICAL_STATES: readonly InventoryState[] = [
  "received",
  "inspected",
  "saleable",
  "reserved",
  "redeemed",
  "held",
  "damaged",
  "staff_allocated",
  "withdrawn",
];

function physicalUnits(state: ConsoleProjection): number {
  let total = 0;
  for (const key of PHYSICAL_STATES) total += state.inventory.byState[key];
  return total;
}

/**
 * A value read straight off the projection is not OBSERVED just because it is
 * a number: the projection computed it. Values that the projector aggregated
 * are DERIVED, and cite the basis sequence, because the console projection does
 * not expose the individual event sequences behind each aggregate.
 */
function derivedFromBasis(value: number, formula: string, basisSeq: number, caveat?: string): Metric<number> {
  return measured(value, "DERIVED", {
    formula,
    inputSeqs: [basisSeq],
    caveat:
      caveat ??
      "Aggregated by the projector. The console projection does not expose the individual contributing event sequences for this field.",
  });
}

/** An optional-field probe, used only for figures the frozen contract cannot carry. */
function probedFigure(
  id: string,
  label: string,
  state: ConsoleProjection,
  key: string,
  basisSeq: number,
  absentReason: string,
  note: string,
): ReportFigure {
  const probed = probeNumber(state, key);
  if (probed === null) {
    return numberFigure(id, label, unavailable("not_measured", absentReason), {}, note);
  }
  return numberFigure(
    id,
    label,
    measured(probed, "OBSERVED", {
      inputSeqs: [basisSeq],
      caveat: "Read from an extension field on the projection, not from the frozen contract.",
    }),
    {},
    note,
  );
}

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------

export function buildAttendance(ladder: readonly SnapshotEnvelope[]): AttendancePoint[] {
  const points: AttendancePoint[] = [];
  for (const envelope of ladder) {
    const state = consoleStateOf(envelope);
    const metric = state.checkedIn;
    if (isMeasured(metric)) {
      points.push({ seq: envelope.requestedSeq, checkedIn: metric.value, unavailable: false });
    } else {
      points.push({ seq: envelope.requestedSeq, checkedIn: null, unavailable: true });
    }
  }
  points.sort((a, b) => a.seq - b.seq);
  return points;
}

/**
 * First arrival, expressed as a RECORDED SEQUENCE rather than a time.
 *
 * The earliest sample whose check-in count is present cites the check-in event
 * it came from, so the answer is the exact event sequence rather than the
 * resolution of the sample ladder. The wall-clock instant is a separate figure
 * and is genuinely unavailable: the console projection carries no mapping from
 * a sequence to the instant it was recorded at.
 */
export function firstArrivalSeq(ladder: readonly SnapshotEnvelope[]): Metric<number> {
  const ordered = ladder.slice().sort((a, b) => a.requestedSeq - b.requestedSeq);
  for (const envelope of ordered) {
    const metric = consoleStateOf(envelope).checkedIn;
    if (isMeasured(metric) && metric.value > 0) {
      const seqs = metric.inputSeqs;
      if (seqs && seqs.length > 0) {
        let earliest = seqs[0];
        for (const s of seqs) if (s < earliest) earliest = s;
        return measured(earliest, "DERIVED", {
          formula:
            "earliest recorded sequence cited by the first non-zero check-in count in the as-of sample ladder",
          inputSeqs: [earliest],
        });
      }
      return unavailable(
        "insufficient_data",
        "A check-in count was present but did not cite the sequence it came from, so the first arrival cannot be placed in the stream.",
      );
    }
  }
  return unavailable("not_measured", "No check-in count was present at any sampled sequence.");
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

function attendanceSection(
  state: ConsoleProjection,
  ladder: readonly SnapshotEnvelope[],
  basisSeq: number,
): ReportSection {
  return {
    id: "attendance",
    title: "Attendance",
    blurb:
      "Check-ins are recorded as anonymous batches at the gate. The curve is reconstructed by reading the projection as of a ladder of recorded sequences, so it is a picture of what the system knew, in the order it knew it.",
    figures: [
      numberFigure(
        "attendance.checkedIn",
        "Total checked in",
        state.checkedIn,
        {},
        "A count of parties recorded through the gate. It is not a count of people admitted, and it is not a count of people who were served.",
      ),
      numberFigure(
        "attendance.firstArrivalSeq",
        "First arrival, at recorded sequence",
        firstArrivalSeq(ladder),
        { group: false },
        "Stated as a position in the log, because the log is what every device agrees on.",
      ),
      textFigure(
        "attendance.firstArrivalClock",
        "First arrival, wall-clock instant",
        unavailable(
          "not_measured",
          "The console projection carries no mapping from a recorded sequence to the instant it was recorded at, so no time can be stated for this position.",
        ),
      ),
      numberFigure(
        "attendance.samples",
        "As-of samples in the curve",
        derivedFromBasis(
          ladder.length,
          "count of as-of reads taken to reconstruct the curve",
          basisSeq,
          "The curve's resolution, not a measurement of the crowd.",
        ),
        { group: false },
      ),
    ],
    tables: [],
    chart: "attendance",
    notes: [],
  };
}

function queueSection(state: ConsoleProjection, basisSeq: number): ReportSection {
  return {
    id: "queue",
    title: "Queue and admissions",
    blurb:
      "These three figures are the ones a brand asks for first, and this launch cannot answer them. Nothing in the operational stream observes concurrent queue depth or admission scans, so the report says so rather than printing a number it cannot support.",
    figures: [
      probedFigure(
        "queue.peak",
        "Peak concurrent queue",
        state,
        "peakQueueDepth",
        basisSeq,
        "Concurrent queue depth is never observed. Check-in counts are cumulative arrivals and cannot be turned into a standing count without departures, which are also not recorded.",
        "An arrival count is not a queue length.",
      ),
      probedFigure(
        "queue.scanned",
        "Total credentials scanned",
        state,
        "credentialsScanned",
        basisSeq,
        "No scan counter is exposed by the console projection.",
        "Scans and admissions are different events and are not interchangeable.",
      ),
      probedFigure(
        "queue.admitted",
        "Total admitted",
        state,
        "admitted",
        basisSeq,
        "No admission counter is exposed by the console projection.",
        "Admission is a credential state change; the projection carries the ledger position but not a running admitted total.",
      ),
    ],
    tables: [],
    chart: null,
    notes: [
      "Action item AP-5 in the after-action report exists to close this gap. Until it is closed, these rows will read unavailable in every launch report, which is the correct behaviour and not a defect.",
    ],
  };
}

function waitSection(state: ConsoleProjection): ReportSection {
  const w = state.waitMinutes;
  const fmt = { decimals: 1, group: false } as const;
  return {
    id: "wait",
    title: "Wait distribution",
    blurb:
      "Reported as a distribution with its sample count, never as an average. An average hides the tail, and the tail is what a complaint is about.",
    figures: [
      numberFigure("wait.samples", "Samples", mapMetric(w, (v) => v.samples), { group: false }),
      numberFigure("wait.min", "Minimum", mapMetric(w, (v) => v.min), fmt),
      numberFigure("wait.median", "Median", mapMetric(w, (v) => v.median), fmt),
      numberFigure(
        "wait.p90",
        "90th percentile",
        mapMetric(w, (v) => v.p90),
        fmt,
        "Nearest rank: the value at position ceil(0.9n) in the sorted samples. It is a wait somebody actually had, not an interpolation.",
      ),
      numberFigure("wait.max", "Maximum", mapMetric(w, (v) => v.max), fmt),
    ],
    tables: [],
    chart: "wait",
    notes: [
      "Samples are staff-taken point observations at the tail of the line. They are not a census of every party's wait, and the sample count is shown so a reader can judge how much weight the shape carries.",
    ],
  };
}

function inventorySection(state: ConsoleProjection, basisSeq: number): ReportSection {
  const byState = state.inventory.byState;
  const physical = physicalUnits(state);
  const expectedUnreceived = byState.expected - physical;

  const stateRows: string[][] = [];
  for (const key of PHYSICAL_STATES) {
    stateRows.push([key, String(byState[key])]);
  }

  const lotRows = state.inventory.lots.map((lot) => [
    lot.lotId,
    lot.variantId,
    lot.state,
    String(lot.units),
  ]);

  const reconciliation: ReportTable = {
    id: "inventory.byState",
    caption: "Units by state at the basis sequence",
    columns: ["State", "Units"],
    rows: stateRows,
    footnote:
      "A zero here is a recorded count of units in that state, not a missing measurement. `expected` is a declaration by the brand and is listed separately below because it is not stock on the floor.",
    emptyMessage: "No inventory states were recorded at the basis sequence.",
  };

  const lots: ReportTable = {
    id: "inventory.lots",
    caption: "Lots",
    columns: ["Lot", "Variant", "State", "Units"],
    rows: lotRows,
    emptyMessage: "No lots had been received at the basis sequence.",
  };

  return {
    id: "inventory",
    title: "Inventory reconciliation by state",
    blurb:
      "One number for inventory hides the difference between what a brand said it would send, what physically arrived, what was inspected, what was promised against, and what was pulled back. Each of those supports a different claim, so each is reported separately.",
    figures: [
      numberFigure(
        "inventory.expected",
        "Expected by the brand",
        byState.expected > 0
          ? measured(byState.expected, "OBSERVED", {
              inputSeqs: [basisSeq],
              caveat: "A declaration recorded from the brand, not a count of anything physical.",
            })
          : unavailable("not_measured", "No expected inventory had been declared at the basis sequence."),
        {},
      ),
      numberFigure(
        "inventory.receivedTotal",
        "Accounted for on the floor",
        derivedFromBasis(
          physical,
          "sum of every inventory state except `expected`",
          basisSeq,
          "Everything physically received, wherever it ended up, including units later withdrawn.",
        ),
        {},
      ),
      numberFigure(
        "inventory.expectedUnreceived",
        "Expected but never received",
        derivedFromBasis(
          expectedUnreceived,
          "expected units - sum of every other inventory state",
          basisSeq,
          "Units the brand said would arrive and which never did. They were never available to promise against.",
        ),
        {},
      ),
      numberFigure(
        "inventory.saleable",
        "Saleable and unpromised",
        measured(byState.saleable, "OBSERVED", { inputSeqs: [basisSeq] }),
        {},
        "The buffer. This is what backs positions beyond the last reserved unit.",
      ),
      numberFigure(
        "inventory.reserved",
        "Reserved against a promise",
        measured(byState.reserved, "OBSERVED", { inputSeqs: [basisSeq] }),
        {},
      ),
      numberFigure(
        "inventory.withdrawn",
        "Withdrawn after release",
        measured(byState.withdrawn, "OBSERVED", { inputSeqs: [basisSeq] }),
        {},
        "Pulled back by the brand after the stock had already been released and promised against.",
      ),
      numberFigure(
        "inventory.countAgeSec",
        "Age of the last physical count",
        state.inventory.countAgeSec === null
          ? unavailable("not_measured", "No physical count has been recorded for this launch.")
          : measured(state.inventory.countAgeSec, "OBSERVED", { inputSeqs: [basisSeq] }),
        { group: false, unit: "s" },
        "An older count means a larger safety buffer, because the ledger trusts it less.",
      ),
    ],
    tables: [reconciliation, lots],
    chart: "inventory",
    notes: state.inventory.uncertain
      ? [
          "Inventory was flagged UNCERTAIN at the basis sequence: " +
            state.inventory.uncertaintyReasons.join(" "),
        ]
      : [],
  };
}

function ledgerSection(state: ConsoleProjection, basisSeq: number): ReportSection {
  const ledger = state.ledger;
  const firmIndex = credentialOrdinal(ledger.contiguousFirmThrough);
  const cutoffIndex = credentialOrdinal(ledger.cutoffThrough);

  return {
    id: "ledger",
    title: "Promise ledger: forecast, firm, and at risk",
    blurb:
      "Forecast, eligibility and commitment are three different things, and only a commitment is a promise. They are reported separately here for the same reason they are stored separately.",
    figures: [
      numberFigure(
        "ledger.firmContiguous",
        "Contiguous firm through position",
        firmIndex === null
          ? unavailable("not_measured", "No contiguous firm frontier existed at the basis sequence.")
          : derivedFromBasis(
              firmIndex,
              "ordinal of contiguous_firm_through (" + String(ledger.contiguousFirmThrough) + ")",
              basisSeq,
              "The last position where EVERY preceding active party held a physically backed reservation. Not the number of parties served.",
            ),
        { group: false },
      ),
      numberFigure(
        "ledger.atRisk",
        "Promises at risk",
        derivedFromBasis(
          ledger.atRiskCount,
          "count of issued credentials whose backing was impaired and not restored",
          basisSeq,
          "These parties held a position that stopped being backed. They were told, and the record of telling them is in the communications section.",
        ),
        { group: false },
      ),
      textFigure(
        "ledger.cutoffThrough",
        "Approved cutoff",
        ledger.cutoffThrough === null
          ? unavailable("not_applicable", "No cutoff was approved at or before the basis sequence.")
          : measured(ledger.cutoffThrough, "OBSERVED", { inputSeqs: [basisSeq] }),
        cutoffIndex === null ? undefined : "Position " + String(cutoffIndex) + " in the issued order.",
      ),
      numberFigure("ledger.safetyBuffer", "Safety buffer withheld", ledger.safetyBuffer, { group: false }),
      textFigure(
        "ledger.forecastCentral",
        "Central forecast at basis",
        ledger.forecast.centralThrough === null
          ? unavailable("not_measured", "No forecast existed at the basis sequence.")
          : measured(ledger.forecast.centralThrough, "ESTIMATE", {
              inputSeqs: [ledger.forecast.basisSeq],
              source: ledger.forecast.throughputMethod,
              observationAgeSec: ledger.forecast.observationAgeSec ?? undefined,
              caveat:
                "An estimate, never a commitment. It was never presented to a guest as a promise and must not be read as one here.",
            }),
        ledger.forecast.lowThrough === null
          ? undefined
          : "Range " + String(ledger.forecast.lowThrough) + " to " + String(ledger.forecast.highThrough) + ".",
      ),
    ],
    tables: [
      {
        id: "ledger.atRiskList",
        caption: "Credentials at risk at the basis sequence",
        columns: ["Credential"],
        rows: ledger.atRisk.map((code) => [code]),
        footnote:
          "Listed in issued order. Each of these held a position that lost its physical backing; none of them was ever inside the contiguous firm frontier after the impairment.",
        emptyMessage: "No issued credential was at risk at the basis sequence.",
      },
    ],
    chart: null,
    notes: ledger.inventoryUncertain
      ? ["The ledger was operating under inventory uncertainty at the basis sequence."]
      : [],
  };
}

function incidentsSection(state: ConsoleProjection, basisSeq: number): ReportSection {
  const counts: Record<IncidentSeverity, number> = { S1: 0, S2: 0, S3: 0, S4: 0 };
  const openedSeqs: Record<IncidentSeverity, number[]> = { S1: [], S2: [], S3: [], S4: [] };
  let open = 0;
  for (const incident of state.incidents) {
    counts[incident.severity] += 1;
    openedSeqs[incident.severity].push(incident.openedAtSeq);
    if (incident.open) open += 1;
  }

  const severityFigure = (severity: IncidentSeverity, label: string): ReportFigure =>
    numberFigure(
      "incidents." + severity,
      severity + " " + label,
      measured(counts[severity], "OBSERVED", {
        inputSeqs: openedSeqs[severity],
        caveat:
          "The severity ladder is adapted from the IT SEV model and is tagged INDUSTRY-PRACTICE in the reference contract. There is no event-industry severity standard.",
      }),
      { group: false },
    );

  const chronology: string[][] = [];
  for (const incident of state.incidents) {
    for (const activity of incident.activities) {
      chronology.push([
        String(activity.seq),
        activity.occurredAt,
        incident.id,
        incident.zoneId,
        activity.actor + " (" + activity.role + ")",
        activity.narrative,
      ]);
    }
  }
  chronology.sort((a, b) => Number.parseInt(a[0], 10) - Number.parseInt(b[0], 10));

  return {
    id: "incidents",
    title: "Incidents by severity",
    blurb:
      "Every incident carries a chronology in the ICS-214 shape: one row per notable activity, tagged to a person and a role, ordered by recorded sequence and never edited.",
    figures: [
      severityFigure("S1", "Critical"),
      severityFigure("S2", "Major"),
      severityFigure("S3", "Minor"),
      severityFigure("S4", "Low"),
      numberFigure(
        "incidents.open",
        "Open at basis",
        derivedFromBasis(open, "count of incidents with no close event at or before the basis", basisSeq),
        { group: false },
      ),
      numberFigure(
        "incidents.total",
        "Total opened",
        derivedFromBasis(state.incidents.length, "count of incidents opened at or before the basis", basisSeq),
        { group: false },
      ),
    ],
    tables: [
      {
        id: "incidents.chronology",
        caption: "Activity log, ordered by recorded sequence",
        columns: ["Seq", "Device clock", "Incident", "Zone", "Actor", "Notable activity"],
        rows: chronology,
        footnote:
          "The device clock column is evidence, not an ordering key. Where it runs behind an earlier-recorded row, the after-action chronology flags it; the row stays where the recorded sequence puts it.",
        emptyMessage: "No incident activity was recorded at or before the basis sequence.",
      },
    ],
    chart: null,
    notes: [],
  };
}

function staffingSection(state: ConsoleProjection, basisSeq: number): ReportSection {
  const buckets = state.staffing.buckets;
  let scheduled = 0;
  let standby = 0;
  let planned = 0;
  let unparsed = 0;
  const rows: string[][] = [];
  for (const bucket of buckets) {
    const hours = hoursBetween(bucket.fromHour, bucket.toHour);
    if (hours === null) {
      unparsed += 1;
      rows.push([bucket.role, bucket.fromHour + "-" + bucket.toHour, String(bucket.required), String(bucket.assigned), String(bucket.standby), "unavailable — window not parseable"]);
      continue;
    }
    scheduled += bucket.assigned * hours;
    standby += bucket.standby * hours;
    planned += bucket.required * hours;
    rows.push([
      bucket.role,
      bucket.fromHour + "-" + bucket.toHour,
      String(bucket.required),
      String(bucket.assigned),
      String(bucket.standby),
      String(bucket.assigned * hours),
    ]);
  }

  const hoursMetric = (value: number, what: string): Metric<number> => {
    if (buckets.length === 0) {
      return unavailable("not_measured", "No staffing plan was published at or before the basis sequence.");
    }
    if (unparsed > 0) {
      return unavailable(
        "insufficient_data",
        String(unparsed) + " staffing bucket(s) had an unparseable coverage window, so the total would understate.",
      );
    }
    return measured(value, "DERIVED", {
      formula: "sum over buckets of " + what + " x coverage hours",
      inputSeqs: [basisSeq],
      caveat:
        "SCHEDULED coverage from the staffing plan. It is not clocked time worked, and it must not be used as a basis for billing hours.",
    });
  };

  return {
    id: "staffing",
    title: "Staff hours",
    blurb:
      "Scheduled coverage, taken from the staffing plan in force at the basis sequence. What people were rostered to cover is a different claim from what they worked, and only the first is recorded.",
    figures: [
      numberFigure("staffing.scheduledHours", "Assigned coverage hours", hoursMetric(scheduled, "assigned"), {
        decimals: 1,
        group: false,
        unit: "h",
      }),
      numberFigure("staffing.plannedHours", "Planned coverage hours", hoursMetric(planned, "required"), {
        decimals: 1,
        group: false,
        unit: "h",
      }),
      numberFigure("staffing.standbyHours", "Standby coverage hours", hoursMetric(standby, "standby"), {
        decimals: 1,
        group: false,
        unit: "h",
      }),
      numberFigure(
        "staffing.clockedHours",
        "Clocked hours worked",
        unavailable(
          "not_measured",
          "No shift clock-in or clock-out event exists in the operational stream. Scheduled coverage is not evidence of time worked and is not offered as such.",
        ),
        { decimals: 1, group: false, unit: "h" },
      ),
      numberFigure("staffing.crowdManagers", "Crowd managers required", state.staffing.crowdManagerRequirement, {
        group: false,
      }),
    ],
    tables: [
      {
        id: "staffing.buckets",
        caption: "Coverage by role",
        columns: ["Role", "Window", "Required", "Assigned", "Standby", "Assigned hours"],
        rows,
        emptyMessage: "No staffing plan was published at or before the basis sequence.",
      },
    ],
    chart: null,
    notes: state.staffing.conflicts.map((c) => "Conflict: " + c),
  };
}

function approvalsSection(state: ConsoleProjection, basisSeq: number): ReportSection {
  const ledger = state.ledger;
  const cutoffCount = ledger.cutoffThrough === null ? 0 : 1;

  const rows: string[][] = [];
  if (ledger.cutoffThrough !== null) {
    rows.push([
      "Cutoff approved",
      String(ledger.cutoffThrough),
      ledger.cutoffApprovedBy ?? "not recorded",
      ledger.cutoffAuthority ?? "not recorded",
    ]);
  }
  for (const zone of state.zones) {
    if (zone.stateChangedBy) {
      rows.push([
        "Zone state: " + zone.label + " -> " + zone.state,
        zone.stateReason ?? "no reason recorded",
        zone.stateChangedBy,
        "SAFETY_OFFICER",
      ]);
    }
  }

  return {
    id: "approvals",
    title: "Approvals, with the person who gave them",
    blurb:
      "Some decisions require a named authority rather than a logged-in user. Each one below carries the person who made it and the reason they gave at the time.",
    figures: [
      numberFigure(
        "approvals.cutoffCount",
        "Cutoffs approved",
        derivedFromBasis(cutoffCount, "1 where a cutoff position is in force at the basis, otherwise 0", basisSeq),
        { group: false },
      ),
      textFigure(
        "approvals.cutoffApprover",
        "Cutoff approved by",
        ledger.cutoffApprovedBy === null
          ? unavailable("not_applicable", "No cutoff was approved at or before the basis sequence.")
          : measured(ledger.cutoffApprovedBy, "OBSERVED", { inputSeqs: [basisSeq] }),
        ledger.cutoffAuthority === null ? undefined : "Authority: " + ledger.cutoffAuthority + ".",
      ),
      numberFigure(
        "approvals.policyVersion",
        "Policy version in force",
        state.policyVersion > 0
          ? measured(state.policyVersion, "OBSERVED", { inputSeqs: [basisSeq] })
          : unavailable("not_measured", "No policy version was in force at the basis sequence."),
        { group: false },
      ),
      textFigure(
        "approvals.withdrawalApprover",
        "Inventory withdrawal approved by",
        unavailable(
          "not_measured",
          "The console projection records the withdrawn units but not the authority who approved the withdrawal. The approver is on the event; it does not reach this surface.",
        ),
      ),
    ],
    tables: [
      {
        id: "approvals.log",
        caption: "Decisions requiring a named authority",
        columns: ["Decision", "Subject or reason", "Approved by", "Authority"],
        rows,
        emptyMessage: "No decision requiring a named authority was recorded at or before the basis sequence.",
      },
    ],
    chart: null,
    notes: [],
  };
}

function commsSection(state: ConsoleProjection, basisSeq: number): ReportSection {
  const comms = state.comms;
  let attempted = 0;
  const failedSeqs: number[] = [];
  const manualSeqs: number[] = [];
  const attemptRows: string[][] = [];
  for (const broadcast of comms.broadcasts) {
    for (const attempt of broadcast.attempts) {
      attempted += 1;
      if (attempt.status === "failed") failedSeqs.push(attempt.seq);
      if (attempt.status === "announced_manually") manualSeqs.push(attempt.seq);
      attemptRows.push([
        String(attempt.seq),
        broadcast.id,
        broadcast.audience,
        attempt.status,
        broadcast.adapter ?? "none",
        attempt.detail,
      ]);
    }
  }
  attemptRows.sort((a, b) => Number.parseInt(a[0], 10) - Number.parseInt(b[0], 10));

  return {
    id: "comms",
    title: "Communications",
    blurb:
      "A dispatch adapter accepting a message is not evidence that anybody received it. Attempted, failed, manually announced and acknowledged are recorded separately, a failed attempt stays on the record forever, and confirmed delivery is reported as unavailable because nothing here can confirm it.",
    figures: [
      numberFigure(
        "comms.broadcasts",
        "Broadcasts approved",
        derivedFromBasis(comms.broadcasts.length, "count of approved broadcast drafts", basisSeq),
        { group: false },
      ),
      numberFigure(
        "comms.attempted",
        "Dispatch attempts",
        derivedFromBasis(attempted, "count of attempt records across all broadcasts", basisSeq),
        { group: false },
      ),
      numberFigure(
        "comms.failed",
        "Attempts that failed",
        measured(comms.failed, "OBSERVED", {
          inputSeqs: failedSeqs,
          caveat: "A failed attempt is never removed by a later success.",
        }),
        { group: false },
      ),
      numberFigure(
        "comms.manualAnnouncements",
        "Manual announcements observed",
        measured(comms.manualAnnouncementsObserved, "OBSERVED", {
          inputSeqs: manualSeqs,
          caveat: "Logged by a named observer who watched it happen, in a named zone.",
        }),
        { group: false },
      ),
      numberFigure(
        "comms.acknowledged",
        "Staff script acknowledgements",
        measured(comms.staffAcknowledgements, "OBSERVED", { inputSeqs: [basisSeq] }),
        { group: false },
      ),
      numberFigure(
        "comms.deliveryConfirmed",
        "Deliveries confirmed",
        comms.deliveryConfirmed,
        { group: false },
        "Deliberately not a zero. Nothing in this launch can confirm receipt, and reporting zero would be a claim that nobody received anything.",
      ),
    ],
    tables: [
      {
        id: "comms.attempts",
        caption: "Every dispatch attempt, in recorded order",
        columns: ["Seq", "Broadcast", "Audience", "Status", "Adapter", "Detail"],
        rows: attemptRows,
        emptyMessage: "No dispatch was attempted at or before the basis sequence.",
      },
      {
        id: "comms.broadcastBodies",
        caption: "What each audience was told",
        columns: ["Broadcast", "Audience", "Approved by", "Status", "Body"],
        rows: comms.broadcasts.map((b) => [
          b.id,
          b.audience,
          b.approvedBy ?? "not recorded",
          b.status,
          b.body,
        ]),
        emptyMessage: "No broadcast was approved at or before the basis sequence.",
      },
    ],
    chart: null,
    notes: [],
  };
}

function overridesSection(state: ConsoleProjection, basisSeq: number): ReportSection {
  const exceptions = state.ledger.firmExceptions;
  return {
    id: "overrides",
    title: "Overrides and exceptions",
    blurb:
      "An override is a decision to serve somebody the ordinary rule would not have served. It never extends the contiguous firm frontier, and it is always attributable.",
    figures: [
      numberFigure(
        "overrides.firmExceptions",
        "Promise overrides in force",
        derivedFromBasis(
          exceptions.length,
          "count of firm_exceptions on the ledger at the basis",
          basisSeq,
          "A promise granted by approved override. These are counted separately from the contiguous frontier and never extend it.",
        ),
        { group: false },
      ),
      numberFigure(
        "overrides.staffOverrides",
        "Staff overrides recorded",
        unavailable(
          "not_measured",
          "StaffOverrideRecorded events exist in the catalog but are not surfaced by the console projection, so this report cannot count them. It is not a claim that none occurred.",
        ),
        { group: false },
      ),
    ],
    tables: [
      {
        id: "overrides.list",
        caption: "Credentials served by approved override",
        columns: ["Credential"],
        rows: exceptions.map((code) => [code]),
        emptyMessage: "No promise override was in force at the basis sequence.",
      },
    ],
    chart: null,
    notes: [],
  };
}

function planVsActualSection(state: ConsoleProjection, basisSeq: number): ReportSection {
  const byState = state.inventory.byState;
  const physical = physicalUnits(state);
  const rows: string[][] = [
    [
      "Units on the floor",
      String(byState.expected) + " expected",
      String(physical) + " accounted for",
      String(physical - byState.expected),
    ],
  ];
  for (const bucket of state.staffing.buckets) {
    rows.push([
      "Crew: " + bucket.role,
      String(bucket.required) + " required",
      String(bucket.assigned) + " assigned",
      String(bucket.assigned - bucket.required),
    ]);
  }
  const blocking = state.readiness.gates.filter((g) => g.blocking);
  rows.push([
    "Blocking readiness gates",
    String(blocking.length) + " defined",
    String(blocking.filter((g) => g.satisfied).length) + " satisfied",
    String(blocking.filter((g) => g.satisfied).length - blocking.length),
  ]);

  return {
    id: "plan-vs-actual",
    title: "Plan versus actual",
    blurb:
      "What was planned, what happened, and the gap. The variance column is a difference between two recorded figures and is not a judgement about whether the gap mattered.",
    figures: [
      numberFigure(
        "planvsactual.unitVariance",
        "Unit variance against plan",
        derivedFromBasis(
          physical - byState.expected,
          "units accounted for on the floor - units the brand declared as expected",
          basisSeq,
        ),
        { group: false },
      ),
      numberFigure(
        "planvsactual.readinessSatisfied",
        "Blocking gates satisfied",
        derivedFromBasis(
          blocking.filter((g) => g.satisfied).length,
          "count of blocking readiness gates satisfied at the basis",
          basisSeq,
        ),
        { group: false },
      ),
    ],
    tables: [
      {
        id: "planvsactual.rows",
        caption: "Plan against actual at the basis sequence",
        columns: ["Item", "Planned", "Actual", "Variance"],
        rows,
        emptyMessage: "Nothing was planned or recorded at the basis sequence.",
      },
    ],
    chart: null,
    notes: [],
  };
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export function buildFrozenReport(input: FrozenReportInput): FrozenReport {
  const state = consoleStateOf(input.basis);
  const basisSeq = input.version.basisSeq;

  if (input.basis.requestedSeq !== basisSeq) {
    throw new ReportBuildError(
      "The basis snapshot was read at sequence " +
        String(input.basis.requestedSeq) +
        " but the report version is frozen at " +
        String(basisSeq) +
        ". A frozen report is built from its own basis or not at all.",
    );
  }
  for (const envelope of input.ladder) {
    if (envelope.requestedSeq > basisSeq) {
      throw new ReportBuildError(
        "A sample at sequence " +
          String(envelope.requestedSeq) +
          " is later than the basis sequence " +
          String(basisSeq) +
          ". A frozen report cannot contain a fact that had not happened when it was frozen.",
      );
    }
  }

  const attendance = buildAttendance(input.ladder);
  const sections: ReportSection[] = [
    attendanceSection(state, input.ladder, basisSeq),
    queueSection(state, basisSeq),
    waitSection(state),
    inventorySection(state, basisSeq),
    ledgerSection(state, basisSeq),
    incidentsSection(state, basisSeq),
    staffingSection(state, basisSeq),
    approvalsSection(state, basisSeq),
    commsSection(state, basisSeq),
    overridesSection(state, basisSeq),
    planVsActualSection(state, basisSeq),
  ];

  const aar = buildAfterActionReport(state, basisSeq, input.authored, attendance.length);

  const meta: FrozenReportMeta = {
    launchId: state.launchId,
    launchName: state.name,
    version: input.version.version,
    basisSeq,
    projectorVersion: input.basis.projectorVersion,
    frozenAtSeq: input.version.frozenAtSeq,
    frozenAt: input.version.frozenAt,
    signatory: input.version.signatory,
    authority: input.version.authority,
    reason: input.version.reason,
    supersedes: input.version.supersedes,
    recordedDigest: input.version.contentDigest,
    ladderSeqs: input.ladder.map((e) => e.requestedSeq).sort((a, b) => a - b),
    phaseAtBasis: state.phase,
  };

  const charts: ReportChartData = {
    attendance,
    wait: state.waitMinutes,
    inventory: PHYSICAL_STATES.map((key) => ({ state: key, units: state.inventory.byState[key] })),
  };

  // The origin of the read is not part of the document. The same content read
  // from the API and from the fixture is the same document and digests the same.
  const digest = contentDigest({ meta, sections, attendance, charts, aar });

  return { meta, sections, attendance, charts, aar, contentDigest: digest, origin: input.basis.origin };
}

export const REPORT_AUDIENCE: AsOfRequest["audience"] = "auditor";

/**
 * Read exactly what a frozen report is allowed to read.
 *
 * The parameter type is `FrozenReportSource`, which has no method returning
 * current state. That is the enforcement: this function could not query a live
 * projection if it wanted to.
 */
export async function loadFrozenReport(
  source: FrozenReportSource,
  launchId: string,
  version: ReportVersionRecord,
  authored: AuthoredAar,
  firstSeq = 1,
): Promise<FrozenReport> {
  const audience = REPORT_AUDIENCE;
  const ladderSeqs = sampleLadder(firstSeq, version.basisSeq);
  const basis = await source.asOf({ launchId, audience, seq: version.basisSeq });
  const ladder = await Promise.all(
    ladderSeqs.map((seq) => source.asOf({ launchId, audience, seq })),
  );
  return buildFrozenReport({ version, basis, ladder, authored });
}
