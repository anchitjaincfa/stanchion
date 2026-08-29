/**
 * Staffing coverage, the NFPA crowd-manager requirement, the security guidance
 * range and the cost roll-up.
 *
 * The two safety-adjacent numbers on this page are NOT the same kind of thing
 * and this module keeps them apart on purpose:
 *
 *   crowdManagerRequirement  STANDARD          NFPA 101, a fire/life-safety
 *                                              requirement with a fixed ratio.
 *   securityGuidanceRange    INDUSTRY-PRACTICE a sourced range of vendor
 *                                              practice. Not law. It yields a
 *                                              RANGE and a prompt for a named
 *                                              human to sign off the actual
 *                                              number.
 *
 * There is deliberately no function in this file that turns a risk score into a
 * guard headcount. Presenting "you need 14 guards" with the authority of the
 * crowd-manager calculation would be the single most damaging thing this screen
 * could do.
 */
import type { Metric } from "../../kernel/ports/provenance";
import { measured, unavailable } from "../../kernel/ports/provenance";
import type { StaffingProjection } from "../../contracts/projections";
import type { CrewShift, StaffingRequirement } from "./model";
import { isCovering } from "./model";
import type { RoleId } from "./reference";
import {
  CROWD_MANAGER_REQUIREMENT,
  DAY_RATES,
  ROLE_ORDER,
  SECURITY_GUIDANCE,
  hourlyBand,
  isSafetyRole,
  roleRef,
  securityBand,
} from "./reference";
import type { HourBucket, Interval } from "./time";
import { buildHourBuckets, durationHours, overlapsHalfOpen, toInterval } from "./time";

// ---------------------------------------------------------------------------
// NFPA 101 crowd managers. A STANDARD, applied to a stated occupant load.
// ---------------------------------------------------------------------------

/**
 * NFPA 101 SS12.7.6 / SS13.7.6: one trained crowd manager per 250 occupants,
 * required once the occupant load exceeds 250, with a floor of one trained crowd
 * manager for an indoor assembly occupancy with 50 or more people present.
 *
 * Occupant load is the number of people present at once. It is NOT the number of
 * people who checked in across the day, and conflating the two is how a drop
 * with 684 cumulative arrivals gets staffed as though 684 people were inside.
 */
export const CROWD_MANAGER_ASSEMBLY_FLOOR = 50;

export function crowdManagerCount(occupantLoad: number): number {
  if (!Number.isFinite(occupantLoad) || occupantLoad < CROWD_MANAGER_ASSEMBLY_FLOOR) return 0;
  const perOccupants = CROWD_MANAGER_REQUIREMENT.ratio.perOccupants;
  const managers = CROWD_MANAGER_REQUIREMENT.ratio.managers;
  if (perOccupants <= 0) return 0;
  const byRatio = Math.ceil((occupantLoad * managers) / perOccupants);
  return Math.max(1, byRatio);
}

export function crowdManagerRequirement(occupantLoad: Metric<number>): Metric<number> {
  if (occupantLoad.kind !== "measured") {
    return unavailable(
      "insufficient_data",
      "No occupant load has been published, so the NFPA crowd-manager requirement cannot be stated. " +
        CROWD_MANAGER_REQUIREMENT.minimumTrigger,
    );
  }
  return measured(crowdManagerCount(occupantLoad.value), CROWD_MANAGER_REQUIREMENT.provenance, {
    source: CROWD_MANAGER_REQUIREMENT.source,
    formula:
      "max(1, ceil(occupantLoad * " +
      String(CROWD_MANAGER_REQUIREMENT.ratio.managers) +
      " / " +
      String(CROWD_MANAGER_REQUIREMENT.ratio.perOccupants) +
      ")) once occupant load >= " +
      String(CROWD_MANAGER_ASSEMBLY_FLOOR) +
      "; 0 below that",
    caveat:
      CROWD_MANAGER_REQUIREMENT.minimumTrigger +
      " " +
      CROWD_MANAGER_REQUIREMENT.note +
      " Occupant load is people present at once, not cumulative arrivals.",
  });
}

// ---------------------------------------------------------------------------
// Security guidance. A sourced RANGE plus a human sign-off. Never a headcount.
// ---------------------------------------------------------------------------

export interface GuardRange {
  readonly low: number;
  readonly high: number;
}

/**
 * The published band, applied to a stated attendance basis, as a RANGE.
 *
 * The range is the whole point. The caller renders it beside a sign-off control
 * and the actual number comes from a named person, not from here.
 */
export function securityGuidanceRange(
  riskBand: string,
  basisAttendees: number,
): Metric<GuardRange> {
  const band = securityBand(riskBand);
  if (band === null) {
    return unavailable(
      "not_applicable",
      "No risk band has been selected, so no guidance range applies. " + SECURITY_GUIDANCE.caveat,
    );
  }
  if (!Number.isFinite(basisAttendees) || basisAttendees <= 0) {
    return unavailable(
      "insufficient_data",
      "No attendance basis has been recorded for the security guidance range.",
    );
  }
  const low = band.attendeesPerGuardLight > 0
    ? Math.ceil(basisAttendees / band.attendeesPerGuardLight)
    : 0;
  const high = band.attendeesPerGuardHeavy > 0
    ? Math.ceil(basisAttendees / band.attendeesPerGuardHeavy)
    : 0;
  return measured({ low, high }, SECURITY_GUIDANCE.provenance, {
    source: "contracts/reference/staffing.json securityRatioGuidance, band " + band.risk,
    formula:
      "ceil(" +
      String(basisAttendees) +
      " / " +
      String(band.attendeesPerGuardLight) +
      ") to ceil(" +
      String(basisAttendees) +
      " / " +
      String(band.attendeesPerGuardHeavy) +
      ")",
    caveat: SECURITY_GUIDANCE.caveat,
  });
}

// ---------------------------------------------------------------------------
// Coverage grid
// ---------------------------------------------------------------------------

export interface CoverageCell {
  readonly role: RoleId;
  readonly bucketIndex: number;
  readonly fromHour: string;
  readonly toHour: string;
  readonly required: number;
  readonly assigned: number;
  readonly standby: number;
  readonly shortfall: number;
}

export interface CoverageRow {
  readonly role: RoleId;
  readonly label: string;
  readonly safetyRole: boolean;
  readonly cells: readonly CoverageCell[];
  readonly peakRequired: number;
  readonly peakAssigned: number;
  readonly standbyPool: number;
  readonly worstShortfall: number;
}

export interface CoverageResult {
  readonly buckets: readonly HourBucket[];
  readonly rows: readonly CoverageRow[];
  readonly cells: readonly CoverageCell[];
  readonly conflicts: readonly string[];
  readonly shortRoles: readonly RoleId[];
  readonly totalShortfall: number;
  readonly offsetMinutes: number;
}

export interface CoverageInput {
  readonly requirements: readonly StaffingRequirement[];
  readonly shifts: readonly CrewShift[];
  /** Fixed UTC offset the grid is rendered in, e.g. -420 for Los Angeles in September. */
  readonly offsetMinutes: number;
}

/**
 * Counting rules, stated because they are a product decision rather than a fact.
 *
 * - A REQUIREMENT applies to an hour if it overlaps that hour at all. Partial
 *   cover of an hour still means the hour needs people.
 * - A SHIFT counts as assigned for an hour only if it covers the WHOLE hour.
 *   Someone who leaves at half past is not cover for the hour.
 *
 * Both rules bias towards showing a gap rather than hiding one.
 */
function requirementAppliesToBucket(window: Interval, bucket: HourBucket): boolean {
  return overlapsHalfOpen(window, { startMs: bucket.startMs, endMs: bucket.endMs });
}

function shiftCoversBucket(window: Interval, bucket: HourBucket): boolean {
  return window.startMs <= bucket.startMs && window.endMs >= bucket.endMs;
}

export function buildCoverage(input: CoverageInput): CoverageResult {
  const conflicts: string[] = [];

  const requirementWindows = new Map<string, Interval>();
  for (const requirement of input.requirements) {
    const window = toInterval(requirement.fromHour, requirement.toHour);
    if (window === null) {
      conflicts.push(
        "Requirement " + requirement.id + " has an unusable window (" +
          requirement.fromHour + " to " + requirement.toHour + ").",
      );
      continue;
    }
    requirementWindows.set(requirement.id, window);
  }

  const shiftWindows = new Map<string, Interval>();
  for (const shift of input.shifts) {
    const window = toInterval(shift.callTime, shift.endTime);
    if (window === null) {
      conflicts.push(
        "Shift " + shift.id + " (" + shift.person + ") has an unusable window (" +
          shift.callTime + " to " + shift.endTime + ").",
      );
      continue;
    }
    shiftWindows.set(shift.id, window);
  }

  // Overlapping requirement windows for one role would double-count. Flag rather
  // than silently pick one.
  for (let i = 0; i < input.requirements.length; i += 1) {
    for (let j = i + 1; j < input.requirements.length; j += 1) {
      const a = input.requirements[i];
      const b = input.requirements[j];
      if (a.role !== b.role) continue;
      const wa = requirementWindows.get(a.id);
      const wb = requirementWindows.get(b.id);
      if (wa === undefined || wb === undefined) continue;
      if (overlapsHalfOpen(wa, wb)) {
        conflicts.push(
          "Requirements " + a.id + " and " + b.id + " for " + roleRef(a.role).label +
            " overlap; the required counts are being summed.",
        );
      }
    }
  }

  // A person double-booked across two live shifts. Half-open, so a clean handover
  // at the top of the hour is not a conflict.
  for (let i = 0; i < input.shifts.length; i += 1) {
    for (let j = i + 1; j < input.shifts.length; j += 1) {
      const a = input.shifts[i];
      const b = input.shifts[j];
      if (a.personId !== b.personId) continue;
      if (!isCovering(a.status) || !isCovering(b.status)) continue;
      const wa = shiftWindows.get(a.id);
      const wb = shiftWindows.get(b.id);
      if (wa === undefined || wb === undefined) continue;
      if (overlapsHalfOpen(wa, wb)) {
        conflicts.push(
          a.person + " is double-booked: " + a.id + " (" + roleRef(a.role).label + ") overlaps " +
            b.id + " (" + roleRef(b.role).label + ").",
        );
      }
    }
  }

  let spanStart = Number.POSITIVE_INFINITY;
  let spanEnd = Number.NEGATIVE_INFINITY;
  for (const window of requirementWindows.values()) {
    if (window.startMs < spanStart) spanStart = window.startMs;
    if (window.endMs > spanEnd) spanEnd = window.endMs;
  }
  for (const window of shiftWindows.values()) {
    if (window.startMs < spanStart) spanStart = window.startMs;
    if (window.endMs > spanEnd) spanEnd = window.endMs;
  }

  const buckets =
    spanStart === Number.POSITIVE_INFINITY || spanEnd === Number.NEGATIVE_INFINITY
      ? []
      : buildHourBuckets(spanStart, spanEnd, input.offsetMinutes);

  const roleSet = new Set<RoleId>();
  for (const requirement of input.requirements) roleSet.add(requirement.role);
  for (const shift of input.shifts) roleSet.add(shift.role);
  const roles = ROLE_ORDER.filter((role) => roleSet.has(role));

  const cells: CoverageCell[] = [];
  const rows: CoverageRow[] = [];
  const shortRoles: RoleId[] = [];
  let totalShortfall = 0;

  for (const role of roles) {
    const roleRequirements = input.requirements.filter((r) => r.role === role);
    const roleShifts = input.shifts.filter((s) => s.role === role);
    const roleCells: CoverageCell[] = [];
    let peakRequired = 0;
    let peakAssigned = 0;
    let worstShortfall = 0;

    for (const bucket of buckets) {
      let required = 0;
      for (const requirement of roleRequirements) {
        const window = requirementWindows.get(requirement.id);
        if (window === undefined) continue;
        if (requirementAppliesToBucket(window, bucket)) required += requirement.count;
      }

      let assigned = 0;
      let standby = 0;
      for (const shift of roleShifts) {
        const window = shiftWindows.get(shift.id);
        if (window === undefined) continue;
        if (!isCovering(shift.status)) continue;
        if (!shiftCoversBucket(window, bucket)) continue;
        if (shift.standby) standby += 1;
        else assigned += 1;
      }

      const shortfall = Math.max(0, required - assigned);
      const cell: CoverageCell = {
        role,
        bucketIndex: bucket.index,
        fromHour: bucket.fromHour,
        toHour: bucket.toHour,
        required,
        assigned,
        standby,
        shortfall,
      };
      roleCells.push(cell);
      cells.push(cell);
      if (required > peakRequired) peakRequired = required;
      if (assigned > peakAssigned) peakAssigned = assigned;
      if (shortfall > worstShortfall) worstShortfall = shortfall;
      totalShortfall += shortfall;
    }

    const standbyPool = roleShifts.filter(
      (shift) => shift.standby && isCovering(shift.status),
    ).length;

    if (worstShortfall > 0) shortRoles.push(role);

    rows.push({
      role,
      label: roleRef(role).label,
      safetyRole: isSafetyRole(role),
      cells: roleCells,
      peakRequired,
      peakAssigned,
      standbyPool,
      worstShortfall,
    });
  }

  return {
    buckets,
    rows,
    cells,
    conflicts,
    shortRoles,
    totalShortfall,
    offsetMinutes: input.offsetMinutes,
  };
}

/** Roles whose peak requirement is not met at some point in the day. */
export function shortSafetyRoles(coverage: CoverageResult): readonly RoleId[] {
  return coverage.shortRoles.filter((role) => isSafetyRole(role));
}

// ---------------------------------------------------------------------------
// Cost roll-up. ESTIMATE, always.
// ---------------------------------------------------------------------------

export interface CostLine {
  readonly role: RoleId;
  readonly label: string;
  readonly shiftCount: number;
  readonly hours: number;
  readonly low: number;
  readonly high: number;
  readonly standby: boolean;
}

export interface CostRollUp {
  readonly lines: readonly CostLine[];
  readonly primary: Metric<GuardRange>;
  readonly standby: Metric<GuardRange>;
  readonly total: Metric<GuardRange>;
  readonly excludedShiftCount: number;
  readonly hourlyBandNote: string;
}

function roundCurrency(value: number): number {
  return Math.round(value);
}

export function buildCostRollUp(shifts: readonly CrewShift[]): CostRollUp {
  const byKey = new Map<string, { role: RoleId; standby: boolean; hours: number; count: number }>();
  let excluded = 0;

  for (const shift of shifts) {
    if (!isCovering(shift.status)) {
      excluded += 1;
      continue;
    }
    const window = toInterval(shift.callTime, shift.endTime);
    if (window === null) {
      excluded += 1;
      continue;
    }
    const key = shift.role + "|" + String(shift.standby);
    const entry = byKey.get(key) ?? { role: shift.role, standby: shift.standby, hours: 0, count: 0 };
    entry.hours += durationHours(window);
    entry.count += 1;
    byKey.set(key, entry);
  }

  const lines: CostLine[] = [];
  let primaryLow = 0;
  let primaryHigh = 0;
  let standbyLow = 0;
  let standbyHigh = 0;

  for (const role of ROLE_ORDER) {
    for (const standby of [false, true]) {
      const entry = byKey.get(role + "|" + String(standby));
      if (entry === undefined) continue;
      const band = hourlyBand(role);
      const low = entry.hours * band.low;
      const high = entry.hours * band.high;
      lines.push({
        role,
        label: roleRef(role).label,
        shiftCount: entry.count,
        hours: entry.hours,
        low: roundCurrency(low),
        high: roundCurrency(high),
        standby,
      });
      if (standby) {
        standbyLow += low;
        standbyHigh += high;
      } else {
        primaryLow += low;
        primaryHigh += high;
      }
    }
  }

  const extra = {
    source: DAY_RATES.source + " (contracts/reference/staffing.json dayRates)",
    formula: "sum over covering shifts of hours * hourly band, low and high separately",
    caveat:
      DAY_RATES.note +
      " Band-to-role assignment is Stanchion's, not the source's. Shifts in a no-show or cancelled state are excluded, which may understate what is actually payable.",
  };

  const empty = lines.length === 0;

  return {
    lines,
    primary: empty
      ? unavailable("insufficient_data", "No covering shifts to price.")
      : measured({ low: roundCurrency(primaryLow), high: roundCurrency(primaryHigh) }, DAY_RATES.provenance, extra),
    standby:
      standbyLow === 0 && standbyHigh === 0
        ? unavailable("not_applicable", "No standby crew on the roster.")
        : measured({ low: roundCurrency(standbyLow), high: roundCurrency(standbyHigh) }, DAY_RATES.provenance, extra),
    total: empty
      ? unavailable("insufficient_data", "No covering shifts to price.")
      : measured(
          { low: roundCurrency(primaryLow + standbyLow), high: roundCurrency(primaryHigh + standbyHigh) },
          DAY_RATES.provenance,
          extra,
        ),
    excludedShiftCount: excluded,
    hourlyBandNote:
      "General " + String(DAY_RATES.brandAmbassadorHourlyLow) + "-" +
      String(DAY_RATES.brandAmbassadorHourlyHigh) + "/hr, specialised " +
      String(DAY_RATES.specialisedHourlyLow) + "-" + String(DAY_RATES.specialisedHourlyHigh) +
      "/hr, team lead +" + String(DAY_RATES.teamLeadPremiumPct) + "%.",
  };
}

// ---------------------------------------------------------------------------
// Conformance with the frozen projection shape
// ---------------------------------------------------------------------------

/**
 * Narrow the richer local model down to the frozen `StaffingProjection`. The
 * frozen shape has no shortfall field, so it is recomputed on the read side as
 * required minus assigned.
 */
export function toStaffingProjection(
  coverage: CoverageResult,
  crowdManagerMetric: Metric<number>,
  securityMetric: Metric<GuardRange>,
): StaffingProjection {
  return {
    buckets: coverage.cells.map((cell) => ({
      role: cell.role,
      fromHour: cell.fromHour,
      toHour: cell.toHour,
      required: cell.required,
      assigned: cell.assigned,
      standby: cell.standby,
    })),
    crowdManagerRequirement: crowdManagerMetric,
    securityGuidance: securityMetric,
    conflicts: coverage.conflicts,
  };
}
