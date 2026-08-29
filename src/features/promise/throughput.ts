/**
 * Step 3: remaining throughput.
 *
 *   observed_rate = p20 of the last six valid 5-minute observed buckets
 *   rate          = min(configured_lower_bound_rate, observed_rate)
 *
 * Fewer than three valid buckets falls back to the configured lower bound.
 * Where a bag check or any other slower MANDATORY station sits in the path its
 * capacity is computed separately and the BOTTLENECK is used.
 *
 * Nothing here is ever multiplied by inventory. Throughput and inventory are
 * independent constraints and a party has to satisfy both; multiplying them
 * produces a number that means nothing at all.
 */
import { parseIso } from "./payloads";
import type { LedgerState, ObservedBucket, ThroughputStationConfig } from "./types";

const BUCKET_WINDOW_COUNT = 6;
const MINIMUM_VALID_BUCKETS = 3;

/** Linear-interpolated percentile over an ascending array. */
export function percentile(sortedAscending: readonly number[], q: number): number {
  const n = sortedAscending.length;
  if (n === 0) return 0;
  if (n === 1) return sortedAscending[0];
  let idx = q * (n - 1);
  const rounded = Math.round(idx);
  if (Math.abs(idx - rounded) < 1e-9) idx = rounded;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAscending[lo];
  return sortedAscending[lo] + (sortedAscending[hi] - sortedAscending[lo]) * (idx - lo);
}

export interface StationThroughput {
  stationId: string;
  mandatory: boolean;
  lowerBoundPerMin: number;
  bucketsUsed: number;
  usedFallback: boolean;
  committedRatePerMin: number;
  centralRatePerMin: number;
  optimisticRatePerMin: number;
  latestObservationMs: number | null;
  inputSeqs: number[];
}

export interface ThroughputResult {
  known: boolean;
  reason: string | null;
  serviceMinutes: number;
  stations: StationThroughput[];
  bottleneckStationId: string | null;
  committedRatePerMin: number;
  centralRatePerMin: number;
  optimisticRatePerMin: number;
  /** floor(bottleneck_people_per_minute * service_minutes) */
  remainingPeopleCapacity: number;
  centralPeopleCapacity: number;
  optimisticPeopleCapacity: number;
  method: string;
  observationAgeSec: number | null;
  inputSeqs: number[];
}

function stationThroughput(
  config: ThroughputStationConfig,
  buckets: readonly ObservedBucket[],
): StationThroughput {
  // "The LAST six valid buckets" means the last six the ledger RECORDED, not
  // the six whose device clocks read latest.
  //
  // A counter device that was offline submits buckets whose `bucketEndAt`
  // precedes observations already recorded. Sorting the window on that field
  // inserts the late arrival into the middle of the window, or drops it off the
  // front, and either way the p20 that backs the firm frontier is computed over
  // a set of observations that was never the state of the launch at any instant
  // -- the ordering failure this whole system exists to avoid. Selection is by
  // `seq`; observation time is kept for age and evidence only.
  const mine = buckets
    .filter((b) => b.stationId === config.id && b.valid)
    .sort((a, b) => a.seq - b.seq);
  const window = mine.slice(Math.max(0, mine.length - BUCKET_WINDOW_COUNT));
  const rates = window.map((b) => b.ratePerMin).sort((a, b) => a - b);
  // Age is answered by the most recent OBSERVATION in the window, which is not
  // necessarily the last one recorded.
  let latest: number | null = null;
  for (const b of window) {
    if (latest === null || b.endMs > latest) latest = b.endMs;
  }
  const seqs = window.map((b) => b.seq);

  if (window.length < MINIMUM_VALID_BUCKETS) {
    return {
      stationId: config.id,
      mandatory: config.mandatory,
      lowerBoundPerMin: config.lowerBoundPerMin,
      bucketsUsed: window.length,
      usedFallback: true,
      committedRatePerMin: config.lowerBoundPerMin,
      centralRatePerMin: config.lowerBoundPerMin,
      optimisticRatePerMin: config.lowerBoundPerMin,
      latestObservationMs: latest,
      inputSeqs: seqs,
    };
  }

  const p20 = percentile(rates, 0.2);
  return {
    stationId: config.id,
    mandatory: config.mandatory,
    lowerBoundPerMin: config.lowerBoundPerMin,
    bucketsUsed: window.length,
    usedFallback: false,
    // The committed rate is deliberately the more conservative of the two.
    committedRatePerMin: Math.min(config.lowerBoundPerMin, p20),
    // The forecast band is allowed to show the observed dispersion. It is an
    // ESTIMATE and is never used to back a commitment.
    centralRatePerMin: percentile(rates, 0.5),
    optimisticRatePerMin: percentile(rates, 0.8),
    latestObservationMs: latest,
    inputSeqs: seqs,
  };
}

export function computeThroughput(
  state: LedgerState,
  nowIso: string,
  closeTimeIso: string,
  closeCushionMin: number,
): ThroughputResult {
  const nowMs = parseIso(nowIso);
  const closeMs = parseIso(closeTimeIso);
  const cushion = state.configuredCloseCushionMin !== null ? state.configuredCloseCushionMin : closeCushionMin;

  let serviceMinutes = 0;
  if (nowMs !== null && closeMs !== null) {
    serviceMinutes = Math.max(0, (closeMs - nowMs) / 60000 - cushion);
  }

  const configs = Array.from(state.stations.values());
  if (configs.length === 0) {
    // No configured station means no defensible rate. Zero capacity is the
    // honest answer: a party we cannot show throughput for cannot be promised.
    return {
      known: false,
      reason: "no_throughput_configuration",
      serviceMinutes,
      stations: [],
      bottleneckStationId: null,
      committedRatePerMin: 0,
      centralRatePerMin: 0,
      optimisticRatePerMin: 0,
      remainingPeopleCapacity: 0,
      centralPeopleCapacity: 0,
      optimisticPeopleCapacity: 0,
      method: "ESTIMATE | no throughput configuration recorded; remaining capacity unavailable",
      observationAgeSec: null,
      inputSeqs: [],
    };
  }

  const stations = configs.map((c) => stationThroughput(c, state.buckets));
  const mandatory = stations.filter((s) => s.mandatory);
  const considered = mandatory.length > 0 ? mandatory : stations;

  let bottleneck = considered[0];
  for (const s of considered) {
    if (s.committedRatePerMin < bottleneck.committedRatePerMin) bottleneck = s;
  }

  let committed = considered[0].committedRatePerMin;
  let central = considered[0].centralRatePerMin;
  let optimistic = considered[0].optimisticRatePerMin;
  for (const s of considered) {
    if (s.committedRatePerMin < committed) committed = s.committedRatePerMin;
    if (s.centralRatePerMin < central) central = s.centralRatePerMin;
    if (s.optimisticRatePerMin < optimistic) optimistic = s.optimisticRatePerMin;
  }

  let latest: number | null = null;
  const inputSeqs: number[] = [];
  for (const s of considered) {
    if (s.latestObservationMs !== null && (latest === null || s.latestObservationMs > latest)) {
      latest = s.latestObservationMs;
    }
    for (const seq of s.inputSeqs) inputSeqs.push(seq);
  }

  const observationAgeSec =
    latest !== null && nowMs !== null ? Math.max(0, Math.round((nowMs - latest) / 1000)) : null;

  const method =
    "ESTIMATE | rate = min(configured_lower_bound " +
    String(bottleneck.lowerBoundPerMin) +
    "/min, p20 of last " +
    String(bottleneck.bucketsUsed) +
    " valid 5-min buckets) = " +
    String(committed) +
    "/min at bottleneck station '" +
    bottleneck.stationId +
    "'" +
    (bottleneck.usedFallback ? " [fallback: fewer than 3 valid buckets]" : "") +
    "; service_minutes = max(0, close - now - cushion " +
    String(cushion) +
    ") = " +
    String(serviceMinutes);

  return {
    known: true,
    reason: null,
    serviceMinutes,
    stations,
    bottleneckStationId: bottleneck.stationId,
    committedRatePerMin: committed,
    centralRatePerMin: central,
    optimisticRatePerMin: optimistic,
    remainingPeopleCapacity: Math.floor(committed * serviceMinutes),
    centralPeopleCapacity: Math.floor(central * serviceMinutes),
    optimisticPeopleCapacity: Math.floor(optimistic * serviceMinutes),
    method,
    observationAgeSec,
    inputSeqs,
  };
}
