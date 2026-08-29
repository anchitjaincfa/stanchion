/**
 * The read path this workstream is allowed to use.
 *
 * Two rules shape this file.
 *
 * 1. A frozen report is built from `asOf(basisSeq)` and from nothing else. The
 *    `FrozenReportSource` interface deliberately has no method that returns the
 *    current state, so a report builder holding one of these CANNOT read a
 *    projection that has moved on. Replay needs a head sequence to size its
 *    slider, so that lives on the wider `ReplaySource` interface, which the
 *    report builder never receives.
 *
 * 2. Redaction is server-side. The audience travels in the query and the server
 *    materialises the pre-redacted projection for it. The client-side guard
 *    below is a tripwire, not the mechanism: if a payload for a client audience
 *    ever contains a forbidden field, we refuse to render rather than hide it
 *    in React and hope.
 */
import type { AudienceClass } from "../../kernel/ports/command-bus";
import type {
  ClientProjection,
  ConsoleProjection,
  StationProjection,
} from "../../contracts/projections";
import { CLIENT_FORBIDDEN_FIELDS } from "../../contracts/projections";

export type { AudienceClass };

export const AUDIENCES: readonly AudienceClass[] = ["operator", "auditor", "client", "station"];

export const AUDIENCE_LABEL: Record<AudienceClass, string> = {
  operator: "Operator (agency crew)",
  auditor: "Auditor / insurer",
  client: "Brand client",
  station: "Station device",
};

/**
 * One snapshot, discriminated by the projection the audience is served. The
 * union is what stops a component written for the operator console from being
 * pointed at a client payload and silently reading `undefined`.
 */
export type ReplaySnapshot =
  | { readonly kind: "console"; readonly audience: "operator" | "auditor"; readonly state: ConsoleProjection }
  | { readonly kind: "client"; readonly audience: "client"; readonly state: ClientProjection }
  | { readonly kind: "station"; readonly audience: "station"; readonly state: StationProjection };

export interface SnapshotEnvelope {
  readonly projectorVersion: number;
  /** The sequence the projection actually ran through. */
  readonly throughSeq: number;
  /** The sequence that was asked for. Equal to throughSeq for a clean as-of read. */
  readonly requestedSeq: number;
  readonly snapshot: ReplaySnapshot;
  /** Where this came from. Rendered in the UI; a report must never look live when it is not. */
  readonly origin: SnapshotOrigin;
}

export type SnapshotOrigin = "api" | "local-fixture";

export interface AsOfRequest {
  readonly launchId: string;
  readonly audience: AudienceClass;
  /** Recorded launch sequence. Never a wall-clock timestamp. */
  readonly seq: number;
}

/** A frozen report version, as recorded by `LaunchReportVersionFrozen`. */
export interface ReportVersionRecord {
  readonly version: number;
  readonly basisSeq: number;
  readonly projectorVersion: number;
  /** Sequence of the freeze event itself, which is always later than the basis. */
  readonly frozenAtSeq: number;
  /** Recorded instant of the freeze event. Evidence only, never an ordering key. */
  readonly frozenAt: string;
  readonly signatory: string;
  readonly authority: string;
  /** Why a later version exists. Null on version 1. */
  readonly reason: string | null;
  readonly supersedes: number | null;
  /** Digest recorded at freeze time, for comparison against a rebuild. */
  readonly contentDigest: string | null;
}

/** Everything a frozen report is permitted to read. Note the absence of `current`. */
export interface FrozenReportSource {
  asOf(request: AsOfRequest): Promise<SnapshotEnvelope>;
  reportVersions(launchId: string): Promise<readonly ReportVersionRecord[]>;
}

/** Replay may additionally ask how far the stream has run, to size its slider. */
export interface ReplaySource extends FrozenReportSource {
  headSeq(launchId: string): Promise<number>;
  firstSeq(launchId: string): Promise<number>;
}

// ---------------------------------------------------------------------------
// HTTP source
// ---------------------------------------------------------------------------

/**
 * The as-of read endpoint.
 *
 * `POST /api/launches/{id}/queries` is the one read path the runtime-data
 * workstream actually publishes — see AGENTS.md and the route itself. It takes
 * a body of `{ audience, view?, asOfSeq? }`; `view` only means something for
 * the station audience (it names the station), which after-action never asks
 * for by identity, so it is omitted here.
 */
export function queriesUrl(launchId: string): string {
  return "/api/launches/" + encodeURIComponent(launchId) + "/queries";
}

/**
 * There is no live endpoint yet for the list of frozen report versions — the
 * queries endpoint answers one audience-narrowed *state*, not a version
 * ledger, and `ConsoleProjection` does not carry one. Until the runtime-data
 * workstream publishes one, this intentionally keeps pointing at a route that
 * does not exist, so `createFallbackSource` falls back to the fixture honestly
 * (with the visible banner) rather than this file inventing data server-side
 * state cannot yet back.
 */
export function reportVersionsUrl(launchId: string): string {
  return "/api/launches/" + encodeURIComponent(launchId) + "/projection?view=report-versions";
}

export function streamHeadUrl(launchId: string): string {
  return "/api/launches/" + encodeURIComponent(launchId) + "/console?since=0";
}

interface RawEnvelope {
  readonly projectorVersion?: unknown;
  readonly throughSeq?: unknown;
  readonly state?: unknown;
}

export class ProjectionUnavailableError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ProjectionUnavailableError";
    this.status = status;
  }
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { accept: "application/json" } });
  if (!response.ok) {
    throw new ProjectionUnavailableError(
      "Projection read failed with HTTP " + String(response.status),
      response.status,
    );
  }
  return (await response.json()) as unknown;
}

interface QueriesRequestBody {
  readonly audience: AudienceClass;
  readonly asOfSeq: number;
}

async function postQueries(
  launchId: string,
  payload: QueriesRequestBody,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetch(queriesUrl(launchId), {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new ProjectionUnavailableError(
      "Projection read failed with HTTP " + String(response.status),
      response.status,
    );
  }
  const body = (await response.json()) as unknown;
  const record = asRecord(body);
  if (record === null || record["ok"] !== true) {
    throw new ProjectionUnavailableError("Projection read did not answer ok: true", 502);
  }
  return body;
}

/**
 * `state` normally arrives already decoded, but a jsonb column read through a
 * layer that does not know its shape can hand it back as a JSON-encoded
 * string instead of the parsed value. Rather than let that surface as
 * "field X is missing" deep inside a report, unwrap it once, here, and fall
 * back to the raw value untouched if it turns out not to be JSON at all.
 */
function parseMaybeJsonString(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/**
 * The auditor audience is served `AuditorProjection` — `{ console, evidence,
 * note }` — not a bare `ConsoleProjection`. Every consumer in this workstream
 * (report, replay, claims) reads console-shaped fields straight off the
 * snapshot, so the auditor case is unwrapped to its `.console` here, once,
 * rather than in each of those call sites.
 */
function unwrapAuditorConsole(audience: AudienceClass, state: unknown): unknown {
  if (audience !== "auditor") return state;
  const record = asRecord(state);
  if (record === null || !("console" in record)) return state;
  return record["console"];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function numberField(record: Record<string, unknown>, key: string): number | null {
  const v = record[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function stringField(record: Record<string, unknown>, key: string): string | null {
  const v = record[key];
  return typeof v === "string" ? v : null;
}

/**
 * Optional-field probe.
 *
 * `ConsoleProjection` is frozen and carries no admitted-count, no queue depth
 * and no first-arrival instant, so several report sections have no source and
 * correctly render as unavailable. If the runtime projection later grows those
 * fields, this probe picks them up without a contract change and without any
 * feature inventing a number in the meantime.
 */
export function probeNumber(state: unknown, key: string): number | null {
  const record = asRecord(state);
  return record ? numberField(record, key) : null;
}

export function probeString(state: unknown, key: string): string | null {
  const record = asRecord(state);
  return record ? stringField(record, key) : null;
}

/**
 * Fail-closed audience tripwire. Server-side redaction is the mechanism; this
 * catches a regression in it before the payload reaches a screen.
 */
export function findForbiddenFields(audience: AudienceClass, state: unknown): string[] {
  if (audience !== "client") return [];
  const found = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (CLIENT_FORBIDDEN_FIELDS.includes(key)) found.add(key);
      walk(value);
    }
  };
  walk(state);
  return Array.from(found).sort();
}

function snapshotFor(audience: AudienceClass, state: unknown): ReplaySnapshot {
  if (audience === "client") {
    return { kind: "client", audience: "client", state: state as ClientProjection };
  }
  if (audience === "station") {
    return { kind: "station", audience: "station", state: state as StationProjection };
  }
  return { kind: "console", audience, state: state as ConsoleProjection };
}

export interface HttpSourceOptions {
  readonly fetchSignal?: AbortSignal;
}

export function createHttpSource(options: HttpSourceOptions = {}): ReplaySource {
  const signal = options.fetchSignal;

  const readAsOf = async (request: AsOfRequest): Promise<SnapshotEnvelope> => {
    const body = await postQueries(
      request.launchId,
      { audience: request.audience, asOfSeq: request.seq },
      signal,
    );
    const record = asRecord(body);
    if (!record) throw new ProjectionUnavailableError("Projection response was not an object", 502);
    const raw: RawEnvelope = record;
    const state = parseMaybeJsonString(raw.state ?? null);
    const forbidden = findForbiddenFields(request.audience, state);
    if (forbidden.length > 0) {
      throw new ProjectionUnavailableError(
        "Refusing to render: the client payload contained restricted field(s) " + forbidden.join(", "),
        500,
      );
    }
    const unwrapped = unwrapAuditorConsole(request.audience, state);
    return {
      projectorVersion: typeof raw.projectorVersion === "number" ? raw.projectorVersion : 0,
      throughSeq: typeof raw.throughSeq === "number" ? raw.throughSeq : request.seq,
      requestedSeq: request.seq,
      snapshot: snapshotFor(request.audience, unwrapped),
      origin: "api",
    };
  };

  return {
    asOf: readAsOf,
    async reportVersions(launchId: string): Promise<readonly ReportVersionRecord[]> {
      const body = await getJson(reportVersionsUrl(launchId), signal);
      const record = asRecord(body);
      const list = record ? record["state"] : null;
      if (!Array.isArray(list)) return [];
      const out: ReportVersionRecord[] = [];
      for (const item of list) {
        const r = asRecord(item);
        if (!r) continue;
        const version = numberField(r, "version");
        const basisSeq = numberField(r, "basisSeq");
        if (version === null || basisSeq === null) continue;
        out.push({
          version,
          basisSeq,
          projectorVersion: numberField(r, "projectorVersion") ?? 0,
          frozenAtSeq: numberField(r, "frozenAtSeq") ?? basisSeq,
          frozenAt: stringField(r, "frozenAt") ?? "",
          signatory: stringField(r, "signatory") ?? "",
          authority: stringField(r, "authority") ?? "",
          reason: stringField(r, "reason"),
          supersedes: numberField(r, "supersedes"),
          contentDigest: stringField(r, "contentDigest"),
        });
      }
      out.sort((a, b) => a.version - b.version);
      return out;
    },
    async headSeq(launchId: string): Promise<number> {
      const body = await getJson(streamHeadUrl(launchId), signal);
      const record = asRecord(body);
      if (!record) return 0;
      return numberField(record, "highWatermark") ?? numberField(record, "throughSeq") ?? 0;
    },
    async firstSeq(): Promise<number> {
      // The console delta contract does not expose the first recorded sequence.
      // Sequences are 1-based per launch, so 1 is correct rather than assumed.
      return 1;
    },
  };
}
