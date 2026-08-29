/**
 * Step 4: inventory available for NEW promises, and the safety buffer.
 *
 * The starting point is only physically received, inspected, currently saleable
 * stock. Expected, unreceived, received-but-uninspected, held, withdrawn,
 * damaged, staff-allocated, already-reserved and anything touched by unresolved
 * offline reconciliation are all excluded. "420 units" is a claim about a
 * shipping manifest, not a claim about a shelf.
 */
import { parseIso } from "./payloads";
import {
  emptyInventoryCounts,
  type BufferTierName,
  type InventorySnapshot,
  type LedgerState,
  type Lot,
  type LotSnapshot,
  type VariantSnapshot,
} from "./types";

/** Launch-policy defaults with ESTIMATE provenance, NOT universal safety facts. */
export const BUFFER_POLICY = {
  freshMaxAgeSec: 15 * 60,
  staleMaxAgeSec: 60 * 60,
  freshFloor: 2,
  freshFraction: 0.03,
  staleFloor: 5,
  staleFraction: 0.07,
} as const;

export type BufferTier = BufferTierName;

/** Worst first. A variant answers to the OLDEST count among its lots. */
const TIER_SEVERITY: Readonly<Record<BufferTier, number>> = {
  fresh: 0,
  stale: 1,
  frozen: 2,
  uncounted: 3,
};

export function worseTier(a: BufferTier, b: BufferTier): BufferTier {
  return TIER_SEVERITY[b] > TIER_SEVERITY[a] ? b : a;
}

export function bufferTier(countAgeSec: number | null): BufferTier {
  if (countAgeSec === null) return "uncounted";
  if (countAgeSec <= BUFFER_POLICY.freshMaxAgeSec) return "fresh";
  if (countAgeSec <= BUFFER_POLICY.staleMaxAgeSec) return "stale";
  return "frozen";
}

/**
 * The buffer is NOT capped. If uncertainty consumes all free inventory then
 * withholding new promises is the correct behaviour, and it applies ONLY to
 * free stock backing new commitments -- it never silently revokes a promise
 * that has already been made.
 */
export function safetyBufferFor(
  saleable: number,
  unresolvedNegativeDelta: number,
  tier: BufferTier,
): number {
  if (tier === "fresh") {
    return Math.max(BUFFER_POLICY.freshFloor, Math.ceil(BUFFER_POLICY.freshFraction * saleable), unresolvedNegativeDelta);
  }
  // Stale, frozen and uncounted all use the wider band. Frozen and uncounted
  // additionally freeze new promises entirely.
  return Math.max(BUFFER_POLICY.staleFloor, Math.ceil(BUFFER_POLICY.staleFraction * saleable), unresolvedNegativeDelta);
}

/**
 * PER LOT, NEVER GLOBALLY.
 *
 * The count age that governs a lot is the age of the count of THAT LOT. Taking
 * the newest count anywhere on the launch and applying it to everything means
 * that counting one SKU at 17:04 makes a SKU last counted at 13:30 look fresh,
 * shrinks its buffer from the 15-60 minute band to the under-15 band, lifts the
 * over-60-minute freeze, and lets the ledger issue firm promises against stock
 * nobody has looked at for three and a half hours.
 */
function lotCountAgeSec(lot: Lot, nowMs: number | null): number | null {
  if (nowMs === null || lot.lastCountAtMs === null) return null;
  return Math.max(0, Math.round((nowMs - lot.lastCountAtMs) / 1000));
}

export function computeInventorySnapshot(state: LedgerState, nowIso: string): InventorySnapshot {
  const nowMs = parseIso(nowIso);

  const promisedByLot = new Map<string, number>();
  const promisedByVariant = new Map<string, number>();
  for (const promise of state.promises) {
    if (promise.status !== "firm" && promise.status !== "at_risk") continue;
    promisedByLot.set(promise.lotId, (promisedByLot.get(promise.lotId) ?? 0) + promise.units);
    promisedByVariant.set(promise.variantId, (promisedByVariant.get(promise.variantId) ?? 0) + promise.units);
  }

  const byState = emptyInventoryCounts();
  const lots: LotSnapshot[] = [];
  const variantAgg = new Map<string, VariantSnapshot>();
  const uncertaintyReasons: string[] = [];

  let newestCountAgeSec: number | null = null;
  let oldestCountAgeSec: number | null = null;

  const lotIds = Array.from(state.lots.keys()).sort();
  for (const lotId of lotIds) {
    const lot = state.lots.get(lotId);
    if (!lot) continue;
    for (const key of Object.keys(lot.counts) as (keyof typeof lot.counts)[]) {
      byState[key] += lot.counts[key];
    }

    const ageSec = lotCountAgeSec(lot, nowMs);
    if (ageSec !== null) {
      newestCountAgeSec = newestCountAgeSec === null ? ageSec : Math.min(newestCountAgeSec, ageSec);
      oldestCountAgeSec = oldestCountAgeSec === null ? ageSec : Math.max(oldestCountAgeSec, ageSec);
    }
    const tier = bufferTier(ageSec);

    const promised = promisedByLot.get(lotId) ?? 0;
    const unmatched = Math.max(0, promised - lot.counts.reserved);

    // A lot is frozen on its OWN evidence. Every one of these reasons is a
    // launch-level freeze in the spec too, but recording it per lot is what
    // keeps a fresh count on lot B from speaking for lot A.
    const frozenReasons: string[] = [];
    if (tier === "uncounted") frozenReasons.push("no_physical_count_recorded:" + lotId);
    if (tier === "frozen") frozenReasons.push("physical_count_older_than_60_min:" + lotId);
    if (unmatched > 0) frozenReasons.push("reserved_inventory_unmatched:" + lotId);
    if (lot.conflictingDeviceTransitions) frozenReasons.push("conflicting_device_transitions:" + lotId);
    if (lot.physicalDiscrepancy) frozenReasons.push("unresolved_physical_discrepancy:" + lotId);

    lots.push({
      lotId,
      variantId: lot.variantId,
      counts: { ...lot.counts },
      promisedUnits: promised,
      unmatchedPromisedUnits: unmatched,
      impaired: unmatched > 0,
      countAgeSec: ageSec,
      bufferTier: tier,
      frozen: frozenReasons.length > 0,
      frozenReasons,
    });
    for (const reason of frozenReasons) uncertaintyReasons.push(reason);

    const existing = variantAgg.get(lot.variantId);
    const target: VariantSnapshot =
      existing ??
      {
        variantId: lot.variantId,
        expected: state.expectedByVariant.get(lot.variantId) ?? 0,
        received: 0,
        inspected: 0,
        saleable: 0,
        allocatableSaleable: 0,
        reserved: 0,
        withdrawn: 0,
        promisedUnits: promisedByVariant.get(lot.variantId) ?? 0,
        unresolvedNegativeDelta: 0,
        buffer: 0,
        bufferTier: "fresh",
        oldestCountAgeSec: null,
      };
    target.received += lot.counts.received;
    target.inspected += lot.counts.inspected;
    target.saleable += lot.counts.saleable;
    if (frozenReasons.length === 0) target.allocatableSaleable += lot.counts.saleable;
    target.reserved += lot.counts.reserved;
    target.withdrawn += lot.counts.withdrawn;
    target.bufferTier = existing === undefined ? tier : worseTier(target.bufferTier, tier);
    if (ageSec !== null) {
      target.oldestCountAgeSec =
        target.oldestCountAgeSec === null ? ageSec : Math.max(target.oldestCountAgeSec, ageSec);
    }
    variantAgg.set(lot.variantId, target);
  }

  // `expected` is the brand's declaration, tracked per variant, and is not the
  // sum of anything physical.
  let expectedTotal = 0;
  for (const [, units] of state.expectedByVariant) expectedTotal += units;
  byState.expected = expectedTotal;

  const receivedTotal =
    byState.received + byState.inspected + byState.saleable + byState.reserved + byState.redeemed +
    byState.held + byState.damaged + byState.staff_allocated + byState.withdrawn;
  const expectedUnreceived = Math.max(0, expectedTotal - receivedTotal);

  const variants: VariantSnapshot[] = Array.from(variantAgg.values()).sort((a, b) =>
    a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0,
  );
  const bufferByVariant: Record<string, number> = {};
  let safetyBufferTotal = 0;
  for (const v of variants) {
    v.unresolvedNegativeDelta = Math.max(0, v.promisedUnits - v.reserved);
    // The buffer is sized against ALL of the variant's free stock, at the tier
    // of its oldest count. Sizing it at the freshest count would be the same
    // lie one level up.
    v.buffer = safetyBufferFor(v.saleable, v.unresolvedNegativeDelta, v.bufferTier);
    bufferByVariant[v.variantId] = v.buffer;
    safetyBufferTotal += v.buffer;
  }

  if (state.lots.size === 0) uncertaintyReasons.push("no_physical_count_recorded");
  for (const device of Array.from(state.offlineOutboxOpen).sort()) {
    uncertaintyReasons.push("unresolved_offline_outbox:" + device);
  }
  for (const reason of state.openUncertainty) {
    uncertaintyReasons.push("declared:" + reason);
  }

  const deduped: string[] = [];
  for (const r of uncertaintyReasons) if (deduped.indexOf(r) < 0) deduped.push(r);

  return {
    byState,
    expectedUnreceived,
    receivedTotal,
    lots,
    variants,
    countAgeSec: newestCountAgeSec,
    oldestCountAgeSec,
    uncertain: deduped.length > 0,
    uncertaintyReasons: deduped,
    safetyBufferTotal,
    bufferByVariant,
  };
}

/**
 * Free saleable stock backing NEW commitments, after the buffer.
 *
 * Only stock in lots that are individually fit to back a promise counts. The
 * buffer is still sized against the variant's whole free pool, so a frozen lot
 * cannot shrink the cushion protecting the rest.
 */
export function allocatableFreeUnits(snapshot: InventorySnapshot, variantId: string): number {
  for (const v of snapshot.variants) {
    if (v.variantId === variantId) return Math.max(0, v.allocatableSaleable - v.buffer);
  }
  return 0;
}
