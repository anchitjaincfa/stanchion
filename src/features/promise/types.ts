/**
 * Internal shapes for the promise engine.
 *
 * None of these leave the server as-is; `PromiseLedgerProjection` in
 * `src/contracts/projections.ts` is the only audience-facing shape and it is
 * frozen. These types exist so the eight-step algorithm in
 * `docs/PROMISE-LEDGER.md` can be expressed without `any`.
 */
import type { InventoryState, QueueEntryState } from "@/contracts/events";

export const ACTIVE_QUEUE_STATES: readonly QueueEntryState[] = [
  "issued",
  "present",
  "unlocated",
  "admitted",
];

/**
 * The ONLY exclusions. Inactivity is not departure: a party nobody can find is
 * `unlocated`, which is an active state. Removing them here is how a queue
 * silently drops people who are standing right there.
 */
export const TERMINAL_QUEUE_STATES: readonly QueueEntryState[] = [
  "redeemed",
  "confirmed_left",
  "void",
  "expired",
];

export function isActiveQueueState(s: QueueEntryState): boolean {
  return ACTIVE_QUEUE_STATES.indexOf(s) >= 0;
}

export const INVENTORY_STATES: readonly InventoryState[] = [
  "expected",
  "received",
  "inspected",
  "saleable",
  "reserved",
  "redeemed",
  "held",
  "damaged",
  "staff_allocated",
  "withdrawn",
];

export function emptyInventoryCounts(): Record<InventoryState, number> {
  return {
    expected: 0,
    received: 0,
    inspected: 0,
    saleable: 0,
    reserved: 0,
    redeemed: 0,
    held: 0,
    damaged: 0,
    staff_allocated: 0,
    withdrawn: 0,
  };
}

/**
 * A party in the queue.
 *
 * `queue_anchor` is the pair (blockOrder, counter). A split child inherits its
 * parent's anchor and is separated only by `siblingPath`, so splitting can
 * never improve priority.
 */
export interface QueueEntry {
  entryId: string;
  credentialCode: string;
  blockId: string;
  blockOrder: number;
  counter: number;
  siblingPath: number[];
  parentEntryId: string | null;
  partySize: number;
  state: QueueEntryState;
  entitlementPoolId: string;
  policyVersionAtIssue: number;
  accessibleLane: boolean;
  /** Issued offline and not yet reconciled: position is provisional. */
  provisional: boolean;
  /** Two devices produced the same display token. Both are quarantined. */
  quarantined: boolean;
  supersededBySplit: boolean;
  childEntryIds: string[];
  deviceId: string | null;
  deviceSequence: number | null;
  issuedSeq: number;
  lastSeq: number;
  unlocatedSeq: number | null;
  unlocatedAtMs: number | null;
  /**
   * Set when an expired entry is scanned again. The published re-entry policy
   * governs what happens next; the ledger will NOT silently restore the old
   * position or the old reservation.
   */
  reentryPending: boolean;
  notes: string[];
}

export type PromiseStatus = "firm" | "at_risk" | "expired" | "redeemed" | "superseded";

export interface PromiseRecord {
  promiseId: string;
  entryId: string;
  credentialCode: string;
  entitlementPoolId: string;
  policyVersion: number;
  lotId: string;
  variantId: string;
  units: number;
  /** False for an "an eligible item, variant not guaranteed" promise. */
  variantGuaranteed: boolean;
  override: boolean;
  approvedBy: string | null;
  authority: string | null;
  conditions: string[];
  expiresAt: string | null;
  issuedSeq: number;
  basisSeq: number;
  status: PromiseStatus;
  /** Non-empty means the projection shows at_risk. The event is never rewritten. */
  impairments: string[];
  explicitlyImpaired: boolean;
  derivedFromPromiseId: string | null;
  guestMessage: string;
  staffScript: string;
}

export interface Lot {
  lotId: string;
  variantId: string;
  counts: Record<InventoryState, number>;
  lastCountSeq: number;
  lastCountAtMs: number | null;
  conflictingDeviceTransitions: boolean;
  physicalDiscrepancy: boolean;
}

export interface EntitlementPool {
  poolId: string;
  /** Maximum units the pool may ever back. A split never raises this. */
  maxUnits: number;
  rootEntryId: string;
}

export interface PolicyState {
  version: number;
  supersedes: number | null;
  perPersonLimit: number;
  promiseGracePeriodMin: number;
  reentryPolicy: string;
  /** null means "no variant restriction published". */
  allowedVariants: string[] | null;
  /** Guests may still choose freely among variants, so no SKU may be guaranteed. */
  freeVariantChoice: boolean;
  publishedSeq: number;
}

export interface ThroughputStationConfig {
  id: string;
  label: string;
  mandatory: boolean;
  lowerBoundPerMin: number;
}

export interface ObservedBucket {
  seq: number;
  stationId: string;
  endMs: number;
  windowMin: number;
  count: number;
  ratePerMin: number;
  valid: boolean;
  correctedFrom: number | null;
}

export interface OverrideRecord {
  seq: number;
  subject: string;
  priorState: string;
  newState: string;
  reason: string;
  expectedEffect: string;
  actorId: string;
  actorRole: string;
  authority: string | null;
  approvedBy: string | null;
  secondApprovalBy: string | null;
  highImpact: boolean;
  grantsPromise: boolean;
  honoured: boolean;
  rejectionReason: string | null;
}

export interface CutoffState {
  throughCredentialCode: string;
  approvedBy: string | null;
  authority: string | null;
  reason: string;
  seq: number;
}

export interface Anomaly {
  seq: number;
  kind: string;
  detail: string;
}

export interface LedgerState {
  launchId: string;
  basisSeq: number;
  policy: PolicyState | null;
  policyHistory: PolicyState[];
  entries: QueueEntry[];
  entriesById: Map<string, QueueEntry>;
  entriesByCode: Map<string, QueueEntry>;
  pools: Map<string, EntitlementPool>;
  promises: PromiseRecord[];
  promisesByEntry: Map<string, PromiseRecord[]>;
  promisesById: Map<string, PromiseRecord>;
  lots: Map<string, Lot>;
  expectedByVariant: Map<string, number>;
  stations: Map<string, ThroughputStationConfig>;
  configuredCloseCushionMin: number | null;
  buckets: ObservedBucket[];
  overrides: OverrideRecord[];
  cutoff: CutoffState | null;
  openUncertainty: string[];
  offlineOutboxOpen: Set<string>;
  anomalies: Anomaly[];
  lastInventoryCountAtMs: number | null;
  lastInventoryCountSeq: number;
  seenDeviceSubmissions: Set<string>;
}

export type BufferTierName = "fresh" | "stale" | "frozen" | "uncounted";

export interface VariantSnapshot {
  variantId: string;
  expected: number;
  received: number;
  inspected: number;
  /** Free saleable stock: received, inspected, not reserved, not held back. */
  saleable: number;
  /**
   * The subset of `saleable` sitting in lots that are individually fit to back
   * a NEW promise. Stock in a lot whose own count is stale, uncounted or
   * unresolved is excluded, however recently some other lot was counted.
   */
  allocatableSaleable: number;
  reserved: number;
  withdrawn: number;
  /** Units owed to live promises drawing on this variant. */
  promisedUnits: number;
  /** How far promises exceed physically reserved stock. Feeds the buffer. */
  unresolvedNegativeDelta: number;
  buffer: number;
  /** The WORST tier across this variant's lots, never the best. */
  bufferTier: BufferTierName;
  /** Age of the OLDEST count across this variant's lots. Governs the tier. */
  oldestCountAgeSec: number | null;
}

export interface LotSnapshot {
  lotId: string;
  variantId: string;
  counts: Record<InventoryState, number>;
  promisedUnits: number;
  unmatchedPromisedUnits: number;
  impaired: boolean;
  /** This lot's OWN count age. Never another lot's. */
  countAgeSec: number | null;
  bufferTier: BufferTierName;
  /** True when this lot may not back a new promise, whatever other lots did. */
  frozen: boolean;
  frozenReasons: string[];
}

export interface InventorySnapshot {
  byState: Record<InventoryState, number>;
  /** Declared by the brand but not physically here. Never promisable. */
  expectedUnreceived: number;
  receivedTotal: number;
  lots: LotSnapshot[];
  variants: VariantSnapshot[];
  /** Age of the NEWEST count anywhere. Evidence only: it governs nothing. */
  countAgeSec: number | null;
  /** Age of the OLDEST count across lots. This is what the buffer answers to. */
  oldestCountAgeSec: number | null;
  uncertain: boolean;
  uncertaintyReasons: string[];
  safetyBufferTotal: number;
  bufferByVariant: Record<string, number>;
}
