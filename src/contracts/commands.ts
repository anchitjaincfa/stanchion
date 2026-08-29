/**
 * The command catalog. FROZEN.
 *
 * One generic endpoint accepts all of these. Features never define their own
 * API routes, because a feature-specific endpoint is how authorisation and
 * idempotency quietly diverge between surfaces.
 */
import type { IncidentSeverity, RequiredActionKind, ZoneState, ZoneType } from "./events";

export type CommandType =
  | "CreateLaunch"
  | "PublishLaunchBrief"
  | "PublishZoneGraph"
  | "PublishRiskRegister"
  | "PublishPolicy"
  | "PublishStaffingPlan"
  | "PublishCrewRoster"
  | "EvaluateReadiness"
  | "SetExpectedInventory"
  | "ReceiveInventory"
  | "InspectInventory"
  | "ReleaseInventory"
  | "WithdrawInventory"
  | "ReturnInventoryToInspection"
  | "IssuePromise"
  | "ApproveCutoff"
  | "RecordAnonymousCheckInBatch"
  | "IssueCredential"
  | "ChangeCredentialState"
  | "SplitParty"
  | "MarkPartyUnlocated"
  | "ConfirmPartyDeparture"
  | "ChangeZoneState"
  | "RecordCounter"
  | "CorrectCounter"
  | "RecordWaitSamples"
  | "RecordStaffOverride"
  | "BackfillStandby"
  | "OpenIncident"
  | "AddIncidentActivity"
  | "CloseIncident"
  | "ExecuteCrisisResponse"
  | "ApproveBroadcastDraft"
  | "AttemptDispatch"
  | "LogManualAnnouncement"
  | "AcknowledgeStaffScript"
  | "RegisterMediaLink"
  | "ChangeConsentState"
  | "FreezeLaunchReport"
  | "OpenClaim"
  | "UpdateClaim";

export type Authority =
  | "CUTOFF_APPROVER"
  | "INVENTORY_CONTROLLER"
  | "SAFETY_OFFICER"
  | "POLICY_PUBLISHER"
  | "REPORT_SIGNATORY";

/** Which role may issue which command. Enforced server-side, before validation. */
export const COMMAND_PERMISSIONS: Record<CommandType, readonly string[]> = {
  CreateLaunch: ["supervisor"],
  PublishLaunchBrief: ["supervisor"],
  PublishZoneGraph: ["supervisor"],
  PublishRiskRegister: ["supervisor"],
  PublishPolicy: ["supervisor"],
  PublishStaffingPlan: ["supervisor"],
  PublishCrewRoster: ["supervisor"],
  EvaluateReadiness: ["supervisor", "operator"],
  SetExpectedInventory: ["supervisor", "operator"],
  ReceiveInventory: ["supervisor", "operator"],
  InspectInventory: ["supervisor", "operator"],
  ReleaseInventory: ["supervisor", "operator"],
  WithdrawInventory: ["supervisor"],
  ReturnInventoryToInspection: ["supervisor"],
  IssuePromise: ["supervisor", "operator"],
  ApproveCutoff: ["supervisor"],
  RecordAnonymousCheckInBatch: ["supervisor", "operator"],
  IssueCredential: ["supervisor", "operator"],
  ChangeCredentialState: ["supervisor", "operator"],
  SplitParty: ["supervisor", "operator"],
  MarkPartyUnlocated: ["supervisor", "operator"],
  ConfirmPartyDeparture: ["supervisor", "operator"],
  ChangeZoneState: ["supervisor"],
  RecordCounter: ["supervisor", "operator"],
  CorrectCounter: ["supervisor", "operator"],
  RecordWaitSamples: ["supervisor", "operator"],
  RecordStaffOverride: ["supervisor"],
  BackfillStandby: ["supervisor"],
  OpenIncident: ["supervisor", "operator"],
  AddIncidentActivity: ["supervisor", "operator"],
  CloseIncident: ["supervisor"],
  ExecuteCrisisResponse: ["supervisor"],
  ApproveBroadcastDraft: ["supervisor"],
  AttemptDispatch: ["supervisor", "operator"],
  LogManualAnnouncement: ["supervisor", "operator"],
  AcknowledgeStaffScript: ["supervisor", "operator"],
  RegisterMediaLink: ["supervisor", "operator"],
  ChangeConsentState: ["supervisor"],
  FreezeLaunchReport: ["supervisor"],
  OpenClaim: ["supervisor", "operator"],
  UpdateClaim: ["supervisor"],
};

export const COMMAND_AUTHORITY: Partial<Record<CommandType, Authority>> = {
  ApproveCutoff: "CUTOFF_APPROVER",
  WithdrawInventory: "INVENTORY_CONTROLLER",
  ReturnInventoryToInspection: "INVENTORY_CONTROLLER",
  ChangeZoneState: "SAFETY_OFFICER",
  PublishPolicy: "POLICY_PUBLISHER",
  FreezeLaunchReport: "REPORT_SIGNATORY",
};

// ---- Payloads -------------------------------------------------------------

export interface ZoneSpec {
  readonly id: string;
  readonly label: string;
  readonly type: ZoneType;
  /** Usable area. Units are explicit because mixing feet and metres is the
   *  single easiest way to produce a confidently wrong capacity. */
  readonly areaSqFt: number;
  readonly lengthFt?: number;
  /** Exactly one method. Never an average of several. */
  readonly capacityMethod: "fruin_sq_ft_per_person" | "still_persons_per_sq_m" | "nfpa_occupant_load";
  readonly capacityParam: number;
  readonly requiresAttendant: boolean;
  readonly downstream: readonly string[];
}

export interface RiskRow {
  readonly id: string;
  readonly mode: "normal" | "emergency";
  readonly phase: "ingress" | "circulation" | "egress";
  readonly influence: "design" | "information" | "management";
  readonly hazard: string;
  readonly evidence?: string;
  readonly severity: 1 | 2 | 3 | 4 | 5;
  readonly likelihood: 1 | 2 | 3 | 4 | 5;
  readonly mitigation: string;
  readonly owner: string;
  readonly residual: "low" | "medium" | "high";
  /** A high residual risk blocks the readiness gate it is attached to. */
  readonly blocksReadiness: boolean;
}

export interface PolicySpec {
  readonly version: number;
  readonly supersedes?: number;
  readonly perPersonLimit: number;
  readonly idCheckRequired: boolean;
  readonly wristbandRequired: boolean;
  readonly minorsPolicy: string;
  readonly reentryPolicy: string;
  readonly resalePolicy: string;
  readonly weatherPolicy: string;
  readonly promiseGracePeriodMin: number;
  readonly publicRules: readonly string[];
  readonly signageLines: readonly string[];
  readonly staffScript: readonly string[];
}

export interface CommandPayloads {
  CreateLaunch: { name: string; city: string; venue: string; opensAt: string; closesAt: string };
  PublishLaunchBrief: { brand: string; product: string; summary: string; expectedUnits: number };
  PublishZoneGraph: { zones: readonly ZoneSpec[] };
  PublishRiskRegister: { rows: readonly RiskRow[] };
  PublishPolicy: PolicySpec;
  PublishStaffingPlan: { requirements: readonly { role: string; fromHour: string; toHour: string; count: number }[] };
  PublishCrewRoster: { shifts: readonly { id: string; role: string; person: string; callTime: string; endTime: string; zoneId?: string; standby: boolean }[] };
  EvaluateReadiness: Record<string, never>;
  SetExpectedInventory: { variantId: string; units: number };
  ReceiveInventory: { lots: readonly { lotId: string; variantId: string; units: number }[] };
  InspectInventory: { lotId: string; units: number };
  ReleaseInventory: { lotId: string; units: number };
  WithdrawInventory: { lotId: string; units: number; reason: string };
  ReturnInventoryToInspection: { lotId: string; units: number; reason: string };
  IssuePromise: { credentialCode: string; partySize: number; variantId: string | null; lotId: string; units: number };
  ApproveCutoff: { throughCredentialCode: string; reason: string };
  RecordAnonymousCheckInBatch: { count: number; zoneId: string };
  IssueCredential: { blockId: string; counter: number; partySize: number; accessibleLane?: boolean };
  ChangeCredentialState: { credentialCode: string; to: string; reason?: string };
  SplitParty: { credentialCode: string; childSizes: readonly number[] };
  MarkPartyUnlocated: { credentialCode: string };
  ConfirmPartyDeparture: { credentialCode: string; observedBy: string };
  ChangeZoneState: { zoneId: string; to: ZoneState; reason: string };
  RecordCounter: { zoneId: string; direction: "in" | "out"; count: number };
  CorrectCounter: { counterEventSeq: number; correctedCount: number; reason: string };
  RecordWaitSamples: { samplesMin: readonly number[] };
  RecordStaffOverride: { subject: string; priorState: string; newState: string; reason: string; expectedEffect: string };
  BackfillStandby: { replacedShiftId: string; standbyShiftId: string };
  OpenIncident: { severity: IncidentSeverity; zoneId: string; kind: string; narrative: string };
  AddIncidentActivity: { incidentId: string; narrative: string };
  CloseIncident: { incidentId: string; resolution: string };
  ExecuteCrisisResponse: { cutoffThrough: string; holdZoneId: string; policyVersion: number };
  ApproveBroadcastDraft: { audience: string; body: string };
  AttemptDispatch: { broadcastId: string; adapter: "SIMULATED" | "MANUAL" };
  LogManualAnnouncement: { broadcastId: string; observedBy: string; zoneId: string };
  AcknowledgeStaffScript: { scriptVersion: number; station: string };
  RegisterMediaLink: { url: string; capturer: string; zoneId: string; mediaType: string };
  ChangeConsentState: { mediaId: string; to: string; reason: string };
  FreezeLaunchReport: { basisSeq: number };
  OpenClaim: { credentialCode: string; kind: string; narrative: string };
  UpdateClaim: { claimId: string; status: string; note: string };
  RaiseRequiredAction: { kind: RequiredActionKind };
}
