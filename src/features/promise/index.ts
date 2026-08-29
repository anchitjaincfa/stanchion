/**
 * Public surface of the promise engine.
 *
 * `computeLedger` is the contract other workstreams code against. Everything
 * else is diagnostic detail for the console, the station view and the
 * after-action report.
 */
export { computeLedger, planAllocations, inspectLedger } from "./ledger";
export type {
  AllocationPlan,
  Computed,
  LedgerDiagnostics,
  LedgerInput,
  ReservationIntent,
  RestorationIntent,
  WithheldParty,
} from "./ledger";

export { buildLedgerState, activeQueue, compareEntries, composeCredentialCode } from "./state";
export { computeInventorySnapshot, allocatableFreeUnits, safetyBufferFor, bufferTier, BUFFER_POLICY } from "./inventory";
export { computeThroughput, percentile } from "./throughput";
export type { ThroughputResult, StationThroughput } from "./throughput";
export { computeForecast } from "./forecast";
export type { ForecastResult } from "./forecast";
export { evaluate, allocate, restorationOrder } from "./allocate";
export type { Evaluation, EvaluatedParty, AllocationOutcome } from "./allocate";
export { PROMISE_PAYLOAD_KEYS } from "./payloads";
export { metric, derived, absent } from "./metric";
export {
  ACTIVE_QUEUE_STATES,
  TERMINAL_QUEUE_STATES,
  isActiveQueueState,
  emptyInventoryCounts,
} from "./types";
export type {
  Anomaly,
  CutoffState,
  EntitlementPool,
  InventorySnapshot,
  LedgerState,
  LotSnapshot,
  ObservedBucket,
  OverrideRecord,
  PolicyState,
  PromiseRecord,
  PromiseStatus,
  QueueEntry,
  VariantSnapshot,
} from "./types";
