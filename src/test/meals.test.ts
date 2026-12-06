import { describe, expect, it } from "vitest";
import { buildShoppingList, filterRecipes, qtyPlan, recipeCost, reminderDue, DEFAULT_SETTINGS, type Recipe } from "@/lib/meals";

const rec = (id: string, ings: [string, number, string][], tags: string[] = []): Recipe => ({
  id, name: id, meal: "dinner", methods: [], tags, minutes: 10, servings: 2,
  ingredients: ings.map(([name, qty, unit]) => ({ name, qty, unit })),
});

describe("shopping list", () => {
  it("combines meals and subtracts pantry", () => {
    const list = buildShoppingList(
      [rec("a", [["rice", 1, "cup"], ["onion", 1, "each"]]), rec("b", [["rice", 1, "cup"]])],
      [{ id: "1", name: "Onions", qty: 3, unit: "each" }, { id: "2", name: "rice", qty: 0.5, unit: "cup" }],
      2,
    );
    expect(list).toEqual([{ name: "rice", unit: "cup", qty: 1.5 }]);
  });
  it("scales to household servings", () => {
    expect(buildShoppingList([rec("a", [["lemon", 1, "each"]])], [], 4)[0]?.qty).toBe(2);
  });
});

describe("filters", () => {
  it("drops recipes with disliked ingredients or wrong diet", () => {
    const rs = [rec("a", [["mushrooms", 1, "oz"]], ["vegetarian"]), rec("b", [["beef", 1, "lb"]]), rec("c", [["rice", 1, "cup"]], ["vegetarian"])];
    expect(filterRecipes(rs, { diet: ["vegetarian"], dislikes: ["mushroom"] }).map((r) => r.id)).toEqual(["c"]);
  });
});

describe("reminder", () => {
  const s = { ...DEFAULT_SETTINGS, reminderDay: 0, reminderTime: "10:00" }; // Sunday 10:00
  it("is due after the time on the chosen day when nothing is picked", () => {
    expect(reminderDue(new Date(2026, 11, 6, 10, 30), s, undefined)).toBe(true);
    expect(reminderDue(new Date(2026, 11, 6, 9, 30), s, undefined)).toBe(false);
  });
  it("is not due once meals are picked or already reminded", () => {
    const now = new Date(2026, 11, 6, 11, 0);
    expect(reminderDue(now, s, { selected: ["x"] })).toBe(false);
    expect(reminderDue(now, s, { selected: [], remindedAt: "x" })).toBe(false);
  });
});

import { mapDdStatus, purchaseQuantity } from "@/lib/meals";

describe("DoorDash quantities", () => {
  it("rounds count units up, converts oz to lb, and buys one package of cooking measures", () => {
    expect(purchaseQuantity(1.5, "each")).toBe(2);
    expect(purchaseQuantity(8, "oz")).toBe(0.5);
    expect(purchaseQuantity(1.2, "lb")).toBe(1.25);
    expect(purchaseQuantity(3, "clove")).toBe(1);
    expect(purchaseQuantity(2, "cup")).toBe(1);
  });
});

describe("DoorDash order status", () => {
  it("maps dd-cli statuses", () => {
    expect(mapDdStatus("pending")).toBe("processing");
    expect(mapDdStatus("dasher_assigned")).toBe("placed");
    expect(mapDdStatus("action_required")).toBe("needs_action");
    expect(mapDdStatus("order_declined")).toBe("needs_action");
    expect(mapDdStatus("completed")).toBe("completed");
    expect(mapDdStatus("cancelled")).toBe("cancelled");
  });
});

import { trackStep } from "@/lib/meals";
describe("trackStep", () => {
  it("follows DoorDash's delivery stages", () => {
    expect(trackStep("pending")).toBe(-1);
    expect(trackStep("placed")).toBe(0);
    expect(trackStep("store_confirmed")).toBe(1);
    expect(trackStep("dasher_at_store")).toBe(2);
    expect(trackStep("picked_up")).toBe(3);
    expect(trackStep("dasher_nearby")).toBe(3);
    expect(trackStep("completed")).toBe(4);
  });
});

describe("cart quantity", () => {
  it("adds only the difference when going up (add-items sums)", () => {
    expect(qtyPlan(1, 3)).toEqual({ remove: false, add: 2 });
  });
  it("removes the line and re-adds the target when going down", () => {
    expect(qtyPlan(4, 2)).toEqual({ remove: true, add: 2 });
  });
  it("removes the line entirely at zero", () => {
    expect(qtyPlan(2, 0)).toEqual({ remove: true, add: 0 });
  });
  it("does nothing when unchanged", () => {
    expect(qtyPlan(2, 2)).toEqual({ remove: false, add: 0 });
  });
});

describe("recipe cost", () => {
  const prices = {
    rice: { itemId: "1", name: "Rice", cents: 300 },
    lemon: { itemId: "2", name: "Lemon", cents: 100, originalCents: 150 },
  };
  it("prices what the pantry lacks and totals sale savings", () => {
    const r = rec("a", [["rice", 1, "cup"], ["lemon", 2, "each"], ["onion", 1, "each"]]);
    const c = recipeCost(r, prices, [], 2);
    expect(c.cents).toBe(300 + 200); // rice: one package; lemons: 2 × $1
    expect(c.saleCents).toBe(100); // 2 lemons × 50¢ off
    expect(c.missing).toBe(1); // onion has no price yet
  });
  it("costs nothing for what the pantry covers", () => {
    const r = rec("a", [["rice", 1, "cup"]]);
    expect(recipeCost(r, prices, [{ id: "p", name: "rice", qty: 5, unit: "cup" }], 2).cents).toBe(0);
  });
  it("skips staples like salt", () => {
    const r: Recipe = { ...rec("a", []), ingredients: [{ name: "salt", qty: 1, unit: "tsp", staple: true }] };
    expect(buildShoppingList([r], [], 2)).toEqual([]);
  });
});
