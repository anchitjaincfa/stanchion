/**
 * Audience narrowing.
 *
 * The server materialises one pre-redacted projection per audience class. The
 * narrowing here DROPS fields; it never hides them. A client payload that still
 * carries a restricted field but relies on a component not to render it is not
 * redacted, it is leaked, and anyone with devtools can read it.
 *
 * `assertClientSafe` walks the finished payload and refuses any key named in
 * CLIENT_FORBIDDEN_FIELDS, so a future field added to ConsoleProjection cannot
 * quietly ride along into the brand's view.
 */
import type { IncidentSeverity } from "../contracts/events";
import type {
  ClientProjection,
  ConsoleProjection,
  RequiredActionProjection,
  StationProjection,
} from "../contracts/projections";
import { CLIENT_FORBIDDEN_FIELDS } from "../contracts/projections";
import type { AudienceClass } from "../kernel/ports/command-bus";
import type { StationContext } from "./projector-core";

/**
 * The auditor sees the operator console plus an evidence index: what happened,
 * in what recorded order, under whose authority. It carries no event payloads,
 * because raw events never reach a browser.
 */
export interface AuditorEvidenceRow {
  readonly seq: number;
  readonly type: string;
  readonly actorId: string;
  readonly actorRole: string;
  /** Device or authoring time. Evidence only; the index is ordered by seq. */
  readonly occurredAt: string;
  readonly recordedAt: string;
  readonly approvedBy: string | null;
  readonly authority: string | null;
  readonly reason: string | null;
}

export interface AuditorProjection {
  readonly console: ConsoleProjection;
  readonly evidence: readonly AuditorEvidenceRow[];
  readonly note: string;
}

function firstLine(text: string, limit = 140): string {
  const line = text.split("\n")[0].trim();
  return line.length <= limit ? line : line.slice(0, limit - 1) + "…";
}

/**
 * The brand's view: approved operational facts and who approved them. No
 * contact data, no accommodation data, no internal risk notes, no credential
 * secrets, no raw counters.
 */
export function toClientProjection(c: ConsoleProjection): ClientProjection {
  const incidentCounts: Record<IncidentSeverity, number> = { S1: 0, S2: 0, S3: 0, S4: 0 };
  for (const incident of c.incidents) incidentCounts[incident.severity] += 1;

  let headline: string | null = null;
  for (const broadcast of c.comms.broadcasts) {
    if (broadcast.status === "drafted") continue;
    headline = firstLine(broadcast.body);
  }

  return {
    launchId: c.launchId,
    name: c.name,
    throughSeq: c.throughSeq,
    projectorVersion: c.projectorVersion,
    phase: c.phase,
    checkedIn: c.checkedIn,
    cutoffThrough: c.ledger.cutoffThrough,
    cutoffApprovedBy: c.ledger.cutoffApprovedBy,
    unitsReserved: c.inventory.byState.reserved,
    unitsWithdrawn: c.inventory.byState.withdrawn,
    incidentCounts,
    openIncidents: c.incidents.filter((i) => i.open).length,
    policyVersion: c.policyVersion,
    lastUpdateHeadline: headline,
  };
}

/**
 * A station phone. No commercial data, no client identities, no ledger
 * internals: a state, a script, a cutoff and the actions still open.
 */
export function toStationProjection(
  c: ConsoleProjection,
  ctx: StationContext,
): StationProjection {
  const openActions: readonly RequiredActionProjection[] = c.requiredActions.filter(
    (a) => a.resolvedAtSeq === null,
  );
  return {
    launchId: c.launchId,
    throughSeq: c.throughSeq,
    projectorVersion: c.projectorVersion,
    station: ctx.station,
    zoneState: ctx.zoneState,
    script: ctx.script,
    scriptVersion: ctx.scriptVersion,
    acknowledged: ctx.acknowledged,
    cutoffThrough: c.ledger.cutoffThrough,
    unitsRemainingLabel: ctx.unitsRemainingLabel,
    openActions,
  };
}

export function toAuditorProjection(
  c: ConsoleProjection,
  evidence: readonly AuditorEvidenceRow[],
): AuditorProjection {
  return {
    console: c,
    evidence,
    note:
      "Ordered by recorded sequence. occurredAt is device or authoring time and is evidence only, never an ordering key.",
  };
}

export type AudiencePayload =
  | ConsoleProjection
  | StationProjection
  | ClientProjection
  | AuditorProjection;

export interface NarrowInput {
  readonly console: ConsoleProjection;
  readonly station: StationContext | null;
  readonly evidence: readonly AuditorEvidenceRow[];
}

export function narrowFor(audience: AudienceClass, input: NarrowInput): AudiencePayload {
  switch (audience) {
    case "operator":
      return input.console;
    case "station":
      return input.station === null
        ? toStationProjection(input.console, {
            station: "unassigned",
            zoneState: "open",
            script: [],
            scriptVersion: input.console.stationScriptVersion,
            acknowledged: false,
            unitsRemainingLabel: "No station selected.",
          })
        : toStationProjection(input.console, input.station);
    case "auditor":
      return toAuditorProjection(input.console, input.evidence);
    case "client":
      return toClientProjection(input.console);
    default:
      return toClientProjection(input.console);
  }
}

export const AUDIENCE_CLASSES: readonly AudienceClass[] = [
  "operator",
  "station",
  "auditor",
  "client",
];

/**
 * Deep key scan. Returns the offending key path, or null when the payload is
 * clean. Used both by the tests and by the append path, so a projector change
 * that leaks a restricted field fails before it is ever written.
 */
export function findForbiddenField(value: unknown, trail = ""): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findForbiddenField(value[i], trail + "[" + String(i) + "]");
      if (hit !== null) return hit;
    }
    return null;
  }
  if (value === null || typeof value !== "object") return null;
  // Safe narrowing: a non-null, non-array object.
  const record: Record<string, unknown> = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const path = trail === "" ? key : trail + "." + key;
    if (CLIENT_FORBIDDEN_FIELDS.includes(key)) return path;
    const hit = findForbiddenField(record[key], path);
    if (hit !== null) return hit;
  }
  return null;
}

export function assertClientSafe(payload: unknown): void {
  const hit = findForbiddenField(payload);
  if (hit !== null) {
    throw new Error("Client payload carries a forbidden field: " + hit);
  }
}
