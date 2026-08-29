/**
 * The forecast. An ESTIMATE, never a commitment.
 *
 * Three scenarios over the SAME physically counted stock. Inventory and
 * throughput are applied as independent binding constraints -- the walk stops
 * at whichever runs out first -- and are never multiplied together.
 *
 *   low     conservative service rate (the same rate commitments are made on),
 *           every active party presumed to return.
 *   central median observed rate, every active party presumed to return.
 *   high    optimistic observed rate, and the parties staff currently cannot
 *           find are presumed not to return, so the units held for them reach
 *           the people behind them instead.
 *
 * No scenario adds units that are not physically present: expected, unreceived,
 * uninspected and withdrawn stock never enters any of the three.
 */
import { activeQueue } from "./state";
import type { ThroughputResult } from "./throughput";
import type { InventorySnapshot, LedgerState, PromiseRecord, QueueEntry } from "./types";

export interface ForecastResult {
  lowThrough: string | null;
  centralThrough: string | null;
  highThrough: string | null;
  basisSeq: number;
  throughputMethod: string;
  observationAgeSec: number | null;
}

function livePromises(state: LedgerState, entry: QueueEntry): PromiseRecord[] {
  const list = state.promisesByEntry.get(entry.entryId);
  if (!list) return [];
  return list.filter((p) => p.status === "firm" || p.status === "at_risk");
}

function unitsFor(state: LedgerState, entry: QueueEntry): number {
  const promises = livePromises(state, entry);
  if (promises.length > 0) return promises.reduce((a, b) => a + b.units, 0);
  const limit = state.policy ? state.policy.perPersonLimit : 1;
  const pool = state.pools.get(entry.entitlementPoolId);
  const want = entry.partySize * limit;
  return pool ? Math.min(want, pool.maxUnits) : want;
}

function walk(
  state: LedgerState,
  queue: readonly QueueEntry[],
  peopleBudget: number,
  unitBudget: number,
): string | null {
  let people = 0;
  let units = 0;
  let last: string | null = null;
  for (const entry of queue) {
    const nextPeople = people + entry.partySize;
    const nextUnits = units + unitsFor(state, entry);
    if (nextPeople > peopleBudget) break;
    if (nextUnits > unitBudget) break;
    people = nextPeople;
    units = nextUnits;
    last = entry.credentialCode;
  }
  return last;
}

export function computeForecast(
  state: LedgerState,
  snapshot: InventorySnapshot,
  throughput: ThroughputResult,
): ForecastResult {
  const queue = activeQueue(state);
  // Physically here, inspected, and either free or already held for someone.
  const unitsAvailable = snapshot.byState.saleable + snapshot.byState.reserved;
  const withoutUnlocated = queue.filter((e) => e.state !== "unlocated");

  return {
    lowThrough: walk(state, queue, throughput.remainingPeopleCapacity, unitsAvailable),
    centralThrough: walk(state, queue, throughput.centralPeopleCapacity, unitsAvailable),
    highThrough: walk(state, withoutUnlocated, throughput.optimisticPeopleCapacity, unitsAvailable),
    basisSeq: state.basisSeq,
    throughputMethod:
      throughput.method +
      "; inventory ceiling = saleable + reserved = " +
      String(unitsAvailable) +
      " physically counted unit(s); high scenario assumes currently-unlocated parties do not return",
    observationAgeSec: throughput.observationAgeSec,
  };
}
