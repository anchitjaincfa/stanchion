"use client";

/**
 * Inventory summary.
 *
 * Never one number. The bar and the legend always show every state that has
 * units in it, because "420 units" hides the difference between what a brand
 * said it would send and what is physically on the floor, inspected and safe to
 * promise.
 *
 * The total and the count age are DERIVED / OBSERVED `Metric<T>` values (see
 * `../lib/inventory-metrics`), not bare numbers: a viewer can tell "the count
 * is nine minutes old" from "no physical count has ever been recorded" —
 * those are different claims, and only one of them is ever true.
 */
import Link from "next/link";
import type { InventoryProjection } from "../../../contracts/projections";
import { isMeasured } from "../../../kernel/ports/provenance";
import { AbsenceChip, formatAge, Panel, ProvenanceChip } from "../components/chrome";
import { inventoryCountAgeMetric, inventoryTotalMetric } from "../lib/inventory-metrics";
import { INVENTORY_STATE_COLOR, INVENTORY_STATE_ORDER } from "../lib/palette";
import { INVENTORY_STATE_MEANING } from "../lib/inventory-transitions";

export function InventorySummary({
  inventory,
  launchId,
  throughSeq,
}: {
  inventory: InventoryProjection;
  launchId: string;
  throughSeq: number;
}) {
  const totalMetric = inventoryTotalMetric(inventory, INVENTORY_STATE_ORDER, throughSeq);
  const countAgeMetric = inventoryCountAgeMetric(inventory, throughSeq);
  // Always measured: it sums a fully-initialised by-state record. See
  // inventoryTotalMetric — there is no code path that leaves this absent.
  const total = isMeasured(totalMetric) ? totalMetric.value : 0;

  return (
    <Panel
      title="Inventory"
      sub={
        isMeasured(countAgeMetric) ? (
          <>
            count age {formatAge(countAgeMetric.value)} <ProvenanceChip tag={countAgeMetric.provenance} />
          </>
        ) : (
          <>
            count age <AbsenceChip reason="not measured" />
          </>
        )
      }
      className="lo-col-4"
    >
      {total === 0 ? (
        <p className="lo-empty">No inventory recorded for this launch.</p>
      ) : (
        <>
          <div className="lo-bar" role="img" aria-label="Inventory by state">
            {INVENTORY_STATE_ORDER.filter((state) => inventory.byState[state] > 0).map((state) => (
              <span
                key={state}
                style={{
                  width: String((inventory.byState[state] / total) * 100) + "%",
                  background: INVENTORY_STATE_COLOR[state],
                }}
                title={state + ": " + String(inventory.byState[state])}
              />
            ))}
          </div>
          <div className="lo-legend">
            {INVENTORY_STATE_ORDER.map((state) => (
              <div key={state} title={INVENTORY_STATE_MEANING[state]}>
                <span className="lo-swatch" style={{ background: INVENTORY_STATE_COLOR[state] }} />
                <span className="lo-legend-label">{state}</span>
                <span className="lo-legend-value">{String(inventory.byState[state])}</span>
              </div>
            ))}
          </div>
          <p className="lo-note">
            <ProvenanceChip tag="OBSERVED" /> Every count above is recorded directly by the system as
            of seq {throughSeq}. A state with nothing in it is a real zero, not an unmeasured field —
            the full board with formula and input sequence for the total is on the inventory state
            board.
          </p>
        </>
      )}

      {inventory.uncertain ? (
        <div className="lo-freeze">
          <h4>Inventory uncertain</h4>
          <ul>
            {inventory.uncertaintyReasons.length > 0 ? (
              inventory.uncertaintyReasons.map((reason) => <li key={reason}>{reason}</li>)
            ) : (
              <li>No reason recorded.</li>
            )}
          </ul>
        </div>
      ) : null}

      <p className="lo-note">
        Only physically received, inspected, currently saleable units can back a new promise.
        Expected, uninspected, held, withdrawn, damaged, staff-allocated and already-reserved units
        cannot, and neither can anything touched by unresolved offline reconciliation.
      </p>
      <Link className="lo-btn is-ghost" href={"/demo/" + launchId + "/inventory"}>
        Open the inventory state board
      </Link>
    </Panel>
  );
}
