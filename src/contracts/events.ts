/**
 * The event catalog. FROZEN.
 *
 * `operational_event` is the source of truth; every projection is derived. No
 * feature may invent an event type, rename one, or write operational state by
 * any path other than a command that emits one of these.
 *
 * Ordering is always by RECORDED SEQUENCE, never by `occurredAt`. A device that
 * was offline submits events whose wall-clock time is earlier than events already
 * recorded; re-sorting on device clocks would make the launch report explain
 * decisions in an order that never happened.
 */

export type LaunchPhase = "planning" | "ready" | "open" | "hold" | "closed" | "reported";

export type ZoneState = "open" | "constrained" | "hold" | "evacuate";

export type ZoneType =
  | "entry"
  | "switchback"
  | "overflow"
  | "accessible"
  | "media_pen"
  | "sales_floor"
  | "exit";

/**
 * Inventory is never one number. "420 units" hides the difference between what
 * a brand said it would send and what is physically on the floor, inspected,
 * and safe to promise.
 */
export type InventoryState =
  | "expected"
  | "received"
  | "inspected"
  | "saleable"
  | "reserved"
  | "redeemed"
  | "held"
  | "damaged"
  | "staff_allocated"
  | "withdrawn";

export type QueueEntryState =
  | "issued"
  | "present"
  | "unlocated"
  | "admitted"
  | "redeemed"
  | "confirmed_left"
  | "void"
  | "expired";

export type CredentialState =
  | "issued"
  | "present"
  | "admitted"
  | "redeemed"
  | "left"
  | "void"
  | "lost"
  | "expired"
  | "replaced"
  | "quarantined";

export type GuestPassState =
  | "waiting_forecast_only"
  | "waiting_firm_promise"
  | "waiting_no_promise"
  | "at_risk"
  | "cutoff_ineligible"
  | "admitted"
  | "redeemed";

export type IncidentSeverity = "S1" | "S2" | "S3" | "S4";

export type RequiredActionKind =
  | "HOLD_ENTRY"
  | "APPROVE_CUTOFF"
  | "PUBLISH_UPDATE"
  | "MANUAL_ANNOUNCEMENT"
  | "RECONCILE_OFFLINE";

/**
 * Dispatch never claims delivery. A mock adapter accepting a message is not
 * evidence that anyone received it, and the report must not imply otherwise.
 */
export type DispatchStatus =
  | "drafted"
  | "approved"
  | "attempted"
  | "accepted_delivery_unverified"
  | "failed"
  | "acknowledged"
  | "announced_manually";

export type ConsentState = "unknown" | "restricted" | "cleared" | "rejected";

export type EventType =
  // Planning
  | "LaunchCreated"
  | "LaunchBriefPublished"
  | "ZoneGraphPublished"
  | "RiskRegisterPublished"
  | "PolicyVersionPublished"
  | "StaffingPlanPublished"
  | "CrewRosterPublished"
  | "ReadinessEvaluated"
  // Inventory
  | "InventoryExpectedSet"
  | "InventoryReceived"
  | "InventoryInspected"
  | "InventoryReleasedToSaleable"
  | "InventoryWithdrawn"
  | "InventoryReturnedToInspection"
  | "InventoryUncertaintyRaised"
  | "InventoryUncertaintyCleared"
  // Promise ledger
  | "PromiseIssued"
  | "PromiseBackingImpaired"
  | "PromiseBackingRestored"
  | "PromiseExpired"
  | "CutoffApproved"
  // Queue
  | "AnonymousCheckInBatchRecorded"
  | "CredentialIssued"
  | "CredentialStateChanged"
  | "PartySplit"
  | "PartyUnlocated"
  | "PartyDepartureConfirmed"
  | "GuestPassStateChanged"
  // Live operations
  | "ZoneStateChanged"
  | "CounterRecorded"
  | "CounterCorrected"
  | "WaitSampleBatchRecorded"
  | "StaffOverrideRecorded"
  | "StandbyBackfilled"
  // Incidents
  | "IncidentOpened"
  | "IncidentActivityAdded"
  | "IncidentClosed"
  // Crisis response
  | "RequiredActionRaised"
  | "RequiredActionResolved"
  | "ResponseExecutionStarted"
  | "ResponseExecutionCompleted"
  | "StationScriptVersionPublished"
  | "StaffScriptAcknowledged"
  // Communications and evidence
  | "BroadcastDraftApproved"
  | "DispatchAttempted"
  | "DispatchAttemptFailed"
  | "ManualAnnouncementRequired"
  | "ManualAnnouncementLogged"
  | "MediaLinkRegistered"
  | "ConsentStateChanged"
  // After action
  | "ReportFreezeRequested"
  | "LaunchReportVersionFrozen"
  | "ClaimOpened"
  | "ClaimUpdated";

export interface OperationalEvent<P = Record<string, unknown>> {
  /** Recorded launch sequence. The only ordering that matters. */
  readonly seq: number;
  readonly tenantId: string;
  readonly launchId: string;
  readonly type: EventType;
  readonly schemaVersion: number;
  /** Device or authoring time. EVIDENCE ONLY - never an ordering key. */
  readonly occurredAt: string;
  readonly recordedAt: string;
  readonly actorId: string;
  readonly actorRole: string;
  /** Present when the event required an approval to be emitted. */
  readonly approvedBy?: string;
  readonly authority?: string;
  readonly reason?: string;
  readonly payload: P;
}

/** Events whose emission requires a named authority, not merely a logged-in user. */
export const AUTHORITY_REQUIRED: ReadonlySet<EventType> = new Set<EventType>([
  "CutoffApproved",
  "InventoryWithdrawn",
  "ZoneStateChanged",
  "PolicyVersionPublished",
  "StaffOverrideRecorded",
  "LaunchReportVersionFrozen",
]);

/** Events that are pure evidence: once written they are never superseded. */
export const IMMUTABLE_EVIDENCE: ReadonlySet<EventType> = new Set<EventType>([
  "DispatchAttempted",
  "DispatchAttemptFailed",
  "ManualAnnouncementLogged",
  "IncidentActivityAdded",
  "LaunchReportVersionFrozen",
]);
