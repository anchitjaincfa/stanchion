/**
 * Change records for the polling endpoint.
 *
 * A delta cannot be a list of events: raw events never reach a browser, and the
 * console poll is the easiest place to leak one by accident. What a client gets
 * instead is a redacted record - sequence, type, recorded time, actor ROLE (not
 * identity) and a headline written server-side from a fixed vocabulary.
 *
 * Payload fields are never interpolated into a headline for the client
 * audience. The brand learns that a cutoff was approved; it does not learn the
 * internals of how the queue is encoded.
 */
import type { EventType, OperationalEvent } from "../contracts/events";
import type { AudienceClass } from "../kernel/ports/command-bus";
import { asRecord } from "./projector-core";

export interface ProjectionChange {
  readonly seq: number;
  readonly type: EventType;
  /** Recorded time. The delta is ordered by seq; this is evidence, not an order. */
  readonly at: string;
  readonly actorRole: string;
  readonly headline: string;
}

const HEADLINES: Partial<Record<EventType, string>> = {
  LaunchCreated: "Launch created",
  LaunchBriefPublished: "Brief published",
  ZoneGraphPublished: "Line and zone graph published",
  RiskRegisterPublished: "Risk register published",
  PolicyVersionPublished: "A new policy version is in force",
  StaffingPlanPublished: "Staffing plan published",
  CrewRosterPublished: "Crew roster published",
  ReadinessEvaluated: "Readiness re-evaluated",
  InventoryExpectedSet: "Expected inventory recorded",
  InventoryReceived: "Inventory received on the floor",
  InventoryInspected: "Inventory inspected",
  InventoryReleasedToSaleable: "Inventory released as saleable",
  InventoryWithdrawn: "Inventory withdrawn",
  InventoryReturnedToInspection: "Withdrawn inventory returned for re-inspection",
  InventoryUncertaintyRaised: "Inventory marked uncertain; new firm promises are frozen",
  InventoryUncertaintyCleared: "Inventory uncertainty cleared",
  PromiseIssued: "A firm promise was issued",
  PromiseBackingImpaired: "A promise lost its physical backing",
  PromiseBackingRestored: "A promise regained its backing",
  PromiseExpired: "A promise expired under the published policy",
  CutoffApproved: "A cutoff was approved",
  AnonymousCheckInBatchRecorded: "Check-in batch recorded",
  CredentialIssued: "A credential was issued",
  CredentialStateChanged: "A credential changed state",
  PartySplit: "A party was split",
  PartyUnlocated: "A party could not be located",
  PartyDepartureConfirmed: "A departure was confirmed",
  GuestPassStateChanged: "A guest pass changed state",
  ZoneStateChanged: "A zone changed state",
  CounterRecorded: "A counter reading was recorded",
  CounterCorrected: "A counter reading was corrected",
  WaitSampleBatchRecorded: "Wait samples recorded",
  StaffOverrideRecorded: "A staff override was recorded",
  StandbyBackfilled: "A standby shift was backfilled",
  IncidentOpened: "An incident was opened",
  IncidentActivityAdded: "An incident entry was added",
  IncidentClosed: "An incident was closed",
  RequiredActionRaised: "An action is required",
  RequiredActionResolved: "A required action was resolved",
  ResponseExecutionStarted: "Crisis response started",
  ResponseExecutionCompleted: "Crisis response completed",
  StationScriptVersionPublished: "A new station script was published",
  StaffScriptAcknowledged: "A station acknowledged the script",
  BroadcastDraftApproved: "A broadcast was approved",
  DispatchAttempted: "A dispatch was attempted",
  DispatchAttemptFailed: "A dispatch attempt failed",
  ManualAnnouncementRequired: "A manual announcement is required",
  ManualAnnouncementLogged: "A manual announcement was logged",
  MediaLinkRegistered: "Media was registered",
  ConsentStateChanged: "Media consent changed",
  ReportFreezeRequested: "A report freeze was requested",
  LaunchReportVersionFrozen: "A report version was frozen",
  ClaimOpened: "A claim was opened",
  ClaimUpdated: "A claim was updated",
};

/** What a brand is entitled to see happening, and nothing else. */
const CLIENT_VISIBLE: ReadonlySet<EventType> = new Set<EventType>([
  "LaunchCreated",
  "LaunchBriefPublished",
  "PolicyVersionPublished",
  "InventoryWithdrawn",
  "InventoryReturnedToInspection",
  "CutoffApproved",
  "ZoneStateChanged",
  "IncidentOpened",
  "IncidentClosed",
  "BroadcastDraftApproved",
  "ManualAnnouncementLogged",
  "ResponseExecutionStarted",
  "ResponseExecutionCompleted",
  "ReportFreezeRequested",
  "LaunchReportVersionFrozen",
]);

/** What a station phone needs to know changed. */
const STATION_VISIBLE: ReadonlySet<EventType> = new Set<EventType>([
  "ZoneStateChanged",
  "CutoffApproved",
  "PolicyVersionPublished",
  "StationScriptVersionPublished",
  "StaffScriptAcknowledged",
  "RequiredActionRaised",
  "RequiredActionResolved",
  "ManualAnnouncementRequired",
  "ManualAnnouncementLogged",
  "ResponseExecutionStarted",
  "ResponseExecutionCompleted",
]);

function visible(audience: AudienceClass, type: EventType): boolean {
  if (audience === "operator" || audience === "auditor") return true;
  if (audience === "station") return STATION_VISIBLE.has(type);
  return CLIENT_VISIBLE.has(type);
}

/**
 * Operator and auditor headlines may name a zone or an incident; a client
 * headline is the fixed sentence and nothing more.
 */
function headline(audience: AudienceClass, event: OperationalEvent): string {
  const base = HEADLINES[event.type] ?? "Recorded";
  if (audience === "client") return base;
  const p = asRecord(event.payload);
  const zoneId = p.zoneId;
  const kind = p.kind;
  if (typeof zoneId === "string" && zoneId.length > 0) return base + " (" + zoneId + ")";
  if (typeof kind === "string" && kind.length > 0) return base + " (" + kind + ")";
  return base;
}

export function changesFor(
  audience: AudienceClass,
  events: readonly OperationalEvent[],
): readonly ProjectionChange[] {
  const out: ProjectionChange[] = [];
  for (const event of events) {
    if (!visible(audience, event.type)) continue;
    out.push({
      seq: event.seq,
      type: event.type,
      at: event.recordedAt,
      // Role, not identity. A change feed is not a staff directory.
      actorRole: event.actorRole,
      headline: headline(audience, event),
    });
  }
  return out;
}
