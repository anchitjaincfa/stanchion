/**
 * State colour lookups.
 *
 * Every value here is a reference to a frozen token, never a literal. Zone and
 * promise colours carry operational meaning and a surface that invents its own
 * red teaches a crew the wrong colour for "stop admitting".
 */
import type { InventoryState, ZoneState } from "../../../contracts/events";

export const ZONE_STATE_COLOR: Readonly<Record<ZoneState, string>> = {
  open: "var(--s-open)",
  constrained: "var(--s-constrained)",
  hold: "var(--s-hold)",
  evacuate: "var(--s-evacuate)",
};

export const INVENTORY_STATE_COLOR: Readonly<Record<InventoryState, string>> = {
  expected: "var(--s-text-faint)",
  received: "var(--s-forecast)",
  inspected: "var(--s-accent)",
  saleable: "var(--s-open)",
  reserved: "var(--s-frozen)",
  redeemed: "var(--s-text-dim)",
  held: "var(--s-constrained)",
  damaged: "var(--s-hold)",
  staff_allocated: "var(--s-border-strong)",
  withdrawn: "var(--s-evacuate)",
};

export const INVENTORY_STATE_ORDER: readonly InventoryState[] = [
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
