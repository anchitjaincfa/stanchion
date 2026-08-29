/**
 * The event catalog as a runtime list.
 *
 * src/contracts/events.ts is frozen and exports `EventType` as a type only, but
 * a `text` column coming back from Postgres has to be turned into that type
 * without a blind cast. The list below is checked against the union at compile
 * time: if the contract gains an event type and this list does not, `EXHAUSTIVE`
 * fails to typecheck and the build stops.
 */
import type { EventType } from "../contracts/events";

export const EVENT_TYPES = [
  "LaunchCreated",
  "LaunchBriefPublished",
  "ZoneGraphPublished",
  "RiskRegisterPublished",
  "PolicyVersionPublished",
  "StaffingPlanPublished",
  "CrewRosterPublished",
  "ReadinessEvaluated",
  "InventoryExpectedSet",
  "InventoryReceived",
  "InventoryInspected",
  "InventoryReleasedToSaleable",
  "InventoryWithdrawn",
  "InventoryReturnedToInspection",
  "InventoryUncertaintyRaised",
  "InventoryUncertaintyCleared",
  "PromiseIssued",
  "PromiseBackingImpaired",
  "PromiseBackingRestored",
  "PromiseExpired",
  "CutoffApproved",
  "AnonymousCheckInBatchRecorded",
  "CredentialIssued",
  "CredentialStateChanged",
  "PartySplit",
  "PartyUnlocated",
  "PartyDepartureConfirmed",
  "GuestPassStateChanged",
  "ZoneStateChanged",
  "CounterRecorded",
  "CounterCorrected",
  "WaitSampleBatchRecorded",
  "StaffOverrideRecorded",
  "StandbyBackfilled",
  "IncidentOpened",
  "IncidentActivityAdded",
  "IncidentClosed",
  "RequiredActionRaised",
  "RequiredActionResolved",
  "ResponseExecutionStarted",
  "ResponseExecutionCompleted",
  "StationScriptVersionPublished",
  "StaffScriptAcknowledged",
  "BroadcastDraftApproved",
  "DispatchAttempted",
  "DispatchAttemptFailed",
  "ManualAnnouncementRequired",
  "ManualAnnouncementLogged",
  "MediaLinkRegistered",
  "ConsentStateChanged",
  "ReportFreezeRequested",
  "LaunchReportVersionFrozen",
  "ClaimOpened",
  "ClaimUpdated",
] as const;

type Listed = (typeof EVENT_TYPES)[number];

/**
 * Both directions, so the list can neither drift ahead of the contract nor fall
 * behind it. Assigning `true` to `never` is a compile error.
 */
const EXHAUSTIVE: Listed extends EventType ? (EventType extends Listed ? true : never) : never = true;
void EXHAUSTIVE;

const EVENT_TYPE_SET: ReadonlySet<string> = new Set<string>(EVENT_TYPES);

export function asEventType(value: string): EventType | null {
  if (!EVENT_TYPE_SET.has(value)) return null;
  // Membership in the set built from EVENT_TYPES, which the check above proves
  // is exactly the EventType union.
  return value as EventType;
}
