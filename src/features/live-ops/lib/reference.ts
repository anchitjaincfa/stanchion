/**
 * Reference values shown beside operator decisions.
 *
 * Every entry mirrors `contracts/reference/*.json` and keeps its provenance
 * tag and source with it. These are EDUCATION printed next to a judgement, not
 * instrumentation: Stanchion does not measure density and must not ask staff to
 * eyeball persons per square metre as though it did.
 *
 * Mirrored rather than imported so that a feature surface cannot accidentally
 * mutate the frozen contract documents. If a figure here ever disagrees with
 * `contracts/reference`, the contract wins.
 */
import type { IncidentSeverity, ZoneState } from "../../../contracts/events";
import type { ProvenanceTag } from "../../../kernel/ports/provenance";

export interface DensityBand {
  readonly value: number;
  readonly label: string;
  readonly state: ZoneState;
  readonly note?: string;
}

export interface DensityMethod {
  readonly id: "still_persons_per_sq_m" | "fruin_sq_ft_per_person";
  readonly label: string;
  readonly unit: string;
  readonly provenance: ProvenanceTag;
  readonly source: string;
  readonly bands: readonly DensityBand[];
  readonly caveat?: string;
}

/** Source: contracts/reference/crowd-density.json */
export const DENSITY_METHODS: readonly DensityMethod[] = [
  {
    id: "still_persons_per_sq_m",
    label: "Still (persons/m²)",
    unit: "persons per m²",
    provenance: "STANDARD",
    source: "Prof. G. Keith Still, crowd science — gkstill.com",
    bands: [
      { value: 2.0, label: "Static crowd guidance limit", state: "open" },
      {
        value: 2.5,
        label: "Critical density",
        state: "constrained",
        note: "Between 2 and 3 p/m² flow rate begins to FALL as density rises. That inversion is the key operational fact.",
      },
      { value: 4.0, label: "Moving queue upper guidance", state: "constrained" },
      { value: 4.7, label: "Green Guide standing terrace max", state: "hold" },
      { value: 5.0, label: "Practical upper limit", state: "hold" },
      {
        value: 5.5,
        label: "High risk — crush region",
        state: "evacuate",
        note: "Flagged HIGH RISK; progressive crowd collapse risk.",
      },
    ],
  },
  {
    id: "fruin_sq_ft_per_person",
    label: "Fruin (ft²/person)",
    unit: "ft² per person",
    provenance: "STANDARD",
    source: "J.J. Fruin, pedestrian queuing level-of-service, TRB 1971",
    caveat:
      "Fruin's A–F level-of-service letter grades were not verified in research and are deliberately absent. Do not render letter grades.",
    bands: [
      { value: 20, label: "Free movement", state: "open" },
      { value: 10, label: "Movement on an excuse-me basis", state: "open" },
      { value: 7, label: "Restricted, shuffling movement", state: "constrained" },
      { value: 5, label: "Standing without touching; little movement", state: "constrained" },
      { value: 3, label: "Involuntary body contact begins", state: "hold" },
      { value: 2, label: "Potentially dangerous crowd forces begin", state: "evacuate" },
      { value: 1.5, label: "Individual control of movement impossible", state: "evacuate" },
    ],
  },
];

export const ZONE_STATE_MEANING: Readonly<Record<ZoneState, string>> = {
  open: "Normal flow. No intervention.",
  constrained: "Flow degrading. Meter entry; brief the line.",
  hold: "Stop admitting into this zone until density falls.",
  evacuate: "Clear the zone. Escalate to authorities.",
};

export const ZONE_STATE_NOTE =
  "Zone state is an operator judgement recorded with actor, authority and reason. " +
  "The density bands are shown as education alongside the choice. Stanchion does not " +
  "measure density and does not ask staff to eyeball persons/m² as if it were instrumentation.";

// ---- Incident severity ----------------------------------------------------

export interface SeverityLevel {
  readonly id: IncidentSeverity;
  readonly label: string;
  readonly meaning: string;
  readonly response: string;
}

/** Source: contracts/reference/incident.json */
export const SEVERITY_LEVELS: readonly SeverityLevel[] = [
  {
    id: "S1",
    label: "Critical",
    meaning: "Life safety at risk. Full-scale emergency.",
    response: "Immediate all-hands, day or night. Escalate externally at once.",
  },
  {
    id: "S2",
    label: "Major",
    meaning: "Crowd surge, medical emergency, evacuation-adjacent.",
    response: "Response within the hour. Event lead informed.",
  },
  {
    id: "S3",
    label: "Minor",
    meaning: "Barrier breach, minor injury, queue overflow.",
    response: "Handled in normal operations flow.",
  },
  {
    id: "S4",
    label: "Low",
    meaning: "Lost-child inquiry resolved, minor complaint.",
    response: "Logged; no escalation.",
  },
];

export const SEVERITY_PROVENANCE: ProvenanceTag = "INDUSTRY-PRACTICE";

export const SEVERITY_CAVEAT =
  "No event-industry severity standard exists. This ladder is adapted from the IT SEV model " +
  "and is labelled as such rather than presented as an event-safety standard.";

export const ESCALATION_CHAIN: readonly { readonly id: string; readonly label: string; readonly detail: string }[] = [
  { id: "line_staff", label: "Line staff", detail: "First observation. Records the entry, does not decide severity alone." },
  {
    id: "line_captain_or_crowd_manager",
    label: "Line captain / crowd manager",
    detail: "Owns zone state and metering. Escalates S2 and above.",
  },
  {
    id: "event_lead_incident_commander",
    label: "Event lead (incident commander)",
    detail: "Owns the operational period. Authorises holds, cutoffs and external contact.",
  },
  {
    id: "external_police_ems_fire",
    label: "External — police / EMS / fire",
    detail: "Command transfers on arrival. Stanchion records; it does not direct.",
  },
];

export const ICS_214_BASIS =
  "FEMA/NIMS ICS-214 Activity Log. Ordered by recorded launch sequence, never by device clock. " +
  "Append-only: corrections are new entries, never edits.";

// ---- Throughput -----------------------------------------------------------

export interface ThroughputMethod {
  readonly id: string;
  readonly label: string;
  readonly low: number;
  readonly high: number;
  readonly provenance: ProvenanceTag;
  readonly source?: string;
  readonly isBottleneckFloor?: boolean;
  readonly note?: string;
}

/** Source: contracts/reference/throughput.json */
export const THROUGHPUT_METHODS: readonly ThroughputMethod[] = [
  {
    id: "manual_visual_check",
    label: "Manual visual ticket check",
    low: 5,
    high: 6,
    provenance: "INDUSTRY-PRACTICE",
    source: "ticketing industry guidance",
  },
  { id: "qr_handheld_scan", label: "QR / barcode handheld scan", low: 10, high: 20, provenance: "INDUSTRY-PRACTICE" },
  { id: "turnstile_barcode", label: "Turnstile + barcode scanner", low: 20, high: 25, provenance: "INDUSTRY-PRACTICE" },
  { id: "rfid_wristband_tap", label: "RFID wristband tap", low: 15, high: 25, provenance: "INDUSTRY-PRACTICE" },
  { id: "automated_speed_gate", label: "Automated speed gate", low: 45, high: 50, provenance: "INDUSTRY-PRACTICE" },
  {
    id: "bag_check_magnetometer",
    label: "Bag check + magnetometer (TSA-style)",
    low: 2.75,
    high: 3.3,
    provenance: "STANDARD",
    source: "GAO-07-299, 165–200 passengers/hour/lane",
    isBottleneckFloor: true,
    note: "Wherever a bag check exists in the path, this is the binding constraint. Compute it separately and use the bottleneck.",
  },
];

export const CLOSE_CUSHION_MINUTES = { value: 15, provenance: "ESTIMATE" as ProvenanceTag, configurable: true };

export const THROUGHPUT_MODEL_CAVEAT =
  "Little's Law is a steady-state approximation and breaks down during a doors-open pulse. " +
  "Evaluated in 5-minute buckets and always reported as a range, never as an ETA.";
