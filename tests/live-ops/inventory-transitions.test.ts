/**
 * Inventory transitions.
 *
 * The rule with teeth: withdrawn stock returns through INSPECTION. The
 * withdrawal is never reversed, and the units cannot back a new promise until
 * they have been inspected again.
 */
import { describe, expect, it } from "vitest";
import {
  allowedInventoryMoves,
  canMoveInventory,
  PROMISE_BACKING_STATES,
  validateInventoryCommand,
} from "../../src/features/live-ops/lib/inventory-transitions";

describe("canMoveInventory", () => {
  it("walks the intended path one step at a time", () => {
    expect(canMoveInventory("expected", "received").ok).toBe(true);
    expect(canMoveInventory("received", "inspected").ok).toBe(true);
    expect(canMoveInventory("inspected", "saleable").ok).toBe(true);
    expect(canMoveInventory("saleable", "reserved").ok).toBe(true);
    expect(canMoveInventory("reserved", "redeemed").ok).toBe(true);
  });

  it("refuses to promise stock that is still on the truck", () => {
    expect(canMoveInventory("expected", "saleable").ok).toBe(false);
    expect(canMoveInventory("received", "saleable").ok).toBe(false);
  });

  it("sends withdrawn stock back through inspection, never straight to saleable", () => {
    expect(canMoveInventory("withdrawn", "saleable").ok).toBe(false);
    expect(canMoveInventory("withdrawn", "inspected").ok).toBe(true);
    expect(allowedInventoryMoves("withdrawn")).toEqual(["inspected"]);
  });

  it("never quietly returns reserved stock to the saleable pool", () => {
    const check = canMoveInventory("reserved", "saleable");
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problem).toBe("not_allowed");
  });

  it("requires re-inspection after a hold", () => {
    expect(canMoveInventory("held", "saleable").ok).toBe(false);
    expect(canMoveInventory("held", "inspected").ok).toBe(true);
  });

  it("treats redeemed as terminal", () => {
    const check = canMoveInventory("redeemed", "saleable");
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problem).toBe("terminal");
  });

  it("rejects a no-op", () => {
    const check = canMoveInventory("saleable", "saleable");
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problem).toBe("no_change");
  });

  it("allows only saleable stock to back a new promise", () => {
    expect(PROMISE_BACKING_STATES).toEqual(["saleable"]);
  });
});

describe("validateInventoryCommand", () => {
  const base = {
    lotUnits: 100,
    units: 10,
    reason: "",
    heldAuthorities: [] as const,
  };

  it("accepts a release from inspected", () => {
    const check = validateInventoryCommand({
      ...base,
      command: "ReleaseInventory",
      lotState: "inspected",
      heldAuthorities: [],
    });
    expect(check.ok).toBe(true);
    if (check.ok) expect(check.resultingState).toBe("saleable");
  });

  it("rejects a release from the wrong state", () => {
    const check = validateInventoryCommand({
      ...base,
      command: "ReleaseInventory",
      lotState: "received",
      heldAuthorities: [],
    });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problem).toBe("wrong_state");
  });

  it("refuses a withdrawal without the INVENTORY_CONTROLLER authority", () => {
    const check = validateInventoryCommand({
      ...base,
      command: "WithdrawInventory",
      lotState: "saleable",
      reason: "Brand quality hold.",
      heldAuthorities: [],
    });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problem).toBe("missing_authority");
  });

  it("refuses a withdrawal without a reason", () => {
    const check = validateInventoryCommand({
      ...base,
      command: "WithdrawInventory",
      lotState: "saleable",
      reason: "   ",
      heldAuthorities: ["INVENTORY_CONTROLLER"],
    });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problem).toBe("missing_reason");
  });

  it("accepts a withdrawal with both authority and reason", () => {
    const check = validateInventoryCommand({
      ...base,
      command: "WithdrawInventory",
      lotState: "saleable",
      units: 76,
      reason: "Brand pulled 76 units for a quality hold.",
      heldAuthorities: ["INVENTORY_CONTROLLER"],
    });
    expect(check.ok).toBe(true);
    if (check.ok) expect(check.resultingState).toBe("withdrawn");
  });

  it("returns withdrawn stock to inspection, with authority and reason", () => {
    const check = validateInventoryCommand({
      ...base,
      command: "ReturnInventoryToInspection",
      lotState: "withdrawn",
      units: 76,
      reason: "Quality hold cleared; re-inspecting before release.",
      heldAuthorities: ["INVENTORY_CONTROLLER"],
    });
    expect(check.ok).toBe(true);
    if (check.ok) expect(check.resultingState).toBe("inspected");
  });

  it("rejects more units than the lot holds", () => {
    const check = validateInventoryCommand({
      ...base,
      command: "InspectInventory",
      lotState: "received",
      units: 101,
      heldAuthorities: [],
    });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problem).toBe("bad_units");
  });

  it("rejects a fractional or non-positive unit count", () => {
    for (const bad of [0, -1, 2.5]) {
      const check = validateInventoryCommand({
        ...base,
        command: "InspectInventory",
        lotState: "received",
        units: bad,
        heldAuthorities: [],
      });
      expect(check.ok).toBe(false);
      if (!check.ok) expect(check.problem).toBe("bad_units");
    }
  });
});
