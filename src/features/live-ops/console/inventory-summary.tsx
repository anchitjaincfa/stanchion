"use client";

/**
 * Inventory summary.
 *
 * Never one number. The bar and the legend always show every state that has
 * units in it, because "420 units" hides the difference between what a brand
 * said it would send and what is physically on the floor, inspected and safe to
 * promise.
 */
import Link from "next/link";
import type { InventoryProjection } from "../../../contracts/projections";
import { formatAge, Panel } from "../components/chrome";
import { INVENTORY_STATE_COLOR, INVENTORY_STATE_ORDER } from "../lib/palette";
import { INVENTORY_STATE_MEANING } from "../lib/inventory-transitions";

export function InventorySummary({
  inventory,
  launchId,
}: {
  inventory: InventoryProjection;
  launchId: string;
}) {
  const total = INVENTORY_STATE_ORDER.reduce(
    (sum, state) => sum + (inventory.byState[state] ?? 0),
    0,
  );

  return (
    <Panel
      title="Inventory"
      sub={"count age " + formatAge(inventory.countAgeSec)}
      className="lo-col-4"
    >
      {total === 0 ? (
        <p className="lo-empty">No inventory recorded for this launch.</p>
      ) : (
        <>
          <div className="lo-bar" role="img" aria-label="Inventory by state">
            {INVENTORY_STATE_ORDER.filter((state) => (inventory.byState[state] ?? 0) > 0).map(
              (state) => (
                <span
                  key={state}
                  style={{
                    width: String(((inventory.byState[state] ?? 0) / total) * 100) + "%",
                    background: INVENTORY_STATE_COLOR[state],
                  }}
                  title={state + ": " + String(inventory.byState[state] ?? 0)}
                />
              ),
            )}
          </div>
          <div className="lo-legend">
            {INVENTORY_STATE_ORDER.map((state) => (
              <div key={state} title={INVENTORY_STATE_MEANING[state]}>
                <span className="lo-swatch" style={{ background: INVENTORY_STATE_COLOR[state] }} />
                <span className="lo-legend-label">{state}</span>
                <span className="lo-legend-value">{String(inventory.byState[state] ?? 0)}</span>
              </div>
            ))}
          </div>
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
