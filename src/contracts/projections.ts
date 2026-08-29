/**
 * Projection shapes. FROZEN.
 *
 * These are what a browser is allowed to see. The server materialises one
 * pre-redacted projection per audience class; raw events never leave the server,
 * so a client view cannot reconstruct restricted data from a payload it was not
 * meant to receive. Hiding a field in React is not redaction.
 */
import type { Metric } from "@/kernel/ports/provenance";
import type {
  ConsentState,
  DispatchStatus,
  GuestPassState,
  IncidentSeverity,
  InventoryState,
  LaunchPhase,
  RequiredActionKind,
  ZoneState,
  ZoneType,
} from "./events";

export const PROJECTOR_VERSION = 1;

export interface ZoneProjection {
  readonly id: string;
  readonly label: string;
  readonly type: ZoneType;
  readonly state: ZoneState;
  readonly capacity: Metric<number>;
  readonly areaSqFt: number;
  readonly requiresAttendant: boolean;
  readonly stateChangedBy?: string;
  readonly stateReason?: string;
}

export interface InventoryProjection {
  readonly byState: Readonly<Record<InventoryState, number>>;
  readonly lots: readonly {
    readonly lotId: string;
    readonly variantId: string;
    readonly state: InventoryState;
    readonly units: number;
  }[];
  /** Seconds since the most recent physical count. Drives the safety buffer tier. */
  readonly countAgeSec: number | null;
  readonly uncertain: boolean;
  readonly uncertaintyReasons: readonly string[];
}

/**
 * The three frontiers, kept deliberately separate. Collapsing them into a single
 * "serviceable through N" is the product's central failure mode.
 */
export interface PromiseLedgerProjection {
  /** ESTIMATE. Never a commitment. Always carries its range and assumptions. */
  readonly forecast: {
    readonly lowThrough: string | null;
    readonly centralThrough: string | null;
    readonly highThrough: string | null;
    readonly basisSeq: number;
    readonly throughputMethod: string;
    readonly observationAgeSec: number | null;
  };
  /** Last position where EVERY preceding active party is physically backed. */
  readonly contiguousFirmThrough: string | null;
  /** Approved overrides. These never extend the contiguous frontier. */
  readonly firmExceptions: readonly string[];
  readonly atRisk: readonly string[];
  readonly atRiskCount: number;
  readonly inventoryUncertain: boolean;
  readonly unresolvedOrder: boolean;
  readonly safetyBuffer: Metric<number>;
  readonly cutoffThrough: string | null;
  readonly cutoffApprovedBy: string | null;
  readonly cutoffAuthority: string | null;
}

export interface RequiredActionProjection {
  readonly kind: RequiredActionKind;
  readonly raisedAtSeq: number;
  readonly resolvedAtSeq: number | null;
  readonly label: string;
  readonly detail: string;
}

export interface IncidentProjection {
  readonly id: string;
  readonly severity: IncidentSeverity;
  readonly zoneId: string;
  readonly kind: string;
  readonly open: boolean;
  readonly openedAtSeq: number;
  readonly closedAtSeq: number | null;
  /** ICS-214 chronology, ordered by recorded sequence. */
  readonly activities: readonly {
    readonly seq: number;
    readonly occurredAt: string;
    readonly actor: string;
    readonly role: string;
    readonly narrative: string;
  }[];
}

export interface CommsProjection {
  readonly broadcasts: readonly {
    readonly id: string;
    readonly audience: string;
    readonly body: string;
    readonly approvedBy: string | null;
    readonly status: DispatchStatus;
    readonly adapter: string | null;
    readonly attempts: readonly { readonly seq: number; readonly status: DispatchStatus; readonly detail: string }[];
  }[];
  /** Deliberately a Metric so the report can say "unavailable" rather than 0. */
  readonly deliveryConfirmed: Metric<number>;
  readonly failed: number;
  readonly manualAnnouncementsObserved: number;
  readonly staffAcknowledgements: number;
}

export interface MediaProjection {
  readonly items: readonly {
    readonly id: string;
    readonly url: string;
    readonly capturer: string;
    readonly zoneId: string;
    readonly mediaType: string;
    readonly consent: ConsentState;
    readonly includedInReport: boolean;
  }[];
  readonly note: string;
}

export interface StaffingProjection {
  readonly buckets: readonly {
    readonly role: string;
    readonly fromHour: string;
    readonly toHour: string;
    readonly required: number;
    readonly assigned: number;
    readonly standby: number;
  }[];
  readonly crowdManagerRequirement: Metric<number>;
  readonly securityGuidance: Metric<{ low: number; high: number }>;
  readonly conflicts: readonly string[];
}

export interface ReadinessProjection {
  readonly ready: boolean;
  readonly gates: readonly {
    readonly id: string;
    readonly label: string;
    readonly blocking: boolean;
    readonly satisfied: boolean;
    readonly owner: string;
    readonly evidence: string | null;
    readonly blockedBy: readonly string[];
  }[];
}

/** The operator console. The richest audience; everything else is a subset. */
/** A staff-opened claim against a credential -- CONFIRMED #14. Append-only:
 *  `updates` never rewrites or removes an earlier entry. */
export interface ClaimProjection {
  readonly id: string;
  readonly credentialCode: string;
  readonly kind: string;
  readonly narrative: string;
  readonly status: string;
  readonly openedAtSeq: number;
  readonly updates: readonly { readonly seq: number; readonly status: string; readonly note: string }[];
}

export interface ConsoleProjection {
  readonly launchId: string;
  readonly name: string;
  readonly phase: LaunchPhase;
  readonly throughSeq: number;
  readonly projectorVersion: number;
  readonly fixtureGeneration: number;
  readonly checkedIn: Metric<number>;
  readonly waitMinutes: Metric<{ min: number; median: number; p90: number; max: number; samples: number }>;
  readonly zones: readonly ZoneProjection[];
  readonly inventory: InventoryProjection;
  readonly ledger: PromiseLedgerProjection;
  readonly requiredActions: readonly RequiredActionProjection[];
  readonly incidents: readonly IncidentProjection[];
  readonly comms: CommsProjection;
  readonly staffing: StaffingProjection;
  readonly readiness: ReadinessProjection;
  readonly policyVersion: number;
  readonly stationScriptVersion: number;
  /**
   * CONFIRMED #14. Optional so this is a strictly additive contract change --
   * every existing reader of `ConsoleProjection` keeps compiling and working
   * unchanged. Operator/auditor only: `toClientProjection` and
   * `toStationProjection` (src/server/audience.ts) each build their own
   * object literal field-by-field rather than spreading the console, so an
   * added field here is never implicitly carried into either narrowed shape.
   */
  readonly media?: MediaProjection;
  readonly claims?: readonly ClaimProjection[];
}

/** What a station phone sees. No commercial data, no client identities. */
export interface StationProjection {
  readonly launchId: string;
  readonly throughSeq: number;
  readonly projectorVersion: number;
  readonly station: string;
  readonly zoneState: ZoneState;
  readonly script: readonly string[];
  readonly scriptVersion: number;
  readonly acknowledged: boolean;
  readonly cutoffThrough: string | null;
  readonly unitsRemainingLabel: string;
  readonly openActions: readonly RequiredActionProjection[];
}

/**
 * What the brand sees. Approved operational facts and who approved them,
 * with no contact data, no accommodation data, no internal risk notes and no
 * credential secrets.
 */
export interface ClientProjection {
  readonly launchId: string;
  readonly name: string;
  readonly throughSeq: number;
  readonly projectorVersion: number;
  readonly phase: LaunchPhase;
  readonly checkedIn: Metric<number>;
  readonly cutoffThrough: string | null;
  readonly cutoffApprovedBy: string | null;
  readonly unitsReserved: number;
  readonly unitsWithdrawn: number;
  readonly incidentCounts: Readonly<Record<IncidentSeverity, number>>;
  readonly openIncidents: number;
  readonly policyVersion: number;
  readonly lastUpdateHeadline: string | null;
}

export interface GuestPassProjection {
  readonly credentialCode: string;
  readonly state: GuestPassState;
  readonly positionBand: string;
  readonly policyVersion: number;
  readonly headline: string;
  readonly detail: string;
  /** Deliberately a range. An exact ETA is on the must-not-promise list. */
  readonly waitRangeMin: Metric<{ low: number; high: number }> | null;
}

/** Fields no client-audience payload may ever contain. Asserted in tests. */
export const CLIENT_FORBIDDEN_FIELDS: readonly string[] = [
  "contact",
  "phone",
  "email",
  "accommodation",
  "accessibleLane",
  "riskRows",
  "credentialSecret",
  "blockId",
  "counter",
  "actorContact",
  "payload",
];
