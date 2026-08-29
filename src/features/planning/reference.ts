/**
 * Typed access to the frozen reference documents in `contracts/reference`.
 *
 * The numbers are never retyped here. Each document is imported and given a
 * shape; the values themselves stay in the contract files so that a correction
 * lands in exactly one place and the contract checker keeps validating the
 * provenance vocabulary.
 *
 * The `as unknown as` casts are deliberate. TypeScript infers a very wide
 * union for a heterogeneous JSON array (some cities carry `leadTimes`, some do
 * not), and `any` is banned. A single explicit shape per document is both
 * safer and self-documenting.
 */
import complianceRaw from "../../../contracts/reference/compliance.json";
import crowdRaw from "../../../contracts/reference/crowd-density.json";
import permitsRaw from "../../../contracts/reference/permits.json";
import staffingRaw from "../../../contracts/reference/staffing.json";
import throughputRaw from "../../../contracts/reference/throughput.json";
import type { ZoneSpec } from "../../contracts/commands";
import type { ZoneState } from "../../contracts/events";
import type { ProvenanceTag } from "../../kernel/ports/provenance";

export type CapacityMethodId = ZoneSpec["capacityMethod"];

// ---- crowd-density.json ---------------------------------------------------

export interface DensityBand {
  readonly value: number;
  readonly label: string;
  readonly state?: ZoneState;
  readonly note?: string;
}

export interface NfpaFactor {
  readonly use: string;
  readonly value: number;
  readonly basis: "net" | "gross";
  readonly provenance: ProvenanceTag;
  readonly caveat?: string;
}

export interface DensityMethodDoc {
  readonly label: string;
  readonly provenance: ProvenanceTag;
  readonly source?: string;
  readonly unit: "persons_per_sq_m" | "sq_ft_per_person";
  readonly note?: string;
  readonly bands?: readonly DensityBand[];
  readonly factors?: readonly NfpaFactor[];
}

export interface PlanningDefault {
  readonly value: number;
  readonly provenance: ProvenanceTag;
  readonly note?: string;
  readonly caveat?: string;
}

export interface CrowdDensityDoc {
  readonly verifiedAsOf: string;
  readonly methods: Readonly<Record<CapacityMethodId, DensityMethodDoc>>;
  readonly planningDefaults: {
    readonly standingQueueSqFtPerPerson: PlanningDefault;
    readonly singleFileLinearFtPerPerson: PlanningDefault;
    readonly accessibleLaneMinWidthInches: PlanningDefault;
  };
  readonly zoneStates: readonly { readonly state: ZoneState; readonly label: string; readonly meaning: string }[];
  readonly zoneStateNote: string;
}

export const CROWD_DENSITY = crowdRaw as unknown as CrowdDensityDoc;

// ---- throughput.json ------------------------------------------------------

export interface ThroughputMethodDoc {
  readonly id: string;
  readonly label: string;
  readonly peoplePerMinuteLow: number;
  readonly peoplePerMinuteHigh: number;
  readonly bestCaseHigh?: number;
  readonly secondsPerScanLow?: number;
  readonly secondsPerScanHigh?: number;
  readonly provenance: ProvenanceTag;
  readonly source?: string;
  readonly isBottleneckFloor?: boolean;
  readonly note?: string;
}

export interface ThroughputDoc {
  readonly verifiedAsOf: string;
  readonly model: { readonly law: string; readonly provenance: ProvenanceTag; readonly caveat: string };
  readonly methods: readonly ThroughputMethodDoc[];
  readonly observedRatePolicy: {
    readonly rule: string;
    readonly minimumBuckets: number;
    readonly fallback: string;
    readonly provenance: ProvenanceTag;
  };
  readonly closeCushionMinutes: { readonly value: number; readonly provenance: ProvenanceTag; readonly configurable: boolean };
}

export const THROUGHPUT = throughputRaw as unknown as ThroughputDoc;

export function throughputMethod(id: string): ThroughputMethodDoc | null {
  for (const m of THROUGHPUT.methods) if (m.id === id) return m;
  return null;
}

// ---- permits.json ---------------------------------------------------------

export interface PermitLeadTime {
  readonly permitType: string;
  readonly days: number;
  readonly note?: string;
}

export interface PermitInsurance {
  readonly perOccurrenceUsd: number;
  readonly type?: string;
  readonly additionalInsured: string;
  readonly exceptions?: string;
  readonly hardshipWaiver?: boolean;
}

export interface PoliceDetailRate {
  readonly rank: string;
  readonly hourlyUsd: number;
  readonly adminFeeUsd: number;
}

export interface PermitCityDoc {
  readonly id: string;
  readonly label: string;
  readonly authority: string;
  readonly provenance: ProvenanceTag;
  readonly applyVia?: string;
  readonly process?: string;
  readonly applicationFeeUsd?: number | null;
  readonly applicationFeeNote?: string;
  readonly leadTimes?: readonly PermitLeadTime[];
  readonly practicalGuidance?: string;
  readonly insurance?: PermitInsurance;
  readonly policeDetail?: {
    readonly programme: string;
    readonly provenance: ProvenanceTag;
    readonly adminFeePct: number;
    readonly rates: readonly PoliceDetailRate[];
    readonly mandatoryThreshold: number | null;
    readonly mandatoryThresholdNote: string;
  };
  readonly lateFeeUsd?: number;
  readonly lateFeeNote?: string;
  readonly sidewalkOnly?: {
    readonly authority: string;
    readonly feeUsd: number | null;
    readonly feeNote: string;
    readonly provenance: ProvenanceTag;
  };
  readonly additionalPermits?: string;
  readonly triggers?: readonly string[];
  readonly window?: { readonly earliestDays: number; readonly latestDays: number; readonly note: string };
  readonly slidingFee?: readonly { readonly daysOutFrom: number; readonly daysOutTo: number; readonly feeUsd: number }[];
  readonly additionalRequirements?: string;
  readonly damageDeposit?: string;
  readonly specialDistricts?: readonly { readonly district: string; readonly leadTimeDays: number }[];
  readonly cityServices?: string;
}

export interface PermitsDoc {
  readonly verifiedAsOf: string;
  readonly standingDisclosure: string;
  readonly cities: readonly PermitCityDoc[];
}

export const PERMITS = permitsRaw as unknown as PermitsDoc;

export function permitCity(cityId: string): PermitCityDoc | null {
  for (const c of PERMITS.cities) if (c.id === cityId) return c;
  return null;
}

// ---- compliance.json ------------------------------------------------------

export interface ComplianceDoc {
  readonly verifiedAsOf: string;
  readonly accessibility: {
    readonly regime: string;
    readonly provenance: ProvenanceTag;
    readonly appliesTo: string;
    readonly obligations: readonly string[];
    readonly queueGuidance: {
      readonly minClearPathwayInches: number;
      readonly provenance: ProvenanceTag;
      readonly caveat: string;
      readonly accessibleLane: string;
    };
    readonly dataHandling: string;
  };
  readonly heat: {
    readonly federal: {
      readonly rule: string;
      readonly provenance: ProvenanceTag;
      readonly status: string;
      readonly proposedInitialTriggerF: number;
    };
    readonly california: {
      readonly rule: string;
      readonly provenance: ProvenanceTag;
      readonly status: string;
      readonly requirements: readonly string[];
      readonly triggerTiersF: readonly number[];
    };
    readonly productPolicy: string;
  };
  readonly minors: {
    readonly curfew: { readonly provenance: ProvenanceTag; readonly note: string; readonly example: string };
    readonly waivers: string;
  };
  readonly waivers: {
    readonly provenance: ProvenanceTag;
    readonly typicalContents: readonly string[];
    readonly criticalLimit: string;
  };
}

export const COMPLIANCE = complianceRaw as unknown as ComplianceDoc;

// ---- staffing.json (guard licensing only) ---------------------------------

export interface GuardLicensingDoc {
  readonly state: string;
  readonly credential: string;
  readonly provenance: ProvenanceTag;
  readonly requirements: string;
}

interface StaffingSlice {
  readonly verifiedAsOf: string;
  readonly guardLicensing: readonly GuardLicensingDoc[];
}

const STAFFING = staffingRaw as unknown as StaffingSlice;

/** Guard licensing is read (not owned) here: a permit checklist that omits
 *  whether the guards may lawfully work the door is not a checklist. */
export const GUARD_LICENSING: readonly GuardLicensingDoc[] = STAFFING.guardLicensing;

// ---- shared ---------------------------------------------------------------

/** Every reference document was verified on the same sweep. */
export const REFERENCE_VERIFIED_AS_OF = PERMITS.verifiedAsOf;

export const CONFIRM_WITH_AUTHORITY =
  "verified as of " + PERMITS.verifiedAsOf + " — confirm with the authority having jurisdiction";
