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
import { emptyInventoryCounts, type InventorySnapshot, type LedgerState, type LotSnapshot, type VariantSnapshot } from "./types";

/** Launch-policy defaults with ESTIMATE provenance, NOT universal safety facts. */
export const BUFFER_POLICY = {
  freshMaxAgeSec: 15 * 60,
  staleMaxAgeSec: 60 * 60,
  freshFloor: 2,
  freshFraction: 0.03,
  staleFloor: 5,
  staleFraction: 0.07,
} as const;

export type BufferTier = "fresh" | "stale" | "frozen" | "uncounted";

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

export function computeInventorySnapshot(state: LedgerState, nowIso: string): InventorySnapshot {
  const nowMs = parseIso(nowIso);
  const countAgeSec =
    nowMs !== null && state.lastInventoryCountAtMs !== null
      ? Math.max(0, Math.round((nowMs - state.lastInventoryCountAtMs) / 1000))
      : null;
  const tier = bufferTier(countAgeSec);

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

  const lotIds = Array.from(state.lots.keys()).sort();
  for (const lotId of lotIds) {
    const lot = state.lots.get(lotId);
    if (!lot) continue;
    for (const key of Object.keys(lot.counts) as (keyof typeof lot.counts)[]) {
      byState[key] += lot.counts[key];
    }
    const promised = promisedByLot.get(lotId) ?? 0;
    const unmatched = Math.max(0, promised - lot.counts.reserved);
    lots.push({
      lotId,
      variantId: lot.variantId,
      counts: { ...lot.counts },
      promisedUnits: promised,
      unmatchedPromisedUnits: unmatched,
      impaired: unmatched > 0,
    });
    if (unmatched > 0) {
      uncertaintyReasons.push("reserved_inventory_unmatched:" + lotId);
    }
    if (lot.conflictingDeviceTransitions) {
      uncertaintyReasons.push("conflicting_device_transitions:" + lotId);
    }
    if (lot.physicalDiscrepancy) {
      uncertaintyReasons.push("unresolved_physical_discrepancy:" + lotId);
    }

    const existing = variantAgg.get(lot.variantId);
    const target: VariantSnapshot =
      existing ??
      {
        variantId: lot.variantId,
        expected: state.expectedByVariant.get(lot.variantId) ?? 0,
        received: 0,
        inspected: 0,
        saleable: 0,
        reserved: 0,
        withdrawn: 0,
        promisedUnits: promisedByVariant.get(lot.variantId) ?? 0,
        unresolvedNegativeDelta: 0,
        buffer: 0,
        bufferTier: tier,
      };
    target.received += lot.counts.received;
    target.inspected += lot.counts.inspected;
    target.saleable += lot.counts.saleable;
    target.reserved += lot.counts.reserved;
    target.withdrawn += lot.counts.withdrawn;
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
    v.buffer = safetyBufferFor(v.saleable, v.unresolvedNegativeDelta, tier);
    v.bufferTier = tier;
    bufferByVariant[v.variantId] = v.buffer;
    safetyBufferTotal += v.buffer;
  }

  if (tier === "uncounted") uncertaintyReasons.push("no_physical_count_recorded");
  if (tier === "frozen") uncertaintyReasons.push("physical_count_older_than_60_min");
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
    countAgeSec,
    uncertain: deduped.length > 0,
    uncertaintyReasons: deduped,
    safetyBufferTotal,
    bufferByVariant,
  };
}

/** Free saleable stock backing NEW commitments, after the buffer. */
export function allocatableFreeUnits(snapshot: InventorySnapshot, variantId: string): number {
  for (const v of snapshot.variants) {
    if (v.variantId === variantId) return Math.max(0, v.saleable - v.buffer);
  }
  return 0;
}
