/**
 * The single write path.
 *
 * Order, and the reason for it:
 *
 *   1. RECOGNISE the command type. An unknown type has no permission entry, so
 *      it cannot be authorised and must not reach a validator.
 *   2. AUTHORISE against COMMAND_PERMISSIONS and COMMAND_AUTHORITY. This runs
 *      before validation and before any mutation, so an unauthorised caller
 *      never learns what a well-formed payload looks like, and never touches
 *      the database.
 *   3. VALIDATE with zod, inside the handler, where the payload type is known.
 *   4. APPEND, idempotently, in one transaction.
 *
 * The tenant comes from the signed session and nowhere else. A payload carrying
 * a `tenantId` is rejected outright rather than ignored: silently dropping it
 * would leave a caller believing it had addressed another tenant.
 */
import { z } from "zod";
import type { EventType } from "../contracts/events";
import type { Authority, CommandType } from "../contracts/commands";
import { COMMAND_AUTHORITY, COMMAND_PERMISSIONS } from "../contracts/commands";
import type { Clock } from "../kernel/ports/clock";
import type {
  CommandBus,
  CommandEnvelope,
  CommandFailure,
  CommandResult,
  Role,
} from "../kernel/ports/command-bus";
import type { IdFactory } from "../kernel/ports/id-factory";
import { appendEvents, loadEvents } from "./event-store";
import type { DraftEvent, LaunchBootstrap } from "./event-store";
import { asRecord } from "./projector-core";
import { computeRequestHash } from "./idempotency";

// ---------------------------------------------------------------------------
// Authority
// ---------------------------------------------------------------------------

/** Which authority each authority-bearing event must be stamped with. Mirrors
 *  AUTHORITY_REQUIRED in the frozen event contract. */
const EVENT_AUTHORITY: Partial<Record<EventType, Authority>> = {
  CutoffApproved: "CUTOFF_APPROVER",
  InventoryWithdrawn: "INVENTORY_CONTROLLER",
  ZoneStateChanged: "SAFETY_OFFICER",
  PolicyVersionPublished: "POLICY_PUBLISHER",
  StaffOverrideRecorded: "SAFETY_OFFICER",
  LaunchReportVersionFrozen: "REPORT_SIGNATORY",
};

/**
 * Demo authority model: a supervisor holds every named authority, nobody else
 * holds any. Real deployments would resolve this per person and per launch;
 * the shape of the check is what matters, and it is enforced server-side.
 */
const ROLE_AUTHORITIES: Record<Role, readonly Authority[]> = {
  supervisor: [
    "CUTOFF_APPROVER",
    "INVENTORY_CONTROLLER",
    "SAFETY_OFFICER",
    "POLICY_PUBLISHER",
    "REPORT_SIGNATORY",
  ],
  operator: [],
  auditor: [],
  client: [],
};

/**
 * Authorities a command needs beyond COMMAND_AUTHORITY, because the command
 * emits authority-bearing events that the frozen map does not mention.
 * ExecuteCrisisResponse is the interesting one: it holds a zone, approves a
 * cutoff and publishes a policy in a single transaction.
 */
const EXTRA_COMMAND_AUTHORITIES: Partial<Record<CommandType, readonly Authority[]>> = {
  ExecuteCrisisResponse: ["SAFETY_OFFICER", "CUTOFF_APPROVER", "POLICY_PUBLISHER"],
  RecordStaffOverride: ["SAFETY_OFFICER"],
};

export function isCommandType(value: string): value is CommandType {
  return Object.prototype.hasOwnProperty.call(COMMAND_PERMISSIONS, value);
}

type AuthCheck = { readonly ok: true } | { readonly ok: false; readonly message: string };

export function authorise(type: CommandType, role: Role): AuthCheck {
  const allowed = COMMAND_PERMISSIONS[type];
  if (!allowed.includes(role)) {
    return {
      ok: false,
      message: "Role " + role + " may not issue " + type + ".",
    };
  }
  const held = ROLE_AUTHORITIES[role];
  const required: Authority[] = [];
  const direct = COMMAND_AUTHORITY[type];
  if (direct !== undefined) required.push(direct);
  for (const extra of EXTRA_COMMAND_AUTHORITIES[type] ?? []) required.push(extra);

  for (const authority of required) {
    if (!held.includes(authority)) {
      return {
        ok: false,
        message: type + " requires the " + authority + " authority, which " + role + " does not hold.",
      };
    }
  }
  return { ok: true };
}

function carriesTenant(payload: unknown): boolean {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return false;
  return (
    Object.prototype.hasOwnProperty.call(payload, "tenantId") ||
    Object.prototype.hasOwnProperty.call(payload, "tenant_id")
  );
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export interface HandlerCtx {
  readonly nowIso: string;
  readonly ids: IdFactory;
  readonly actorId: string;
  readonly role: Role;
  /** From the signed session and the command envelope. Read-only lookups
   *  only -- a handler that needs to READ current stream state (to carry a
   *  policy snapshot forward, say) uses these; nothing here authorises a
   *  write outside the normal append path. */
  readonly tenantId: string;
  readonly launchId: string;
}

type HandlerResult =
  | { readonly ok: true; readonly events: readonly DraftEvent[]; readonly bootstrap?: LaunchBootstrap }
  | { readonly ok: false; readonly issues: readonly string[] };

type Handler = (raw: unknown, ctx: HandlerCtx) => HandlerResult | Promise<HandlerResult>;

interface ZodIssueLike {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

function fail(issues: readonly ZodIssueLike[]): HandlerResult {
  return {
    ok: false,
    issues: issues.map((issue) => {
      const path = issue.path.map((segment) => String(segment)).join(".");
      return path === "" ? issue.message : path + ": " + issue.message;
    }),
  };
}

function ev(
  type: EventType,
  payload: Record<string, unknown>,
  ctx: HandlerCtx,
  reason?: string,
): DraftEvent {
  const authority = EVENT_AUTHORITY[type];
  if (authority === undefined) {
    return { type, payload, occurredAt: ctx.nowIso, reason };
  }
  // Authority-bearing events carry the named authority and the approver. The
  // caller's right to hold that authority was checked before validation.
  return { type, payload, occurredAt: ctx.nowIso, reason, approvedBy: ctx.actorId, authority };
}

const ZoneSpecSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  type: z.enum(["entry", "switchback", "overflow", "accessible", "media_pen", "sales_floor", "exit"]),
  areaSqFt: z.number().positive(),
  lengthFt: z.number().positive().optional(),
  capacityMethod: z.enum([
    "fruin_sq_ft_per_person",
    "still_persons_per_sq_m",
    "nfpa_occupant_load",
  ]),
  capacityParam: z.number().positive(),
  requiresAttendant: z.boolean(),
  downstream: z.array(z.string()),
});

const RiskRowSchema = z.object({
  id: z.string().min(1),
  mode: z.enum(["normal", "emergency"]),
  phase: z.enum(["ingress", "circulation", "egress"]),
  influence: z.enum(["design", "information", "management"]),
  hazard: z.string().min(1),
  evidence: z.string().optional(),
  severity: z.number().int().min(1).max(5),
  likelihood: z.number().int().min(1).max(5),
  mitigation: z.string().min(1),
  owner: z.string().min(1),
  residual: z.enum(["low", "medium", "high"]),
  blocksReadiness: z.boolean(),
});

const PolicySchema = z.object({
  version: z.number().int().positive(),
  supersedes: z.number().int().optional(),
  perPersonLimit: z.number().int().nonnegative(),
  idCheckRequired: z.boolean(),
  wristbandRequired: z.boolean(),
  minorsPolicy: z.string(),
  reentryPolicy: z.string(),
  resalePolicy: z.string(),
  weatherPolicy: z.string(),
  promiseGracePeriodMin: z.number().int().nonnegative(),
  publicRules: z.array(z.string()),
  signageLines: z.array(z.string()),
  staffScript: z.array(z.string()),
});

const Code = z.string().min(1);
const Units = z.number().int().positive();

// ---------------------------------------------------------------------------
// Reading the current, complete policy -- CONFIRMED #2(b).
// ---------------------------------------------------------------------------

function strField(p: Record<string, unknown>, key: string, fallback = ""): string {
  const v = p[key];
  return typeof v === "string" ? v : fallback;
}

function numField(p: Record<string, unknown>, key: string, fallback = 0): number {
  const v = p[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function boolField(p: Record<string, unknown>, key: string, fallback = false): boolean {
  const v = p[key];
  return typeof v === "boolean" ? v : fallback;
}

function strListField(p: Record<string, unknown>, key: string): readonly string[] {
  const v = p[key];
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string");
}

export interface PolicySnapshot {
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
}

/**
 * The full terms of the CURRENT policy, read from the last complete
 * `PolicyVersionPublished` event on the stream -- not from `ProjectorState`,
 * which tracks only the two fields the ledger itself needs (version, grace
 * period) and drops the rest. A command that publishes a new policy version
 * without reading this carries every OTHER term (per-person limit, ID/
 * wristband requirements, minors/re-entry/resale/weather policy, public
 * rules, signage) back to its schema default the moment it fires -- CONFIRMED
 * #2(b). `null` means no policy has ever been published; there is nothing to
 * supersede.
 */
/**
 * Pure: scans already-loaded events for the last complete policy. Exported so
 * a test can lock down the carry-forward behaviour without a database.
 */
export function policySnapshotFromEvents(
  events: readonly { readonly type: string; readonly payload: unknown }[],
): PolicySnapshot | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.type !== "PolicyVersionPublished") continue;
    const p = asRecord(event.payload);
    return {
      perPersonLimit: numField(p, "perPersonLimit"),
      idCheckRequired: boolField(p, "idCheckRequired"),
      wristbandRequired: boolField(p, "wristbandRequired"),
      minorsPolicy: strField(p, "minorsPolicy"),
      reentryPolicy: strField(p, "reentryPolicy"),
      resalePolicy: strField(p, "resalePolicy"),
      weatherPolicy: strField(p, "weatherPolicy"),
      promiseGracePeriodMin: numField(p, "promiseGracePeriodMin"),
      publicRules: strListField(p, "publicRules"),
      signageLines: strListField(p, "signageLines"),
    };
  }
  return null;
}

async function currentPolicySnapshot(tenantId: string, launchId: string): Promise<PolicySnapshot | null> {
  const events = await loadEvents(tenantId, launchId, null);
  return policySnapshotFromEvents(events);
}

interface CrisisResponseInput {
  readonly cutoffThrough: string;
  readonly holdZoneId: string;
  readonly policyVersion: number;
}

/**
 * Pure: the fifteen events of a crisis response, given the validated input,
 * the CURRENT complete policy to supersede, and the handler context. No I/O --
 * exported so the wording and the policy carry-forward can both be tested
 * without a database. See CONFIRMED #2 on `ExecuteCrisisResponse` below for
 * why the language here is deliberately eligibility-only, and why every
 * `priorPolicy` field is threaded through untouched.
 */
export function buildCrisisResponseEvents(
  d: CrisisResponseInput,
  priorPolicy: PolicySnapshot,
  ctx: HandlerCtx,
): readonly DraftEvent[] {
  const responseId = ctx.ids.next("response");
  const broadcastId = ctx.ids.next("broadcast");
  const scriptVersion = d.policyVersion;
  const reason = "Inventory was withdrawn; the serviceable frontier moved.";
  // ELIGIBILITY language only -- never "served" or "reserved". This command
  // does not check the contiguous firm frontier, and the wording must not
  // imply that it did.
  const body =
    "Stock available for this drop has been reduced. Positions through " +
    d.cutoffThrough +
    " remain eligible for consideration under policy version " +
    String(d.policyVersion) +
    ". Eligibility is not a reservation: it does not mean those positions have been served or that stock " +
    "has been set aside. If you are behind that position we cannot serve you today, and we are telling " +
    "you now rather than at the door.";

  return [
    ev(
      "ResponseExecutionStarted",
      {
        responseId,
        cutoffThrough: d.cutoffThrough,
        holdZoneId: d.holdZoneId,
        policyVersion: d.policyVersion,
      },
      ctx,
      reason,
    ),
    ev("ZoneStateChanged", { zoneId: d.holdZoneId, to: "hold", reason }, ctx, reason),
    ev("CutoffApproved", { throughCredentialCode: d.cutoffThrough, reason }, ctx, reason),
    ev(
      "PolicyVersionPublished",
      {
        version: d.policyVersion,
        supersedes: d.policyVersion - 1,
        reason,
        // Carried forward from the policy this supersedes. CONFIRMED
        // #2(b): none of these may silently fall back to a schema default.
        perPersonLimit: priorPolicy.perPersonLimit,
        idCheckRequired: priorPolicy.idCheckRequired,
        wristbandRequired: priorPolicy.wristbandRequired,
        minorsPolicy: priorPolicy.minorsPolicy,
        reentryPolicy: priorPolicy.reentryPolicy,
        resalePolicy: priorPolicy.resalePolicy,
        weatherPolicy: priorPolicy.weatherPolicy,
        promiseGracePeriodMin: priorPolicy.promiseGracePeriodMin,
        publicRules: priorPolicy.publicRules,
        signageLines: priorPolicy.signageLines,
        staffScript: [
          "Say what changed and when it changed.",
          "Do not quote a wait time.",
          "Do not promise a specific colourway or size.",
          "The published cutoff is an eligibility boundary, not a guarantee of service -- do not tell a guest they are confirmed.",
        ],
      },
      ctx,
      reason,
    ),
    ev(
      "StationScriptVersionPublished",
      {
        version: scriptVersion,
        lines: [
          "Read this aloud, do not paraphrase.",
          "Positions through " + d.cutoffThrough + " remain eligible under the new policy.",
          "Eligible is not the same as served. Do not tell a guest they are confirmed.",
          "Beyond that position we cannot serve you today.",
          "We are not able to give you a wait time.",
        ],
      },
      ctx,
    ),
    ev("BroadcastDraftApproved", { broadcastId, audience: "queue", body }, ctx, reason),
    ev("DispatchAttempted", { broadcastId, adapter: "SIMULATED", outcome: "attempted" }, ctx),
    ev(
      "DispatchAttemptFailed",
      { broadcastId, detail: "The simulated gateway rejected the batch. Nothing was delivered." },
      ctx,
    ),
    ev(
      "ManualAnnouncementRequired",
      { broadcastId, reason: "Dispatch failed and the queue still has to be told." },
      ctx,
    ),
    ev("ManualAnnouncementLogged", { broadcastId, observedBy: ctx.actorId, zoneId: d.holdZoneId }, ctx),
    ev("StaffScriptAcknowledged", { scriptVersion, station: d.holdZoneId }, ctx),
    ev("RequiredActionResolved", { kind: "HOLD_ENTRY" }, ctx),
    ev("RequiredActionResolved", { kind: "APPROVE_CUTOFF" }, ctx),
    ev("RequiredActionResolved", { kind: "PUBLISH_UPDATE" }, ctx),
    ev("ResponseExecutionCompleted", { responseId, broadcastId }, ctx),
  ];
}

const HANDLERS: Record<CommandType, Handler> = {
  CreateLaunch: (raw, ctx) => {
    const parsed = z
      .object({
        name: Code,
        city: Code,
        venue: Code,
        opensAt: z.string().min(1),
        closesAt: z.string().min(1),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      bootstrap: {
        name: d.name,
        city: d.city,
        venue: d.venue,
        opensAt: d.opensAt,
        closesAt: d.closesAt,
      },
      events: [
        ev(
          "LaunchCreated",
          { name: d.name, city: d.city, venue: d.venue, opensAt: d.opensAt, closesAt: d.closesAt },
          ctx,
        ),
      ],
    };
  },

  PublishLaunchBrief: (raw, ctx) => {
    const parsed = z
      .object({
        brand: Code,
        product: Code,
        summary: z.string(),
        expectedUnits: z.number().int().nonnegative(),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "LaunchBriefPublished",
          { brand: d.brand, product: d.product, summary: d.summary, expectedUnits: d.expectedUnits },
          ctx,
        ),
      ],
    };
  },

  PublishZoneGraph: (raw, ctx) => {
    const parsed = z.object({ zones: z.array(ZoneSpecSchema).min(1) }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    return { ok: true, events: [ev("ZoneGraphPublished", { zones: parsed.data.zones }, ctx)] };
  },

  PublishRiskRegister: (raw, ctx) => {
    const parsed = z.object({ rows: z.array(RiskRowSchema) }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    return { ok: true, events: [ev("RiskRegisterPublished", { rows: parsed.data.rows }, ctx)] };
  },

  PublishPolicy: (raw, ctx) => {
    const parsed = PolicySchema.safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "PolicyVersionPublished",
          {
            version: d.version,
            supersedes: d.supersedes ?? null,
            perPersonLimit: d.perPersonLimit,
            idCheckRequired: d.idCheckRequired,
            wristbandRequired: d.wristbandRequired,
            minorsPolicy: d.minorsPolicy,
            reentryPolicy: d.reentryPolicy,
            resalePolicy: d.resalePolicy,
            weatherPolicy: d.weatherPolicy,
            promiseGracePeriodMin: d.promiseGracePeriodMin,
            publicRules: d.publicRules,
            signageLines: d.signageLines,
            staffScript: d.staffScript,
          },
          ctx,
        ),
      ],
    };
  },

  PublishStaffingPlan: (raw, ctx) => {
    const parsed = z
      .object({
        requirements: z.array(
          z.object({
            role: Code,
            fromHour: Code,
            toHour: Code,
            count: z.number().int().nonnegative(),
          }),
        ),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    return {
      ok: true,
      events: [ev("StaffingPlanPublished", { requirements: parsed.data.requirements }, ctx)],
    };
  },

  PublishCrewRoster: (raw, ctx) => {
    const parsed = z
      .object({
        shifts: z.array(
          z.object({
            id: Code,
            role: Code,
            person: Code,
            callTime: Code,
            endTime: Code,
            zoneId: z.string().optional(),
            standby: z.boolean(),
          }),
        ),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    return { ok: true, events: [ev("CrewRosterPublished", { shifts: parsed.data.shifts }, ctx)] };
  },

  EvaluateReadiness: (raw, ctx) => {
    const parsed = z.object({}).safeParse(raw ?? {});
    if (!parsed.success) return fail(parsed.error.issues);
    return { ok: true, events: [ev("ReadinessEvaluated", {}, ctx)] };
  },

  SetExpectedInventory: (raw, ctx) => {
    const parsed = z
      .object({ variantId: Code, units: z.number().int().nonnegative() })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [ev("InventoryExpectedSet", { variantId: d.variantId, units: d.units }, ctx)],
    };
  },

  ReceiveInventory: (raw, ctx) => {
    const parsed = z
      .object({
        lots: z.array(z.object({ lotId: Code, variantId: Code, units: Units })).min(1),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    return { ok: true, events: [ev("InventoryReceived", { lots: parsed.data.lots }, ctx)] };
  },

  InspectInventory: (raw, ctx) => {
    const parsed = z.object({ lotId: Code, units: Units }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return { ok: true, events: [ev("InventoryInspected", { lotId: d.lotId, units: d.units }, ctx)] };
  },

  ReleaseInventory: (raw, ctx) => {
    const parsed = z.object({ lotId: Code, units: Units }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [ev("InventoryReleasedToSaleable", { lotId: d.lotId, units: d.units }, ctx)],
    };
  },

  WithdrawInventory: (raw, ctx) => {
    const parsed = z.object({ lotId: Code, units: Units, reason: z.string().min(1) }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    // A withdrawal is the moment the back of the line stops being told the
    // truth unless somebody acts. The three actions it raises are the product.
    return {
      ok: true,
      events: [
        ev("InventoryWithdrawn", { lotId: d.lotId, units: d.units, reason: d.reason }, ctx, d.reason),
        ev(
          "RequiredActionRaised",
          { kind: "HOLD_ENTRY", detail: "Inventory was withdrawn while the queue was still moving." },
          ctx,
        ),
        ev(
          "RequiredActionRaised",
          { kind: "APPROVE_CUTOFF", detail: "The serviceable frontier has moved and needs a named approver." },
          ctx,
        ),
        ev(
          "RequiredActionRaised",
          { kind: "PUBLISH_UPDATE", detail: "Everyone still waiting has to be told what changed." },
          ctx,
        ),
      ],
    };
  },

  ReturnInventoryToInspection: (raw, ctx) => {
    const parsed = z.object({ lotId: Code, units: Units, reason: z.string().min(1) }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "InventoryReturnedToInspection",
          { lotId: d.lotId, units: d.units, reason: d.reason },
          ctx,
          d.reason,
        ),
      ],
    };
  },

  IssuePromise: (raw, ctx) => {
    const parsed = z
      .object({
        credentialCode: Code,
        partySize: z.number().int().positive(),
        variantId: z.string().nullable(),
        lotId: Code,
        units: Units,
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "PromiseIssued",
          {
            promiseId: ctx.ids.next("promise"),
            credentialCode: d.credentialCode,
            partySize: d.partySize,
            variantId: d.variantId,
            lotId: d.lotId,
            units: d.units,
          },
          ctx,
        ),
      ],
    };
  },

  ApproveCutoff: (raw, ctx) => {
    const parsed = z
      .object({ throughCredentialCode: Code, reason: z.string().min(1) })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "CutoffApproved",
          { throughCredentialCode: d.throughCredentialCode, reason: d.reason },
          ctx,
          d.reason,
        ),
        ev("RequiredActionResolved", { kind: "APPROVE_CUTOFF" }, ctx),
      ],
    };
  },

  RecordAnonymousCheckInBatch: (raw, ctx) => {
    const parsed = z.object({ count: z.number().int().positive(), zoneId: Code }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [ev("AnonymousCheckInBatchRecorded", { count: d.count, zoneId: d.zoneId }, ctx)],
    };
  },

  IssueCredential: (raw, ctx) => {
    const parsed = z
      .object({
        blockId: Code,
        counter: z.number().int().nonnegative(),
        partySize: z.number().int().positive(),
        accessibleLane: z.boolean().optional(),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    // Internally a credential is (launchId, blockId, counter). The display code
    // is derived here so every downstream projection shares one spelling.
    const credentialCode = d.blockId + "-" + String(d.counter).padStart(4, "0");
    return {
      ok: true,
      events: [
        ev(
          "CredentialIssued",
          {
            credentialCode,
            blockId: d.blockId,
            counter: d.counter,
            partySize: d.partySize,
            accessibleLane: d.accessibleLane ?? false,
          },
          ctx,
        ),
      ],
    };
  },

  ChangeCredentialState: (raw, ctx) => {
    const parsed = z
      .object({ credentialCode: Code, to: Code, reason: z.string().optional() })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "CredentialStateChanged",
          { credentialCode: d.credentialCode, to: d.to, reason: d.reason ?? null },
          ctx,
          d.reason,
        ),
      ],
    };
  },

  SplitParty: (raw, ctx) => {
    const parsed = z
      .object({ credentialCode: Code, childSizes: z.array(z.number().int().positive()).min(2) })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev("PartySplit", { credentialCode: d.credentialCode, childSizes: d.childSizes }, ctx),
      ],
    };
  },

  MarkPartyUnlocated: (raw, ctx) => {
    const parsed = z.object({ credentialCode: Code }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    return {
      ok: true,
      events: [ev("PartyUnlocated", { credentialCode: parsed.data.credentialCode }, ctx)],
    };
  },

  ConfirmPartyDeparture: (raw, ctx) => {
    const parsed = z.object({ credentialCode: Code, observedBy: Code }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "PartyDepartureConfirmed",
          { credentialCode: d.credentialCode, observedBy: d.observedBy },
          ctx,
        ),
      ],
    };
  },

  ChangeZoneState: (raw, ctx) => {
    const parsed = z
      .object({
        zoneId: Code,
        to: z.enum(["open", "constrained", "hold", "evacuate"]),
        reason: z.string().min(1),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev("ZoneStateChanged", { zoneId: d.zoneId, to: d.to, reason: d.reason }, ctx, d.reason),
      ],
    };
  },

  RecordCounter: (raw, ctx) => {
    const parsed = z
      .object({
        zoneId: Code,
        direction: z.enum(["in", "out"]),
        count: z.number().int().nonnegative(),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev("CounterRecorded", { zoneId: d.zoneId, direction: d.direction, count: d.count }, ctx),
      ],
    };
  },

  CorrectCounter: (raw, ctx) => {
    const parsed = z
      .object({
        counterEventSeq: z.number().int().positive(),
        correctedCount: z.number().int().nonnegative(),
        reason: z.string().min(1),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    // Append-only. The prior value, the actor and the reason all survive.
    return {
      ok: true,
      events: [
        ev(
          "CounterCorrected",
          {
            counterEventSeq: d.counterEventSeq,
            correctedCount: d.correctedCount,
            reason: d.reason,
          },
          ctx,
          d.reason,
        ),
      ],
    };
  },

  RecordWaitSamples: (raw, ctx) => {
    const parsed = z
      .object({ samplesMin: z.array(z.number().nonnegative()).min(1) })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    return {
      ok: true,
      events: [ev("WaitSampleBatchRecorded", { samplesMin: parsed.data.samplesMin }, ctx)],
    };
  },

  RecordStaffOverride: (raw, ctx) => {
    const parsed = z
      .object({
        subject: Code,
        priorState: Code,
        newState: Code,
        reason: z.string().min(1),
        expectedEffect: z.string().min(1),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "StaffOverrideRecorded",
          {
            subject: d.subject,
            priorState: d.priorState,
            newState: d.newState,
            reason: d.reason,
            expectedEffect: d.expectedEffect,
          },
          ctx,
          d.reason,
        ),
      ],
    };
  },

  BackfillStandby: (raw, ctx) => {
    const parsed = z.object({ replacedShiftId: Code, standbyShiftId: Code }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "StandbyBackfilled",
          { replacedShiftId: d.replacedShiftId, standbyShiftId: d.standbyShiftId },
          ctx,
        ),
      ],
    };
  },

  OpenIncident: (raw, ctx) => {
    const parsed = z
      .object({
        severity: z.enum(["S1", "S2", "S3", "S4"]),
        zoneId: Code,
        kind: Code,
        narrative: z.string().min(1),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "IncidentOpened",
          {
            incidentId: ctx.ids.next("incident"),
            severity: d.severity,
            zoneId: d.zoneId,
            kind: d.kind,
            narrative: d.narrative,
          },
          ctx,
        ),
      ],
    };
  },

  AddIncidentActivity: (raw, ctx) => {
    const parsed = z.object({ incidentId: Code, narrative: z.string().min(1) }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev("IncidentActivityAdded", { incidentId: d.incidentId, narrative: d.narrative }, ctx),
      ],
    };
  },

  CloseIncident: (raw, ctx) => {
    const parsed = z.object({ incidentId: Code, resolution: z.string().min(1) }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [ev("IncidentClosed", { incidentId: d.incidentId, resolution: d.resolution }, ctx)],
    };
  },

  /**
   * The crisis response. Fifteen events, individually sequenced, in ONE
   * transaction: either the whole response happened or none of it did. Half a
   * crisis response is the worst possible state to leave a launch in.
   *
   * CONFIRMED #2. Two things this command must never do:
   *
   *   (a) Announce the cutoff as service rendered. A cutoff is an ELIGIBILITY
   *       boundary -- who MAY still be considered under the new policy -- not
   *       a claim that the contiguous firm frontier reaches that position.
   *       Nothing here consults `contiguousFirmThrough`, and nothing here
   *       should: the wording below is honest at ANY frontier position,
   *       because it never claims one.
   *   (b) Publish a policy version that silently resets every OTHER term to
   *       its schema default. `currentPolicySnapshot` carries the existing
   *       per-person limit, ID/wristband requirements, minors/re-entry/
   *       resale/weather policy, grace period, public rules and signage
   *       forward untouched; only version, supersedes and the crisis staff
   *       script actually change here.
   */
  ExecuteCrisisResponse: async (raw, ctx) => {
    const parsed = z
      .object({
        cutoffThrough: Code,
        holdZoneId: Code,
        policyVersion: z.number().int().positive(),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;

    const priorPolicy = await currentPolicySnapshot(ctx.tenantId, ctx.launchId);
    if (priorPolicy === null) {
      return fail([
        {
          path: ["policyVersion"],
          message:
            "No policy has ever been published for this launch; a crisis response has no existing policy to supersede.",
        },
      ]);
    }

    return { ok: true, events: buildCrisisResponseEvents(d, priorPolicy, ctx) };
  },

  ApproveBroadcastDraft: (raw, ctx) => {
    const parsed = z.object({ audience: Code, body: z.string().min(1) }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "BroadcastDraftApproved",
          { broadcastId: ctx.ids.next("broadcast"), audience: d.audience, body: d.body },
          ctx,
        ),
      ],
    };
  },

  AttemptDispatch: (raw, ctx) => {
    const parsed = z
      .object({ broadcastId: Code, adapter: z.enum(["SIMULATED", "MANUAL"]) })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    if (d.adapter === "MANUAL") {
      return {
        ok: true,
        events: [
          ev(
            "DispatchAttempted",
            { broadcastId: d.broadcastId, adapter: d.adapter, outcome: "attempted" },
            ctx,
          ),
          ev(
            "ManualAnnouncementRequired",
            { broadcastId: d.broadcastId, reason: "The manual adapter cannot deliver anything itself." },
            ctx,
          ),
        ],
      };
    }
    return {
      ok: true,
      events: [
        ev("DispatchAttempted", { broadcastId: d.broadcastId, adapter: d.adapter }, ctx),
      ],
    };
  },

  LogManualAnnouncement: (raw, ctx) => {
    const parsed = z.object({ broadcastId: Code, observedBy: Code, zoneId: Code }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "ManualAnnouncementLogged",
          { broadcastId: d.broadcastId, observedBy: d.observedBy, zoneId: d.zoneId },
          ctx,
        ),
        ev("RequiredActionResolved", { kind: "MANUAL_ANNOUNCEMENT" }, ctx),
      ],
    };
  },

  AcknowledgeStaffScript: (raw, ctx) => {
    const parsed = z
      .object({ scriptVersion: z.number().int().nonnegative(), station: Code })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev("StaffScriptAcknowledged", { scriptVersion: d.scriptVersion, station: d.station }, ctx),
      ],
    };
  },

  RegisterMediaLink: (raw, ctx) => {
    const parsed = z
      .object({ url: z.string().min(1), capturer: Code, zoneId: Code, mediaType: Code })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "MediaLinkRegistered",
          {
            mediaId: ctx.ids.next("media"),
            url: d.url,
            capturer: d.capturer,
            zoneId: d.zoneId,
            mediaType: d.mediaType,
          },
          ctx,
        ),
      ],
    };
  },

  ChangeConsentState: (raw, ctx) => {
    const parsed = z
      .object({
        mediaId: Code,
        to: z.enum(["unknown", "restricted", "cleared", "rejected"]),
        reason: z.string().min(1),
      })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "ConsentStateChanged",
          { mediaId: d.mediaId, to: d.to, reason: d.reason },
          ctx,
          d.reason,
        ),
      ],
    };
  },

  FreezeLaunchReport: (raw, ctx) => {
    const parsed = z.object({ basisSeq: z.number().int().nonnegative() }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    // A frozen report is never silently regenerated: freezing is two events, a
    // request and the version it produced, and both stay in the log.
    return {
      ok: true,
      events: [
        ev("ReportFreezeRequested", { basisSeq: d.basisSeq }, ctx),
        ev("LaunchReportVersionFrozen", { basisSeq: d.basisSeq }, ctx),
      ],
    };
  },

  OpenClaim: (raw, ctx) => {
    const parsed = z
      .object({ credentialCode: Code, kind: Code, narrative: z.string().min(1) })
      .safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev(
          "ClaimOpened",
          {
            claimId: ctx.ids.next("claim"),
            credentialCode: d.credentialCode,
            kind: d.kind,
            narrative: d.narrative,
          },
          ctx,
        ),
      ],
    };
  },

  UpdateClaim: (raw, ctx) => {
    const parsed = z.object({ claimId: Code, status: Code, note: z.string().min(1) }).safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues);
    const d = parsed.data;
    return {
      ok: true,
      events: [
        ev("ClaimUpdated", { claimId: d.claimId, status: d.status, note: d.note }, ctx),
      ],
    };
  },
};

// ---------------------------------------------------------------------------
// The bus
// ---------------------------------------------------------------------------

export interface CommandBusDeps {
  /** From the signed session. Never from a request body. */
  readonly tenantId: string;
  readonly clock: Clock;
  readonly ids: IdFactory;
}

/** Takes a fully-formed CommandFailure so the discriminant stays a literal. */
function refuse(error: CommandFailure): CommandResult {
  return { ok: false, error };
}

export function httpStatusForFailure(code: CommandFailure["code"]): number {
  switch (code) {
    case "UNAUTHORIZED":
      return 403;
    case "VALIDATION_FAILED":
      return 400;
    case "IDEMPOTENCY_CONFLICT":
      return 409;
    case "PRECONDITION_FAILED":
      return 412;
    case "FROZEN":
      return 409;
    default:
      return 500;
  }
}

export function createCommandBus(deps: CommandBusDeps): CommandBus {
  return {
    async execute<P>(command: CommandEnvelope<P>): Promise<CommandResult> {
      const role = command.role;
      if (role === undefined) {
        return refuse({ code: "UNAUTHORIZED", message: "No signed session; a command needs a role." });
      }

      // 1. Recognition. Not payload validation: an unknown type has no
      //    permission entry and therefore cannot be authorised at all.
      if (!isCommandType(command.type)) {
        return refuse({
          code: "VALIDATION_FAILED",
          message: "Unknown command type: " + command.type + ".",
        });
      }

      // 2. Authorisation, before validation and before any mutation.
      const auth = authorise(command.type, role);
      if (!auth.ok) return refuse({ code: "UNAUTHORIZED", message: auth.message });

      if (carriesTenant(command.payload)) {
        return refuse({
          code: "VALIDATION_FAILED",
          message:
            "A command payload may not carry tenantId. Tenancy comes from the signed session.",
        });
      }
      if (typeof command.launchId !== "string" || command.launchId.length === 0) {
        return refuse({ code: "VALIDATION_FAILED", message: "launchId is required." });
      }
      if (typeof command.idempotencyKey !== "string" || command.idempotencyKey.length === 0) {
        return refuse({ code: "VALIDATION_FAILED", message: "idempotencyKey is required." });
      }

      // 3. Validation, inside the handler where the payload type is known.
      const ctx: HandlerCtx = {
        nowIso: deps.clock.now(),
        ids: deps.ids,
        actorId: command.actorId ?? role,
        role,
        tenantId: deps.tenantId,
        launchId: command.launchId,
      };
      const handled = await HANDLERS[command.type](command.payload, ctx);
      if (!handled.ok) {
        return {
          ok: false,
          error: {
            code: "VALIDATION_FAILED",
            message: "The command payload is not valid for " + command.type + ".",
            issues: handled.issues,
          },
        };
      }

      // 4. Append. One transaction, idempotent on (tenant, launch, key).
      const appended = await appendEvents({
        tenantId: deps.tenantId,
        launchId: command.launchId,
        commandType: command.type,
        idempotencyKey: command.idempotencyKey,
        requestHash: computeRequestHash(command.type, command.payload),
        actorId: ctx.actorId,
        actorRole: role,
        nowIso: ctx.nowIso,
        events: handled.events,
        bootstrap: handled.bootstrap,
      });

      if (appended.ok) {
        return {
          ok: true,
          throughSeq: appended.throughSeq,
          emitted: appended.emitted,
          replayed: appended.replayed,
        };
      }
      return { ok: false, error: appended.error };
    },
  };
}
