/**
 * Typed access to contracts/reference/staffing.json.
 *
 * The reference document is the single source for the role catalogue, the NFPA
 * crowd-manager ratio, the security guidance bands, guard licensing and the
 * day-rate bands. Nothing in this feature retypes those numbers; if the contract
 * changes, the feature changes with it.
 *
 * The document is asserted onto an explicit interface rather than relying on
 * TypeScript's structural inference for JSON modules. Inference produces a union
 * element type for `roles` (some entries carry `description`, some do not) and a
 * union for `bands` (some carry a single ratio, some a low/high pair), which
 * would make every read of an optional field a compile error.
 */
import type { ProvenanceTag } from "../../kernel/ports/provenance";
import staffingReferenceJson from "../../../contracts/reference/staffing.json";

export type RoleId =
  | "crowd_manager"
  | "line_captain"
  | "check_in"
  | "brand_ambassador"
  | "greeter"
  | "security"
  | "runner"
  | "medic"
  | "media";

export interface StaffingRoleRef {
  readonly id: string;
  readonly label: string;
  readonly safetyRole: boolean;
  readonly description?: string;
}

export interface CrowdManagerRequirementRef {
  readonly provenance: ProvenanceTag;
  readonly source: string;
  readonly ratio: { readonly managers: number; readonly perOccupants: number };
  readonly minimumTrigger: string;
  readonly note: string;
}

export interface SecurityBandRef {
  readonly risk: string;
  readonly description: string;
  /** Present when the band quotes a single ratio rather than a span. */
  readonly guardsPerAttendees?: number;
  /** Larger denominator = FEWER guards. 1:100 is lighter than 1:50. */
  readonly guardsPerAttendeesLow?: number;
  /** Smaller denominator = MORE guards. */
  readonly guardsPerAttendeesHigh?: number;
}

export interface SecurityRatioGuidanceRef {
  readonly provenance: ProvenanceTag;
  readonly requiresHumanSignOff: boolean;
  readonly caveat: string;
  readonly bands: readonly SecurityBandRef[];
}

export interface GuardLicensingRef {
  readonly state: string;
  readonly credential: string;
  readonly provenance: ProvenanceTag;
  readonly requirements: string;
}

export interface DayRatesRef {
  readonly provenance: ProvenanceTag;
  readonly source: string;
  readonly brandAmbassadorHourlyLow: number;
  readonly brandAmbassadorHourlyHigh: number;
  readonly specialisedHourlyLow: number;
  readonly specialisedHourlyHigh: number;
  readonly teamLeadPremiumPct: number;
  readonly note: string;
}

export interface StaffingReference {
  readonly verifiedAsOf: string;
  readonly roles: readonly StaffingRoleRef[];
  readonly crowdManagerRequirement: CrowdManagerRequirementRef;
  readonly securityRatioGuidance: SecurityRatioGuidanceRef;
  readonly guardLicensing: readonly GuardLicensingRef[];
  readonly dayRates: DayRatesRef;
}

export const STAFFING_REFERENCE = staffingReferenceJson as unknown as StaffingReference;

export const CROWD_MANAGER_REQUIREMENT: CrowdManagerRequirementRef =
  STAFFING_REFERENCE.crowdManagerRequirement;

export const SECURITY_GUIDANCE: SecurityRatioGuidanceRef =
  STAFFING_REFERENCE.securityRatioGuidance;

export const GUARD_LICENSING: readonly GuardLicensingRef[] = STAFFING_REFERENCE.guardLicensing;

export const DAY_RATES: DayRatesRef = STAFFING_REFERENCE.dayRates;

/** Safety roles first: the grid reads top-down and life safety is read first. */
export const ROLE_ORDER: readonly RoleId[] = [
  "crowd_manager",
  "security",
  "medic",
  "line_captain",
  "check_in",
  "greeter",
  "brand_ambassador",
  "runner",
  "media",
];

const ROLE_ID_SET: ReadonlySet<string> = new Set<string>(ROLE_ORDER);

const ROLE_INDEX: ReadonlyMap<string, StaffingRoleRef> = new Map(
  STAFFING_REFERENCE.roles.map((role) => [role.id, role] as const),
);

export function isRoleId(value: string): value is RoleId {
  return ROLE_ID_SET.has(value);
}

/**
 * Never throws. A role present in the plan but absent from the reference is a
 * contract drift problem to surface in the UI, not a reason to blank the page.
 */
export function roleRef(id: RoleId): StaffingRoleRef {
  const found = ROLE_INDEX.get(id);
  if (found !== undefined) return found;
  return { id, label: id, safetyRole: false };
}

export function isSafetyRole(id: RoleId): boolean {
  return roleRef(id).safetyRole;
}

/**
 * Which day-rate band a role is priced against. This mapping is OURS, not the
 * contract's: the reference publishes two hourly bands and a team-lead premium
 * but does not say which role sits in which. It is therefore an ESTIMATE and is
 * rendered as one.
 */
export type RateBand = "general" | "general_lead" | "specialised";

export const RATE_BAND_BY_ROLE: Readonly<Record<RoleId, RateBand>> = {
  crowd_manager: "specialised",
  security: "specialised",
  medic: "specialised",
  line_captain: "general_lead",
  check_in: "general",
  greeter: "general",
  brand_ambassador: "general",
  runner: "general",
  media: "general",
};

export interface HourlyBand {
  readonly low: number;
  readonly high: number;
}

export function hourlyBand(role: RoleId): HourlyBand {
  const band = RATE_BAND_BY_ROLE[role];
  if (band === "specialised") {
    return { low: DAY_RATES.specialisedHourlyLow, high: DAY_RATES.specialisedHourlyHigh };
  }
  const low = DAY_RATES.brandAmbassadorHourlyLow;
  const high = DAY_RATES.brandAmbassadorHourlyHigh;
  if (band === "general_lead") {
    const premium = 1 + DAY_RATES.teamLeadPremiumPct / 100;
    return { low: low * premium, high: high * premium };
  }
  return { low, high };
}

/**
 * The guidance bands normalised to a pair of denominators, because the source
 * document expresses some bands as a single ratio and some as a span.
 *
 * `attendeesPerGuardLight` is the LARGER denominator (fewer guards);
 * `attendeesPerGuardHeavy` is the SMALLER denominator (more guards).
 */
export interface NormalisedSecurityBand {
  readonly risk: string;
  readonly description: string;
  readonly attendeesPerGuardLight: number;
  readonly attendeesPerGuardHeavy: number;
}

export function normaliseSecurityBand(band: SecurityBandRef): NormalisedSecurityBand {
  const single = band.guardsPerAttendees;
  const light = band.guardsPerAttendeesLow ?? single ?? 0;
  const heavy = band.guardsPerAttendeesHigh ?? single ?? 0;
  return {
    risk: band.risk,
    description: band.description,
    attendeesPerGuardLight: Math.max(light, heavy),
    attendeesPerGuardHeavy: Math.min(light, heavy),
  };
}

export const NORMALISED_SECURITY_BANDS: readonly NormalisedSecurityBand[] =
  SECURITY_GUIDANCE.bands.map(normaliseSecurityBand);

export function securityBand(risk: string): NormalisedSecurityBand | null {
  for (const band of NORMALISED_SECURITY_BANDS) {
    if (band.risk === risk) return band;
  }
  return null;
}

/** The full published span, for the caption on the guidance table. */
export function securityGuidanceSpanLabel(): string {
  let lightest = 0;
  let heaviest = Number.POSITIVE_INFINITY;
  for (const band of NORMALISED_SECURITY_BANDS) {
    if (band.attendeesPerGuardLight > lightest) lightest = band.attendeesPerGuardLight;
    if (band.attendeesPerGuardHeavy < heaviest) heaviest = band.attendeesPerGuardHeavy;
  }
  if (lightest === 0 || heaviest === Number.POSITIVE_INFINITY) return "no bands published";
  return "1:" + String(lightest) + " to 1:" + String(heaviest);
}
