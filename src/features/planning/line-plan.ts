/**
 * The zone graph as a whole: totals, linear footage, overflow headroom and the
 * publication gate.
 *
 * A total is only publishable when every segment it sums is publishable. A
 * partial sum presented as a total is how a line plan quietly claims capacity
 * it never measured.
 */
import type { ZoneSpec } from "../../contracts/commands";
import type { ZoneType } from "../../contracts/events";
import type { Metric } from "../../kernel/ports/provenance";
import { isMeasured, measured, unavailable } from "../../kernel/ports/provenance";
import type { SegmentCapacity } from "./capacity";
import { computeSegmentCapacity, nfpaFactorFor } from "./capacity";
import { CROWD_DENSITY } from "./reference";
import { UNIT, fmtInt } from "./units";

export const ZONE_TYPES: readonly ZoneType[] = [
  "entry",
  "switchback",
  "overflow",
  "accessible",
  "media_pen",
  "sales_floor",
  "exit",
];

export const ZONE_TYPE_LABEL: Record<ZoneType, string> = {
  entry: "Entry",
  switchback: "Switchback",
  overflow: "Overflow",
  accessible: "Accessible",
  media_pen: "Media pen",
  sales_floor: "Sales floor",
  exit: "Exit",
};

/** The segments a queuing guest physically stands in before the door. */
export const QUEUE_PATH_TYPES: readonly ZoneType[] = ["entry", "switchback", "overflow", "accessible"];

export function isQueuePath(type: ZoneType): boolean {
  return QUEUE_PATH_TYPES.indexOf(type) >= 0;
}

// ---- validation -----------------------------------------------------------

export interface GraphFinding {
  readonly zoneId: string | null;
  readonly field: string;
  readonly message: string;
}

export interface ZoneGraphValidation {
  readonly publishable: boolean;
  readonly blockers: readonly GraphFinding[];
  readonly warnings: readonly GraphFinding[];
}

/**
 * A zone graph is publishable only when every segment carries the dimensions
 * its capacity method needs and the links resolve. A blocker is not advice.
 */
export function validateZoneGraph(zones: readonly ZoneSpec[]): ZoneGraphValidation {
  const blockers: GraphFinding[] = [];
  const warnings: GraphFinding[] = [];

  if (zones.length === 0) {
    blockers.push({ zoneId: null, field: "zones", message: "The zone graph has no segments." });
    return { publishable: false, blockers, warnings };
  }

  const ids = new Set<string>();
  for (const z of zones) {
    if (ids.has(z.id)) {
      blockers.push({ zoneId: z.id, field: "id", message: "Duplicate segment id “" + z.id + "”." });
    }
    ids.add(z.id);
  }

  for (const z of zones) {
    if (z.label.trim() === "") {
      blockers.push({ zoneId: z.id, field: "label", message: "Segment has no label." });
    }
    if (!Number.isFinite(z.areaSqFt) || z.areaSqFt <= 0) {
      blockers.push({
        zoneId: z.id,
        field: "areaSqFt",
        message:
          "Usable area (" + UNIT.sqFt + ") is missing for “" + z.label + "”. " +
          "Capacity cannot be computed, so the graph cannot be published.",
      });
    }
    if (!Number.isFinite(z.capacityParam) || z.capacityParam <= 0) {
      blockers.push({
        zoneId: z.id,
        field: "capacityParam",
        message: "No capacity parameter selected for “" + z.label + "”.",
      });
    }
    if (z.lengthFt !== undefined && (!Number.isFinite(z.lengthFt) || z.lengthFt <= 0)) {
      blockers.push({
        zoneId: z.id,
        field: "lengthFt",
        message: "Recorded length for “" + z.label + "” is not a positive number of " + UNIT.ft + ".",
      });
    }
    for (const target of z.downstream) {
      if (target === z.id) {
        blockers.push({ zoneId: z.id, field: "downstream", message: "“" + z.label + "” links to itself." });
      } else if (!ids.has(target)) {
        blockers.push({
          zoneId: z.id,
          field: "downstream",
          message: "“" + z.label + "” links downstream to unknown segment “" + target + "”.",
        });
      }
    }
    if (z.type !== "exit" && z.downstream.length === 0) {
      blockers.push({
        zoneId: z.id,
        field: "downstream",
        message: "“" + z.label + "” has no downstream segment; the line terminates outside the plan.",
      });
    }
    if (z.capacityMethod === "nfpa_occupant_load" && nfpaFactorFor(z.capacityParam) === null) {
      warnings.push({
        zoneId: z.id,
        field: "capacityParam",
        message:
          "“" + z.label + "” uses an NFPA occupant load factor that is not one of the published " +
          "Table 7.3.1.2 values. Confirm the factor with the authority having jurisdiction.",
      });
    }
    if (z.type === "switchback" && !z.requiresAttendant) {
      warnings.push({
        zoneId: z.id,
        field: "requiresAttendant",
        message:
          "“" + z.label + "” is a switchback with no attendant. Switchbacks need an attendant at merge " +
          "points; a serpentine is the self-managing alternative.",
      });
    }
    if (isQueuePath(z.type) && z.lengthFt === undefined) {
      warnings.push({
        zoneId: z.id,
        field: "lengthFt",
        message: "“" + z.label + "” has no recorded length, so it cannot contribute to linear footage.",
      });
    }
  }

  const types = new Set<ZoneType>(zones.map((z) => z.type));
  if (!types.has("entry")) {
    blockers.push({ zoneId: null, field: "type", message: "The graph has no entry segment." });
  }
  if (!types.has("exit")) {
    blockers.push({ zoneId: null, field: "type", message: "The graph has no exit segment." });
  }
  if (!types.has("accessible")) {
    warnings.push({
      zoneId: null,
      field: "type",
      message:
        "No accessible segment. An accessible queue or entrance option is industry practice under " +
        "ADA Title III and is not optional in a plan you intend to defend.",
    });
  }
  if (!types.has("overflow")) {
    warnings.push({
      zoneId: null,
      field: "type",
      message: "No overflow segment. There is nowhere modelled for arrivals beyond the barricaded line.",
    });
  }

  return { publishable: blockers.length === 0, blockers, warnings };
}

// ---- totals ---------------------------------------------------------------

function sumCapacities(
  segments: readonly SegmentCapacity[],
  what: string,
): Metric<number> {
  if (segments.length === 0) {
    return unavailable("not_applicable", "No segments of this kind are in the plan.");
  }
  const missing = segments.filter((s) => !isMeasured(s.capacity));
  if (missing.length > 0) {
    return unavailable(
      "insufficient_data",
      what + " cannot be totalled: " + missing.length + " segment(s) have no computable capacity (" +
        missing.map((s) => s.label).join(", ") + "). A partial sum would overstate what was measured.",
    );
  }
  let total = 0;
  const parts: string[] = [];
  for (const s of segments) {
    if (isMeasured(s.capacity)) {
      total += s.capacity.value;
      parts.push(fmtInt(s.capacity.value) + " (" + s.label + ", " + s.methodLabel + ")");
    }
  }
  return measured(total, "DERIVED", {
    formula: parts.join(" + ") + " = " + fmtInt(total) + " " + UNIT.people,
    caveat:
      "Each term uses the single method selected for that segment. Methods are never blended, and the " +
      "total is a design figure, not an authorised occupant load.",
  });
}

export interface OverflowAssessment {
  readonly kind: "unassessed" | "within_plan" | "shortfall";
  readonly headroom: Metric<number>;
  readonly headline: string;
  readonly detail: string;
  readonly constrainingZoneId: string | null;
}

function assessOverflow(
  queuePath: readonly SegmentCapacity[],
  queuePathCapacity: Metric<number>,
  expectedPeakArrivals: Metric<number>,
): OverflowAssessment {
  if (!isMeasured(queuePathCapacity) || !isMeasured(expectedPeakArrivals)) {
    return {
      kind: "unassessed",
      headroom: unavailable(
        "insufficient_data",
        "Either the queue-path capacity or the expected peak arrivals is unavailable.",
      ),
      headline: "Overflow not assessed",
      detail:
        "Without both a queue-path capacity and an expected peak arrival figure there is no headroom " +
        "to report. This is not a statement that the plan is adequate.",
      constrainingZoneId: null,
    };
  }

  let smallest: SegmentCapacity | null = null;
  let smallestValue = Number.POSITIVE_INFINITY;
  for (const s of queuePath) {
    const cap = s.capacity;
    if (!isMeasured(cap)) continue;
    if (cap.value < smallestValue) {
      smallestValue = cap.value;
      smallest = s;
    }
  }

  const headroomValue = queuePathCapacity.value - expectedPeakArrivals.value;
  const headroom = measured(headroomValue, "DERIVED", {
    formula:
      "queue_path_capacity − expected_peak_arrivals = " +
      fmtInt(queuePathCapacity.value) + " − " + fmtInt(expectedPeakArrivals.value) + " = " +
      fmtInt(headroomValue) + " " + UNIT.people,
    caveat:
      "Expected peak arrivals is an ESTIMATE. Headroom inherits that uncertainty and is not a safety margin.",
  });

  if (headroomValue < 0) {
    return {
      kind: "shortfall",
      headroom,
      headline: "OVERFLOW: the modelled arrivals do not fit the modelled line",
      detail:
        "The queue path holds " + fmtInt(queuePathCapacity.value) + " " + UNIT.people + " at the selected " +
        "methods, against an estimate of " + fmtInt(expectedPeakArrivals.value) + " arriving at peak. " +
        fmtInt(Math.abs(headroomValue)) + " " + UNIT.people + " have nowhere in this plan to stand. " +
        "Add overflow area, meter arrivals, or revise the estimate — and record which you chose.",
      constrainingZoneId: smallest ? smallest.zoneId : null,
    };
  }
  return {
    kind: "within_plan",
    headroom,
    headline: "Modelled arrivals fit the modelled line",
    detail:
      "Headroom of " + fmtInt(headroomValue) + " " + UNIT.people + " against an ESTIMATE of peak arrivals. " +
      "The narrowest queue-path segment is the constraint under surge, not the total.",
    constrainingZoneId: smallest ? smallest.zoneId : null,
  };
}

export interface LinePlan {
  readonly segments: readonly SegmentCapacity[];
  readonly byId: Readonly<Record<string, SegmentCapacity | undefined>>;
  readonly totalCapacity: Metric<number>;
  readonly queuePathCapacity: Metric<number>;
  readonly linearFeet: Metric<number>;
  readonly overflow: OverflowAssessment;
  readonly validation: ZoneGraphValidation;
  readonly singleFileLinearFtPerPerson: Metric<number>;
}

export function buildLinePlan(
  zones: readonly ZoneSpec[],
  expectedPeakArrivals: Metric<number>,
): LinePlan {
  const segments = zones.map(computeSegmentCapacity);
  const byId: Record<string, SegmentCapacity> = {};
  for (const s of segments) byId[s.zoneId] = s;

  const queuePathZones = zones.filter((z) => isQueuePath(z.type));
  const queuePathSegments = segments.filter((s) => {
    const z = zones.find((zone) => zone.id === s.zoneId);
    return z !== undefined && isQueuePath(z.type);
  });

  const totalCapacity = sumCapacities(segments, "Total line capacity");
  const queuePathCapacity = sumCapacities(queuePathSegments, "Queue-path capacity");

  const missingLength = queuePathZones.filter((z) => z.lengthFt === undefined);
  const linearTotal = queuePathZones.reduce((acc, z) => acc + (z.lengthFt ?? 0), 0);
  const linearFeet: Metric<number> = missingLength.length > 0
    ? unavailable(
        "insufficient_data",
        "Linear footage cannot be totalled: " + missingLength.length + " queue-path segment(s) have no " +
          "recorded length (" + missingLength.map((z) => z.label).join(", ") + ").",
      )
    : measured(linearTotal, "DERIVED", {
        formula:
          queuePathZones.map((z) => fmtInt(z.lengthFt ?? 0) + " (" + z.label + ")").join(" + ") +
          " = " + fmtInt(linearTotal) + " " + UNIT.ft,
        caveat: "Queue-path segments only. Sales floor, media pen and exit are not queue length.",
      });

  const defaults = CROWD_DENSITY.planningDefaults.singleFileLinearFtPerPerson;

  return {
    segments,
    byId,
    totalCapacity,
    queuePathCapacity,
    linearFeet,
    overflow: assessOverflow(queuePathSegments, queuePathCapacity, expectedPeakArrivals),
    validation: validateZoneGraph(zones),
    singleFileLinearFtPerPerson: measured(defaults.value, defaults.provenance, {
      source: "contracts/reference/crowd-density.json",
      caveat: defaults.note ?? defaults.caveat,
    }),
  };
}
