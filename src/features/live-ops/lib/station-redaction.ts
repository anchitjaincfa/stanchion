/**
 * Station-view redaction guard.
 *
 * Redaction is server-side: the server materialises one pre-redacted projection
 * per audience class, and hiding a field in React is not redaction. This module
 * does not redact anything. It is a tripwire that fails loudly if an
 * operator-audience payload is ever handed to the station surface, so the
 * mistake shows up in a test and in the UI instead of on a phone held by
 * somebody standing next to a guest.
 */

/** The complete set of keys a StationProjection is allowed to carry. */
export const STATION_ALLOWED_TOP_LEVEL: readonly string[] = [
  "launchId",
  "throughSeq",
  "projectorVersion",
  "station",
  "zoneState",
  "script",
  "scriptVersion",
  "acknowledged",
  "cutoffThrough",
  "unitsRemainingLabel",
  "openActions",
];

/**
 * Keys that must never appear anywhere inside a station payload, at any depth.
 *
 * Note `unitsRemaining` is forbidden while `unitsRemainingLabel` is allowed:
 * a station is told "a limited number remain", never a commercial figure it
 * could be pressed to disclose. Matching is on exact keys for that reason.
 */
export const STATION_FORBIDDEN_FIELDS: readonly string[] = [
  // Commercial and ledger internals
  "inventory",
  "ledger",
  "lots",
  "unitsRemaining",
  "unitsSaleable",
  "unitsReserved",
  "unitsWithdrawn",
  "forecast",
  "firmExceptions",
  "contiguousFirmThrough",
  "atRisk",
  "atRiskCount",
  "safetyBuffer",
  "revenue",
  "price",
  // Client and brand identities
  "client",
  "clientId",
  "brand",
  "tenantId",
  "lastUpdateHeadline",
  // Operator-only operational state
  "comms",
  "broadcasts",
  "staffing",
  "readiness",
  "incidents",
  "riskRows",
  "checkedIn",
  "waitMinutes",
  "phase",
  "zones",
  "requiredActions",
  // Personal or credential data
  "contact",
  "phone",
  "email",
  "accommodation",
  "accessibleLane",
  "credentialSecret",
  "blockId",
  "counter",
  "actorContact",
  "payload",
];

export interface StationLeakReport {
  readonly clean: boolean;
  /** Paths whose key is on the forbidden list. */
  readonly forbidden: readonly string[];
  /** Top-level keys that are not part of StationProjection. */
  readonly unexpectedTopLevel: readonly string[];
}

export function inspectStationPayload(payload: unknown): StationLeakReport {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { clean: false, forbidden: [], unexpectedTopLevel: ["<not an object>"] };
  }

  const forbidden: string[] = [];
  const walk = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((child, index) => walk(child, path + "[" + String(index) + "]"));
      return;
    }
    if (typeof node === "object" && node !== null) {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        const here = path === "" ? key : path + "." + key;
        if (STATION_FORBIDDEN_FIELDS.includes(key)) forbidden.push(here);
        walk(child, here);
      }
    }
  };
  walk(payload, "");

  const unexpectedTopLevel = Object.keys(payload as Record<string, unknown>).filter(
    (key) => !STATION_ALLOWED_TOP_LEVEL.includes(key),
  );

  return {
    clean: forbidden.length === 0 && unexpectedTopLevel.length === 0,
    forbidden,
    unexpectedTopLevel,
  };
}
