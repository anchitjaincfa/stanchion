/**
 * Inventory state transitions.
 *
 * Inventory is never one number. "420 units" hides the difference between what
 * a brand said it would send and what is physically on the floor, inspected and
 * safe to promise, so every movement is a named transition with a reason where
 * one is owed.
 *
 * The rule that matters most: withdrawn stock returns through INSPECTION. The
 * withdrawal is never reversed or deleted; the units travel
 * `withdrawn -> inspected -> saleable` and cannot back a new promise until they
 * have been inspected again.
 */
import type { InventoryState } from "../../../contracts/events";
import type { Authority, CommandType } from "../../../contracts/commands";

const TRANSITIONS: Readonly<Record<InventoryState, readonly InventoryState[]>> = {
  expected: ["received"],
  received: ["inspected", "damaged", "withdrawn"],
  inspected: ["saleable", "held", "damaged", "staff_allocated", "withdrawn"],
  saleable: ["reserved", "held", "damaged", "staff_allocated", "withdrawn"],
  // A reservation is a promise backing. It is never quietly returned to the
  // saleable pool: it is redeemed, or its backing is impaired by a withdrawal.
  reserved: ["redeemed", "withdrawn"],
  held: ["inspected", "damaged", "withdrawn"],
  withdrawn: ["inspected"],
  damaged: ["withdrawn"],
  staff_allocated: ["redeemed", "inspected"],
  redeemed: [],
};

export const INVENTORY_STATE_MEANING: Readonly<Record<InventoryState, string>> = {
  expected: "The brand said it would send these. Nothing physical yet. Cannot back a promise.",
  received: "Physically on site, not yet inspected. Cannot back a promise.",
  inspected: "Counted and checked. Not yet released for sale.",
  saleable: "Physically present, inspected, released. The only pool new promises may draw from.",
  reserved: "Committed to a specific promise. Protected before any new allocation.",
  redeemed: "Handed over. Terminal.",
  held: "Withheld pending a decision. Must be re-inspected before returning to saleable.",
  damaged: "Unsaleable. Recorded rather than deducted silently.",
  staff_allocated: "Set aside for crew or seeding. Not available to the queue.",
  withdrawn: "Pulled by the brand or an authority. Return is via inspection, never a reversal.",
};

/** States that may currently back a NEW firm promise, before the safety buffer. */
export const PROMISE_BACKING_STATES: readonly InventoryState[] = ["saleable"];

export type TransitionCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly problem: "terminal" | "not_allowed" | "no_change"; readonly message: string };

export function canMoveInventory(from: InventoryState, to: InventoryState): TransitionCheck {
  if (from === to) {
    return { ok: false, problem: "no_change", message: "Lot is already " + from + "." };
  }
  const allowed = TRANSITIONS[from];
  if (allowed.length === 0) {
    return { ok: false, problem: "terminal", message: from + " is terminal." };
  }
  if (!allowed.includes(to)) {
    return {
      ok: false,
      problem: "not_allowed",
      message:
        from +
        " cannot move to " +
        to +
        ". Allowed from " +
        from +
        ": " +
        allowed.join(", ") +
        ".",
    };
  }
  return { ok: true };
}

export function allowedInventoryMoves(from: InventoryState): readonly InventoryState[] {
  return TRANSITIONS[from];
}

// ---- Command-level validation --------------------------------------------

export type InventoryCommand =
  | "ReceiveInventory"
  | "InspectInventory"
  | "ReleaseInventory"
  | "WithdrawInventory"
  | "ReturnInventoryToInspection";

interface CommandRule {
  readonly from: readonly InventoryState[];
  readonly to: InventoryState;
  readonly requiresReason: boolean;
  readonly requiresAuthority: Authority | null;
  readonly label: string;
}

export const INVENTORY_COMMAND_RULES: Readonly<Record<InventoryCommand, CommandRule>> = {
  ReceiveInventory: {
    from: ["expected"],
    to: "received",
    requiresReason: false,
    requiresAuthority: null,
    label: "Receive",
  },
  InspectInventory: {
    from: ["received", "held", "withdrawn"],
    to: "inspected",
    requiresReason: false,
    requiresAuthority: null,
    label: "Inspect",
  },
  ReleaseInventory: {
    from: ["inspected"],
    to: "saleable",
    requiresReason: false,
    requiresAuthority: null,
    label: "Release to saleable",
  },
  WithdrawInventory: {
    from: ["received", "inspected", "saleable", "reserved", "held", "damaged", "staff_allocated"],
    to: "withdrawn",
    requiresReason: true,
    requiresAuthority: "INVENTORY_CONTROLLER",
    label: "Withdraw",
  },
  ReturnInventoryToInspection: {
    from: ["withdrawn"],
    to: "inspected",
    requiresReason: true,
    requiresAuthority: "INVENTORY_CONTROLLER",
    label: "Return to inspection",
  },
};

export interface InventoryCommandInput {
  readonly command: InventoryCommand;
  readonly lotState: InventoryState;
  readonly lotUnits: number;
  readonly units: number;
  readonly reason: string;
  readonly heldAuthorities: readonly Authority[];
}

export type InventoryCommandCheck =
  | { readonly ok: true; readonly resultingState: InventoryState }
  | {
      readonly ok: false;
      readonly problem:
        | "wrong_state"
        | "missing_reason"
        | "missing_authority"
        | "bad_units"
        | "not_allowed";
      readonly message: string;
    };

export function validateInventoryCommand(input: InventoryCommandInput): InventoryCommandCheck {
  const rule = INVENTORY_COMMAND_RULES[input.command];
  if (!rule.from.includes(input.lotState)) {
    return {
      ok: false,
      problem: "wrong_state",
      message:
        rule.label +
        " applies to a lot in " +
        rule.from.join(" / ") +
        ". This lot is " +
        input.lotState +
        ".",
    };
  }
  const move = canMoveInventory(input.lotState, rule.to);
  if (!move.ok) {
    return { ok: false, problem: "not_allowed", message: move.message };
  }
  if (!Number.isInteger(input.units) || input.units <= 0) {
    return { ok: false, problem: "bad_units", message: "Units must be a positive whole number." };
  }
  if (input.units > input.lotUnits) {
    return {
      ok: false,
      problem: "bad_units",
      message:
        "The lot holds " +
        String(input.lotUnits) +
        " units in " +
        input.lotState +
        "; " +
        String(input.units) +
        " were entered.",
    };
  }
  if (rule.requiresReason && input.reason.trim() === "") {
    return { ok: false, problem: "missing_reason", message: rule.label + " requires a reason." };
  }
  if (rule.requiresAuthority !== null && !input.heldAuthorities.includes(rule.requiresAuthority)) {
    return {
      ok: false,
      problem: "missing_authority",
      message: rule.label + " requires the " + rule.requiresAuthority + " authority.",
    };
  }
  return { ok: true, resultingState: rule.to };
}

export const INVENTORY_COMMAND_TYPES: Readonly<Record<InventoryCommand, CommandType>> = {
  ReceiveInventory: "ReceiveInventory",
  InspectInventory: "InspectInventory",
  ReleaseInventory: "ReleaseInventory",
  WithdrawInventory: "WithdrawInventory",
  ReturnInventoryToInspection: "ReturnInventoryToInspection",
};
