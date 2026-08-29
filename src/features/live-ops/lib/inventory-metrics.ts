/**
 * Presentation-only `Metric<T>` wrapping for `InventoryProjection` figures.
 *
 * `InventoryProjection` (contracts/projections.ts, FROZEN) carries every
 * by-state count and the lot list as plain numbers. The projector always
 * initialises all ten states (src/server/projector-core.ts, `inventoryProjection`),
 * so a state with nothing in it is a genuinely OBSERVED zero — a real fact
 * recorded by the system — not an absent measurement. `countAgeSec` is the
 * one field on this projection that is genuinely nullable: "no physical
 * count has ever been recorded." It is the only one wrapped as
 * `unavailable(...)` here.
 *
 * Totals and the lot count are DERIVED: they carry their formula, and the
 * projection's `throughSeq` as the input sequence. Raw event sequences never
 * reach the browser (redaction is server-side), so `throughSeq` — "this
 * projection reflects every event up to and including this one" — is the
 * finest-grained input citation a client-side read model can honestly make.
 */
import type { InventoryState } from "../../../contracts/events";
import type { InventoryProjection } from "../../../contracts/projections";
import { measured, unavailable, type Metric } from "../../../kernel/ports/provenance";

export function inventoryStateMetric(
  inventory: InventoryProjection,
  state: InventoryState,
  throughSeq: number,
): Metric<number> {
  return measured(inventory.byState[state], "OBSERVED", {
    source: "console projection, by-state count",
    inputSeqs: [throughSeq],
  });
}

export function inventoryTotalMetric(
  inventory: InventoryProjection,
  states: readonly InventoryState[],
  throughSeq: number,
): Metric<number> {
  const total = states.reduce((sum, state) => sum + inventory.byState[state], 0);
  return measured(total, "DERIVED", {
    formula: "sum(" + states.join(" + ") + ")",
    inputSeqs: [throughSeq],
  });
}

export function inventoryCountAgeMetric(
  inventory: InventoryProjection,
  throughSeq: number,
): Metric<number> {
  if (inventory.countAgeSec === null) {
    return unavailable("not_measured", "No physical count has been recorded for this launch.");
  }
  return measured(inventory.countAgeSec, "OBSERVED", {
    source: "seconds since the most recent physical count",
    inputSeqs: [throughSeq],
  });
}

export function inventoryLotCountMetric(
  inventory: InventoryProjection,
  throughSeq: number,
): Metric<number> {
  return measured(inventory.lots.length, "DERIVED", {
    formula: "count of lot rows in the console projection",
    inputSeqs: [throughSeq],
  });
}
