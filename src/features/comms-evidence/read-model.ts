/**
 * Narrowing untrusted projection payloads.
 *
 * Rule 6: redaction is server-side. This module does not redact — it cannot,
 * and pretending otherwise is exactly the mistake the rule names. What it does
 * is the other half of the discipline:
 *
 *   1. It reconstructs each projection FIELD BY FIELD from the named contract
 *      shape, so a payload that carries more than the audience should see is
 *      structurally unable to reach a component through this path.
 *   2. It refuses a client-audience payload outright if it contains any of
 *      `CLIENT_FORBIDDEN_FIELDS`, because that is a server-side redaction
 *      failure and rendering a narrowed copy of it would hide the bug.
 *   3. A missing metric becomes `unavailable`, never 0.
 *
 * Hand-written guards rather than a schema library: the build machine is a
 * Vercel deployment and nobody here can run a compiler, so the boring construct
 * wins.
 */
import type {
  ClientProjection,
  CommsProjection,
  GuestPassProjection,
  MediaProjection,
} from "../../contracts/projections";
import { CLIENT_FORBIDDEN_FIELDS } from "../../contracts/projections";
import type {
  ConsentState,
  DispatchStatus,
  GuestPassState,
  IncidentSeverity,
  LaunchPhase,
} from "../../contracts/events";
import type { Metric } from "../../kernel/ports/provenance";
import { measured, unavailable } from "../../kernel/ports/provenance";

// ---- primitives -----------------------------------------------------------

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function strOr(v: unknown, fallback: string): string {
  const s = str(v);
  return s === null ? fallback : s;
}

function numOr(v: unknown, fallback: number): number {
  const n = num(v);
  return n === null ? fallback : n;
}

function nullableStr(v: unknown): string | null {
  return str(v);
}

function arr(v: unknown): readonly unknown[] {
  return Array.isArray(v) ? v : [];
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  const s = str(v);
  if (s === null) return fallback;
  for (const a of allowed) {
    if (a === s) return a;
  }
  return fallback;
}

function oneOfStrict<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  const s = str(v);
  if (s === null) return null;
  for (const a of allowed) {
    if (a === s) return a;
  }
  return null;
}

const DISPATCH_STATUSES: readonly DispatchStatus[] = [
  "drafted",
  "approved",
  "attempted",
  "accepted_delivery_unverified",
  "failed",
  "acknowledged",
  "announced_manually",
];

const CONSENT_STATES: readonly ConsentState[] = ["unknown", "restricted", "cleared", "rejected"];

const GUEST_PASS_STATES: readonly GuestPassState[] = [
  "waiting_forecast_only",
  "waiting_firm_promise",
  "waiting_no_promise",
  "at_risk",
  "cutoff_ineligible",
  "admitted",
  "redeemed",
];

const LAUNCH_PHASES: readonly LaunchPhase[] = [
  "planning",
  "ready",
  "open",
  "hold",
  "closed",
  "reported",
];

const SEVERITIES: readonly IncidentSeverity[] = ["S1", "S2", "S3", "S4"];

const UNAVAILABLE_REASONS = ["not_measured", "insufficient_data", "not_applicable"] as const;

const PROVENANCE_TAGS = [
  "STATUTE",
  "STANDARD",
  "INDUSTRY-PRACTICE",
  "PROPOSED",
  "UNVERIFIED",
  "ESTIMATE",
  "OBSERVED",
  "DERIVED",
] as const;

// ---- metrics --------------------------------------------------------------

function parseMetric<T>(
  v: unknown,
  parseValue: (raw: unknown) => T | null,
  absentNote: string,
): Metric<T> {
  if (!isRecord(v)) return unavailable("not_measured", absentNote);
  if (v["kind"] === "unavailable") {
    const reason = oneOf(v["reason"], UNAVAILABLE_REASONS, "not_measured");
    const note = str(v["note"]);
    return note === null ? unavailable(reason) : unavailable(reason, note);
  }
  if (v["kind"] !== "measured") return unavailable("not_measured", absentNote);
  const value = parseValue(v["value"]);
  if (value === null) return unavailable("insufficient_data", absentNote);
  const seqsRaw = arr(v["inputSeqs"]);
  const inputSeqs: number[] = [];
  for (const s of seqsRaw) {
    const n = num(s);
    if (n !== null) inputSeqs.push(n);
  }
  const formula = str(v["formula"]);
  const source = str(v["source"]);
  const caveat = str(v["caveat"]);
  const age = num(v["observationAgeSec"]);
  const extra: {
    formula?: string;
    inputSeqs?: readonly number[];
    observationAgeSec?: number;
    source?: string;
    caveat?: string;
  } = {};
  if (formula !== null) extra.formula = formula;
  if (inputSeqs.length > 0) extra.inputSeqs = inputSeqs;
  if (age !== null) extra.observationAgeSec = age;
  if (source !== null) extra.source = source;
  if (caveat !== null) extra.caveat = caveat;
  return measured(value, oneOf(v["provenance"], PROVENANCE_TAGS, "UNVERIFIED"), extra);
}

export function parseNumberMetric(v: unknown, absentNote: string): Metric<number> {
  return parseMetric<number>(v, (raw) => num(raw), absentNote);
}

export function parseSpanMetric(
  v: unknown,
  absentNote: string,
): Metric<{ low: number; high: number }> {
  return parseMetric<{ low: number; high: number }>(
    v,
    (raw) => {
      if (!isRecord(raw)) return null;
      const low = num(raw["low"]);
      const high = num(raw["high"]);
      if (low === null || high === null) return null;
      return { low, high };
    },
    absentNote,
  );
}

// ---- comms ----------------------------------------------------------------

export function parseCommsProjection(raw: unknown): CommsProjection | null {
  if (!isRecord(raw)) return null;
  const broadcastsRaw = arr(raw["broadcasts"]);
  const broadcasts: CommsProjection["broadcasts"][number][] = [];
  for (const b of broadcastsRaw) {
    if (!isRecord(b)) continue;
    const id = str(b["id"]);
    if (id === null) continue;
    const attemptsRaw = arr(b["attempts"]);
    const attempts: { seq: number; status: DispatchStatus; detail: string }[] = [];
    for (const a of attemptsRaw) {
      if (!isRecord(a)) continue;
      const seq = num(a["seq"]);
      const status = oneOfStrict(a["status"], DISPATCH_STATUSES);
      if (seq === null || status === null) continue;
      attempts.push({ seq, status, detail: strOr(a["detail"], "") });
    }
    broadcasts.push({
      id,
      audience: strOr(b["audience"], ""),
      body: strOr(b["body"], ""),
      approvedBy: nullableStr(b["approvedBy"]),
      status: oneOf(b["status"], DISPATCH_STATUSES, "drafted"),
      adapter: nullableStr(b["adapter"]),
      attempts,
    });
  }
  return {
    broadcasts,
    deliveryConfirmed: parseNumberMetric(
      raw["deliveryConfirmed"],
      "the projection carried no confirmed-receipt figure",
    ),
    failed: numOr(raw["failed"], 0),
    manualAnnouncementsObserved: numOr(raw["manualAnnouncementsObserved"], 0),
    staffAcknowledgements: numOr(raw["staffAcknowledgements"], 0),
  };
}

// ---- client ---------------------------------------------------------------

/**
 * Deep key scan for fields the client audience must never receive. Returns the
 * dotted paths of every hit, so a leak can be reported precisely rather than as
 * a boolean.
 */
export function scanForbiddenFields(value: unknown, trail = ""): readonly string[] {
  const hits: string[] = [];
  const walk = (node: unknown, path: string, depth: number): void => {
    if (depth > 12) return;
    if (Array.isArray(node)) {
      node.forEach((child, i) => walk(child, path + "[" + i + "]", depth + 1));
      return;
    }
    if (!isRecord(node)) return;
    for (const key of Object.keys(node)) {
      const here = path === "" ? key : path + "." + key;
      for (const forbidden of CLIENT_FORBIDDEN_FIELDS) {
        if (key === forbidden) hits.push(here);
      }
      walk(node[key], here, depth + 1);
    }
  };
  walk(value, trail, 0);
  return hits;
}

export type ClientParse =
  | { readonly ok: true; readonly projection: ClientProjection }
  | { readonly ok: false; readonly reason: "malformed" }
  | { readonly ok: false; readonly reason: "redaction_failure"; readonly fields: readonly string[] };

/**
 * The brand's window. If the payload carries a forbidden field the server has
 * failed to redact, and this refuses it: quietly rendering a narrowed copy
 * would leave a real leak in place and invisible.
 */
export function parseClientProjection(raw: unknown): ClientParse {
  if (!isRecord(raw)) return { ok: false, reason: "malformed" };
  const leaks = scanForbiddenFields(raw);
  if (leaks.length > 0) return { ok: false, reason: "redaction_failure", fields: leaks };

  const counts: Record<IncidentSeverity, number> = { S1: 0, S2: 0, S3: 0, S4: 0 };
  const countsRaw = raw["incidentCounts"];
  if (isRecord(countsRaw)) {
    for (const sev of SEVERITIES) {
      counts[sev] = numOr(countsRaw[sev], 0);
    }
  }

  return {
    ok: true,
    projection: {
      launchId: strOr(raw["launchId"], ""),
      name: strOr(raw["name"], ""),
      throughSeq: numOr(raw["throughSeq"], 0),
      projectorVersion: numOr(raw["projectorVersion"], 0),
      phase: oneOf(raw["phase"], LAUNCH_PHASES, "planning"),
      checkedIn: parseNumberMetric(
        raw["checkedIn"],
        "the client projection carried no headcount",
      ),
      cutoffThrough: nullableStr(raw["cutoffThrough"]),
      cutoffApprovedBy: nullableStr(raw["cutoffApprovedBy"]),
      unitsReserved: numOr(raw["unitsReserved"], 0),
      unitsWithdrawn: numOr(raw["unitsWithdrawn"], 0),
      incidentCounts: counts,
      openIncidents: numOr(raw["openIncidents"], 0),
      policyVersion: numOr(raw["policyVersion"], 0),
      lastUpdateHeadline: nullableStr(raw["lastUpdateHeadline"]),
    },
  };
}

// ---- guest pass -----------------------------------------------------------

export function parseGuestPassProjection(raw: unknown): GuestPassProjection | null {
  if (!isRecord(raw)) return null;
  const code = str(raw["credentialCode"]);
  const state = oneOfStrict(raw["state"], GUEST_PASS_STATES);
  if (code === null || state === null) return null;
  const waitRaw = raw["waitRangeMin"];
  return {
    credentialCode: code,
    state,
    positionBand: strOr(raw["positionBand"], ""),
    policyVersion: numOr(raw["policyVersion"], 0),
    headline: strOr(raw["headline"], ""),
    detail: strOr(raw["detail"], ""),
    waitRangeMin:
      waitRaw === null || waitRaw === undefined
        ? null
        : parseSpanMetric(waitRaw, "no wait range was published for this pass"),
  };
}

// ---- media ----------------------------------------------------------------

export function parseMediaProjection(raw: unknown): MediaProjection | null {
  if (!isRecord(raw)) return null;
  const itemsRaw = arr(raw["items"]);
  const items: MediaProjection["items"][number][] = [];
  for (const it of itemsRaw) {
    if (!isRecord(it)) continue;
    const id = str(it["id"]);
    const url = str(it["url"]);
    if (id === null || url === null) continue;
    items.push({
      id,
      url,
      capturer: strOr(it["capturer"], ""),
      zoneId: strOr(it["zoneId"], ""),
      mediaType: strOr(it["mediaType"], ""),
      consent: oneOf(it["consent"], CONSENT_STATES, "unknown"),
      includedInReport: it["includedInReport"] === true,
    });
  }
  return { items, note: strOr(raw["note"], "") };
}

/**
 * Evidence the frozen `MediaProjection` has no field for: capture time, the
 * consent trail, and share attempts. Parsed from optional sidecar keys so the
 * registry lights up the moment the server carries them, and says "not recorded"
 * rather than "none" until then. See the workstream report.
 */
export interface MediaEvidenceEntry {
  readonly seq: number;
  readonly from: ConsentState | null;
  readonly to: ConsentState;
  readonly actor: string;
  readonly reason: string;
}

export interface MediaShareAttempt {
  readonly seq: number;
  readonly recipient: string;
  readonly outcome: DispatchStatus;
  readonly detail: string;
}

export interface MediaEvidence {
  readonly capturedAt: string | null;
  readonly registeredAtSeq: number | null;
  /** null means the projection does not expose a trail at all. */
  readonly consentHistory: readonly MediaEvidenceEntry[] | null;
  /** null means the projection does not expose share attempts at all. */
  readonly shareAttempts: readonly MediaShareAttempt[] | null;
}

export function parseMediaEvidence(raw: unknown): Readonly<Record<string, MediaEvidence>> {
  const out: Record<string, MediaEvidence> = {};
  if (!isRecord(raw)) return out;
  const itemsRaw = arr(raw["items"]);
  for (const it of itemsRaw) {
    if (!isRecord(it)) continue;
    const id = str(it["id"]);
    if (id === null) continue;

    let consentHistory: MediaEvidenceEntry[] | null = null;
    if (Array.isArray(it["consentHistory"])) {
      consentHistory = [];
      for (const h of arr(it["consentHistory"])) {
        if (!isRecord(h)) continue;
        const seq = num(h["seq"]);
        const to = oneOfStrict(h["to"], CONSENT_STATES);
        if (seq === null || to === null) continue;
        consentHistory.push({
          seq,
          from: oneOfStrict(h["from"], CONSENT_STATES),
          to,
          actor: strOr(h["actor"], ""),
          reason: strOr(h["reason"], ""),
        });
      }
    }

    let shareAttempts: MediaShareAttempt[] | null = null;
    if (Array.isArray(it["shareAttempts"])) {
      shareAttempts = [];
      for (const s of arr(it["shareAttempts"])) {
        if (!isRecord(s)) continue;
        const seq = num(s["seq"]);
        const outcome = oneOfStrict(s["outcome"], DISPATCH_STATUSES);
        if (seq === null || outcome === null) continue;
        shareAttempts.push({
          seq,
          recipient: strOr(s["recipient"], ""),
          outcome,
          detail: strOr(s["detail"], ""),
        });
      }
    }

    out[id] = {
      capturedAt: nullableStr(it["capturedAt"]),
      registeredAtSeq: num(it["registeredAtSeq"]),
      consentHistory,
      shareAttempts,
    };
  }
  return out;
}

// ---- selecting a sub-projection out of an audience payload ----------------

/**
 * The query endpoint returns one audience payload per class, so the operator
 * console arrives whole and the comms register is a field on it.
 */
export function selectComms(state: unknown): CommsProjection | null {
  if (!isRecord(state)) return null;
  return parseCommsProjection(state["comms"]);
}

export type MediaSelection =
  | {
      readonly kind: "ready";
      readonly projection: MediaProjection;
      readonly evidence: Readonly<Record<string, MediaEvidence>>;
    }
  /** The payload carried no media register at all. Not the same as an empty one. */
  | { readonly kind: "absent" }
  | { readonly kind: "malformed" };

export function selectMedia(state: unknown): MediaSelection {
  if (!isRecord(state)) return { kind: "malformed" };
  const raw = state["media"];
  if (raw === undefined || raw === null) return { kind: "absent" };
  const projection = parseMediaProjection(raw);
  if (projection === null) return { kind: "malformed" };
  return { kind: "ready", projection, evidence: parseMediaEvidence(raw) };
}
