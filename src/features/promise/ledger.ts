/**
 * The promise ledger. The spine of Stanchion.
 *
 * `computeLedger` is a pure function of a recorded event stream and an instant.
 * It reads no clock, generates no ids, touches no database and issues no
 * events: everything it returns is derivable, and re-running it over the same
 * prefix of the same stream reproduces the same projection byte for byte.
 *
 * The eight steps of `docs/PROMISE-LEDGER.md` run in this order, and the order
 * is load-bearing:
 *
 *   1 active queue        state.ts       (unlocated is ACTIVE; inactivity is not departure)
 *   2 entitlement         state.ts       (a split shares its parent's pool)
 *   3 throughput          throughput.ts  (bottleneck station, never multiplied by inventory)
 *   4 inventory + buffer  inventory.ts   (saleable only; buffer is uncapped)
 *   5 protect existing    allocate.ts    (before any new allocation)
 *   6 allocate new FIFO   allocate.ts    (intents only)
 *   7 persist atomically  the CALLER, in one transaction, from the intents
 *   8 derive frontiers    allocate.ts + forecast.ts
 */
import type { OperationalEvent } from "@/contracts/events";
import type { PromiseLedgerProjection } from "@/contracts/projections";

import { allocate, evaluate, type AllocationOutcome, type Evaluation, type ReservationIntent, type RestorationIntent, type WithheldParty } from "./allocate";
import { computeForecast } from "./forecast";
import { computeInventorySnapshot } from "./inventory";
import { absent, derived, metric, type Metric } from "./metric";
import { buildLedgerState } from "./state";
import { computeThroughput, type ThroughputResult } from "./throughput";
import type { Anomaly, InventorySnapshot, LedgerState } from "./types";

export interface LedgerInput {
  events: readonly OperationalEvent[];
  nowIso: string;
  closeTimeIso: string;
  closeCushionMin: number;
}

/**
 * Everything the console needs to explain a number, with provenance attached.
 * The frozen `PromiseLedgerProjection` carries only one `Metric`; these are the
 * rest, so that no figure on any surface is rendered untagged.
 */
export interface LedgerDiagnostics {
  basisSeq: number;
  serviceMinutes: Metric<number>;
  bottleneckStationId: string | null;
  committedRatePerMin: Metric<number>;
  remainingPeopleCapacity: Metric<number>;
  unitsPhysicallyAvailable: Metric<number>;
  expectedUnreceived: Metric<number>;
  countAgeSec: Metric<number>;
  inventory: InventorySnapshot;
  throughput: ThroughputResult;
  atRiskReasons: Readonly<Record<string, readonly string[]>>;
  unresolvedOrderReasons: readonly string[];
  anomalies: readonly Anomaly[];
}

export interface AllocationPlan {
  projection: PromiseLedgerProjection;
  /** Step 5: re-back impaired commitments BEFORE any new allocation. */
  restorations: readonly RestorationIntent[];
  /** Step 7: hand these to the command bus; each is one atomic transaction. */
  intents: readonly ReservationIntent[];
  withheld: readonly WithheldParty[];
  diagnostics: LedgerDiagnostics;
}

export interface Computed {
  state: LedgerState;
  throughput: ThroughputResult;
  snapshot: InventorySnapshot;
  evaluation: Evaluation;
  projection: PromiseLedgerProjection;
  diagnostics: LedgerDiagnostics;
}

function compute(input: LedgerInput): Computed {
  const state = buildLedgerState(input.events);
  const throughput = computeThroughput(state, input.nowIso, input.closeTimeIso, input.closeCushionMin);
  const snapshot = computeInventorySnapshot(state, input.nowIso);
  const evaluation = evaluate(state, snapshot, throughput);
  const forecast = computeForecast(state, snapshot, throughput);

  const bufferSeqs: number[] = [state.lastInventoryCountSeq];
  const safetyBuffer: Metric<number> =
    snapshot.variants.length === 0
      ? absent("insufficient_data", "no inventory lots recorded")
      : derived(
          snapshot.safetyBufferTotal,
          "sum over variants of max(floor, ceil(fraction * saleable), unresolved_negative_delta); " +
            "each variant is tiered by its OWN oldest lot count, never by the newest count elsewhere; tier=" +
            (snapshot.variants.length > 0 ? snapshot.variants[0].bufferTier : "unknown"),
          bufferSeqs,
          {
            observationAgeSec: snapshot.oldestCountAgeSec === null ? undefined : snapshot.oldestCountAgeSec,
            caveat:
              "Launch-policy default percentages and age thresholds, ESTIMATE provenance. Not a universal safety fact. Applies to free stock backing NEW commitments only.",
          },
        );

  const projection: PromiseLedgerProjection = {
    forecast: {
      lowThrough: forecast.lowThrough,
      centralThrough: forecast.centralThrough,
      highThrough: forecast.highThrough,
      basisSeq: forecast.basisSeq,
      throughputMethod: forecast.throughputMethod,
      observationAgeSec: forecast.observationAgeSec,
    },
    contiguousFirmThrough: evaluation.contiguousFirmThrough,
    firmExceptions: evaluation.firmExceptions,
    atRisk: evaluation.atRiskCodes,
    atRiskCount: evaluation.atRiskCodes.length,
    inventoryUncertain: snapshot.uncertain,
    unresolvedOrder: evaluation.unresolvedOrder,
    safetyBuffer,
    cutoffThrough: state.cutoff ? state.cutoff.throughCredentialCode : null,
    cutoffApprovedBy: state.cutoff ? state.cutoff.approvedBy : null,
    cutoffAuthority: state.cutoff ? state.cutoff.authority : null,
  };

  const diagnostics: LedgerDiagnostics = {
    basisSeq: state.basisSeq,
    serviceMinutes: metric(throughput.serviceMinutes, "DERIVED", {
      formula: "max(0, close_time - now - close_cushion)",
      inputSeqs: [],
      caveat: "close_cushion is a configurable ESTIMATE, default 15 minutes.",
    }),
    bottleneckStationId: throughput.bottleneckStationId,
    committedRatePerMin: throughput.known
      ? derived(throughput.committedRatePerMin, throughput.method, throughput.inputSeqs, {
          observationAgeSec: throughput.observationAgeSec === null ? undefined : throughput.observationAgeSec,
        })
      : absent("insufficient_data", "no throughput configuration recorded"),
    remainingPeopleCapacity: throughput.known
      ? derived(
          throughput.remainingPeopleCapacity,
          "floor(bottleneck_people_per_minute * service_minutes). Never multiplied by inventory.",
          throughput.inputSeqs,
        )
      : absent("insufficient_data", "remaining capacity cannot be computed without a configured station"),
    unitsPhysicallyAvailable: derived(
      snapshot.byState.saleable + snapshot.byState.reserved,
      "saleable + reserved (received AND inspected only; excludes expected, unreceived, uninspected, held, damaged, staff-allocated and withdrawn)",
      bufferSeqs,
    ),
    expectedUnreceived: metric(snapshot.expectedUnreceived, "OBSERVED", {
      caveat: "Declared by the brand and not physically present. Never promisable.",
    }),
    countAgeSec:
      snapshot.countAgeSec === null
        ? absent("not_measured", "no physical inventory count has been recorded")
        : metric(snapshot.countAgeSec, "OBSERVED", { inputSeqs: [state.lastInventoryCountSeq] }),
    inventory: snapshot,
    throughput,
    atRiskReasons: evaluation.atRiskReasons,
    unresolvedOrderReasons: evaluation.unresolvedOrderReasons,
    anomalies: state.anomalies,
  };

  return { state, throughput, snapshot, evaluation, projection, diagnostics };
}

export function computeLedger(input: LedgerInput): PromiseLedgerProjection {
  return compute(input).projection;
}

/**
 * Steps 5-7 together: the same projection, plus the reservation intents the
 * caller must commit atomically. Nothing here mutates anything.
 */
export function planAllocations(input: LedgerInput): AllocationPlan {
  const computed = compute(input);
  const outcome: AllocationOutcome = allocate(
    computed.state,
    computed.snapshot,
    computed.throughput,
    computed.evaluation,
  );
  return {
    projection: computed.projection,
    restorations: outcome.restorations,
    intents: outcome.intents,
    withheld: outcome.withheld,
    diagnostics: computed.diagnostics,
  };
}

/** Exposed for the console and the after-action report. Never rewrites events. */
export function inspectLedger(input: LedgerInput): Computed {
  return compute(input);
}

export type { ReservationIntent, RestorationIntent, WithheldParty };
