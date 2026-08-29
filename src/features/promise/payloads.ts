/**
 * Payload readers.
 *
 * `OperationalEvent.payload` is `Record<string, unknown>` in the frozen
 * contract, so every field this module consumes has to be read defensively.
 * Reading a number that is not there must produce `null`, never `0` --
 * substituting zero for missing is how a ledger quietly promises inventory it
 * never had.
 *
 * Each reader accepts several key aliases so that a fixture author or a command
 * handler can use either the command vocabulary in `src/contracts/commands.ts`
 * or the slightly richer event vocabulary documented in PROMISE_PAYLOAD_KEYS.
 */

export type Payload = Record<string, unknown>;

export function readString(p: Payload, ...keys: readonly string[]): string | null {
  for (const k of keys) {
    const v = p[k];
    if (typeof v === "string" && v.length > 0) return v;
  }
  return null;
}

export function readNumber(p: Payload, ...keys: readonly string[]): number | null {
  for (const k of keys) {
    const v = p[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

export function readBoolean(p: Payload, ...keys: readonly string[]): boolean | null {
  for (const k of keys) {
    const v = p[k];
    if (typeof v === "boolean") return v;
  }
  return null;
}

export function readStringList(p: Payload, ...keys: readonly string[]): string[] | null {
  for (const k of keys) {
    const v = p[k];
    if (Array.isArray(v)) {
      const out: string[] = [];
      for (const item of v) if (typeof item === "string") out.push(item);
      return out;
    }
  }
  return null;
}

export function readNumberList(p: Payload, ...keys: readonly string[]): number[] | null {
  for (const k of keys) {
    const v = p[k];
    if (Array.isArray(v)) {
      const out: number[] = [];
      for (const item of v) if (typeof item === "number" && Number.isFinite(item)) out.push(item);
      return out;
    }
  }
  return null;
}

export function readObject(p: Payload, ...keys: readonly string[]): Payload | null {
  for (const k of keys) {
    const v = p[k];
    if (v !== null && typeof v === "object" && !Array.isArray(v)) return v as Payload;
  }
  return null;
}

export function readObjectList(p: Payload, ...keys: readonly string[]): Payload[] {
  for (const k of keys) {
    const v = p[k];
    if (Array.isArray(v)) {
      const out: Payload[] = [];
      for (const item of v) {
        if (item !== null && typeof item === "object" && !Array.isArray(item)) out.push(item as Payload);
      }
      return out;
    }
  }
  return [];
}

/** Milliseconds since epoch, or null when the string is absent or unparseable. */
export function parseIso(iso: string | null): number | null {
  if (iso === null) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The payload keys this module reads, by event type. Published so that whoever
 * writes the command handlers and the demo fixture can see exactly what the
 * ledger consumes rather than guessing. Keys separated by " | " are aliases;
 * the first is preferred.
 */
export const PROMISE_PAYLOAD_KEYS: Readonly<Record<string, readonly string[]>> = {
  "*": [
    "throughput: { stations: [{ id, label?, mandatory?, lowerBoundPerMin }], closeCushionMin? }",
  ],
  PolicyVersionPublished: [
    "version",
    "supersedes?",
    "perPersonLimit",
    "promiseGracePeriodMin",
    "reentryPolicy?",
    "allowedVariants?: string[]",
    "freeVariantChoice?: boolean",
  ],
  InventoryExpectedSet: ["variantId", "units"],
  InventoryReceived: ["lots: [{ lotId, variantId, units }]", "countedAt?"],
  InventoryInspected: ["lotId", "units", "countedAt?"],
  InventoryReleasedToSaleable: ["lotId", "units", "countedAt?"],
  InventoryWithdrawn: ["lotId", "units", "reason", "countedAt?"],
  InventoryReturnedToInspection: ["lotId", "units", "reason", "countedAt?"],
  InventoryUncertaintyRaised: ["reason", "deviceId?", "lotId?"],
  InventoryUncertaintyCleared: ["reason"],
  CredentialIssued: [
    "blockId",
    "blockPrefix? (defaults to blockId)",
    "blockOrder? (defaults to 0)",
    "counter | counterFrom+counterTo (batch)",
    "partySize",
    "credentialCode? (overrides the composed display code)",
    "accessibleLane?",
    "deviceId?",
    "deviceSequence?",
    "offline?",
    "reconciled?",
    "entitlementPoolId?",
  ],
  CredentialStateChanged: ["credentialCode", "to", "reason?"],
  PartySplit: ["credentialCode", "childSizes: number[]", "childCodes?: string[]"],
  PartyUnlocated: ["credentialCode"],
  PartyDepartureConfirmed: ["credentialCode", "observedBy"],
  PromiseIssued: [
    "credentialCode | credentialCodes[] | counterFrom+counterTo (batch)",
    "promiseId?",
    "entitlementPoolId?",
    "policyVersion?",
    "basisSeq?",
    "lotId",
    "variantId?",
    "units",
    "variantGuaranteed?",
    "override?",
    "conditions?: string[]",
    "expiresAt?",
    "guestMessage?",
    "staffScript?",
  ],
  PromiseBackingImpaired: ["promiseId? | credentialCode", "reason"],
  PromiseBackingRestored: ["promiseId? | credentialCode", "reason?"],
  PromiseExpired: ["promiseId? | credentialCode", "reason?"],
  CutoffApproved: ["throughCredentialCode", "reason"],
  StaffOverrideRecorded: [
    "subject (credential code)",
    "priorState",
    "newState",
    "reason",
    "expectedEffect",
    "grantsPromise?: boolean",
    "highImpact?: boolean",
    "secondApprovalBy?",
  ],
  CounterRecorded: [
    "zoneId",
    "direction ('in' counts toward throughput)",
    "count",
    "stationId? (defaults to zoneId)",
    "windowMin? (defaults to 5)",
    "bucketEndAt? (defaults to recordedAt)",
    "valid?",
  ],
  CounterCorrected: ["counterEventSeq", "correctedCount", "reason"],
};
