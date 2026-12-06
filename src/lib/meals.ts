// Client-safe types, built-in recipes and shopping-list math.
export type Ingredient = { name: string; qty: number; unit: string };
export type Recipe = {
  id: string;
  name: string;
  tags: string[];
  minutes: number;
  servings: number;
  ingredients: Ingredient[];
  custom?: boolean;
};
export type PantryItem = { id: string; name: string; qty: number; unit: string };
export type Settings = {
  householdServings: number;
  mealsPerWeek: number;
  diet: string[];
  dislikes: string[];
  reminderDay: number; // 0 = Sunday
  reminderTime: string; // "HH:MM"
  notifyService: string; // e.g. "mobile_app_my_phone"
  storeQuery: string;
};
export type OrderLine = Ingredient & { include: boolean };
export type OrderStatus =
  | "building" // creating the DoorDash cart
  | "preview" // priced, waiting for the user's OK
  | "submitting" // order submit running; never resubmit (no idempotency)
  | "processing" // accepted by DoorDash, polling order status
  | "placed" // placed or on its way
  | "completed"
  | "needs_action" // finish in DoorDash (verification, restricted items, declined)
  | "cancelled"
  | "failed"; // never reached DoorDash or the cart couldn't be built
export type MatchedItem = { requested: string; name: string; quantity: number; price?: string };
export type Order = {
  id: string;
  weekStart: string;
  createdAt: string;
  status: OrderStatus;
  lines: OrderLine[];
  storeName?: string;
  storeId?: string;
  cartUuid?: string;
  matched?: MatchedItem[];
  notes?: string[]; // items DoorDash couldn't find or add
  total?: string; // before tip
  breakdown?: { label: string; amount: string }[];
  address?: string;
  cardName?: string;
  cardId?: string;
  suggestedTipCents?: number;
  tipCents?: number;
  ddOrderId?: string;
  ddStatus?: string;
  checkoutUrl?: string;
  stocked?: boolean; // pantry already updated for this order
  log: string[];
};
export type Week = { selected: string[]; remindedAt?: string };
export type AppData = {
  settings: Settings;
  pantry: PantryItem[];
  customRecipes: Recipe[];
  weeks: Record<string, Week>;
  orders: Order[];
};

export const DEFAULT_SETTINGS: Settings = {
  householdServings: 2,
  mealsPerWeek: 4,
  diet: [],
  dislikes: [],
  reminderDay: 0,
  reminderTime: "10:00",
  notifyService: "",
  storeQuery: "",
};

const r = (
  id: string,
  name: string,
  tags: string[],
  minutes: number,
  ingredients: [string, number, string][],
): Recipe => ({
  id,
  name,
  tags,
  minutes,
  servings: 2,
  ingredients: ingredients.map(([n, q, u]) => ({ name: n, qty: q, unit: u })),
});

export const RECIPES: Recipe[] = [
  r("lemon-chicken", "Lemon herb chicken & rice", ["chicken"], 35, [["chicken breast", 2, "each"], ["rice", 1, "cup"], ["lemon", 1, "each"], ["garlic", 3, "clove"], ["olive oil", 2, "tbsp"], ["parsley", 1, "bunch"]]),
  r("beef-tacos", "Weeknight beef tacos", ["beef"], 25, [["ground beef", 1, "lb"], ["tortillas", 8, "each"], ["onion", 1, "each"], ["cheddar cheese", 1, "cup"], ["lettuce", 1, "head"], ["salsa", 1, "jar"]]),
  r("salmon-veg", "Sheet-pan salmon & broccoli", ["fish", "pescatarian"], 30, [["salmon fillet", 2, "each"], ["broccoli", 1, "head"], ["lemon", 1, "each"], ["olive oil", 2, "tbsp"], ["garlic", 2, "clove"]]),
  r("veg-curry", "Chickpea coconut curry", ["vegetarian", "vegan"], 30, [["chickpeas", 2, "can"], ["coconut milk", 1, "can"], ["onion", 1, "each"], ["spinach", 1, "bag"], ["curry paste", 2, "tbsp"], ["rice", 1, "cup"]]),
  r("pasta-pomodoro", "Pasta pomodoro", ["vegetarian"], 20, [["spaghetti", 1, "lb"], ["crushed tomatoes", 1, "can"], ["garlic", 4, "clove"], ["basil", 1, "bunch"], ["parmesan", 1, "cup"], ["olive oil", 3, "tbsp"]]),
  r("stir-fry", "Ginger pork stir-fry", ["pork"], 25, [["pork loin", 1, "lb"], ["bell pepper", 2, "each"], ["ginger", 1, "piece"], ["soy sauce", 3, "tbsp"], ["rice", 1, "cup"], ["green onion", 1, "bunch"]]),
  r("shrimp-grits", "Shrimp & cheesy grits", ["fish", "pescatarian"], 30, [["shrimp", 1, "lb"], ["grits", 1, "cup"], ["cheddar cheese", 1, "cup"], ["butter", 2, "tbsp"], ["green onion", 1, "bunch"]]),
  r("black-bean-bowls", "Black bean burrito bowls", ["vegetarian", "vegan"], 20, [["black beans", 2, "can"], ["rice", 1, "cup"], ["avocado", 2, "each"], ["corn", 1, "can"], ["salsa", 1, "jar"], ["lime", 1, "each"]]),
  r("chicken-soup", "Chicken noodle soup", ["chicken"], 40, [["chicken thighs", 1, "lb"], ["egg noodles", 8, "oz"], ["carrot", 3, "each"], ["celery", 3, "stalk"], ["onion", 1, "each"], ["chicken broth", 2, "quart"]]),
  r("turkey-burgers", "Turkey burgers & sweet potato fries", ["turkey"], 35, [["ground turkey", 1, "lb"], ["burger buns", 4, "each"], ["sweet potato", 2, "each"], ["lettuce", 1, "head"], ["tomato", 1, "each"]]),
  r("mushroom-risotto", "Mushroom risotto", ["vegetarian"], 45, [["arborio rice", 1, "cup"], ["mushrooms", 8, "oz"], ["onion", 1, "each"], ["parmesan", 1, "cup"], ["vegetable broth", 1, "quart"], ["butter", 2, "tbsp"]]),
  r("greek-salad-chicken", "Greek chicken salad", ["chicken"], 20, [["chicken breast", 2, "each"], ["cucumber", 1, "each"], ["tomato", 2, "each"], ["feta", 4, "oz"], ["red onion", 1, "each"], ["olive oil", 2, "tbsp"]]),
];

export const norm = (s: string) =>
  s.trim().toLowerCase().replace(/\s+/g, " ").replace(/(es|s)$/, "");

/** Sunday (YYYY-MM-DD) of the week containing date. */
export function weekStartOf(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/** Recipes allowed by diet tags and not containing disliked ingredients. */
export function filterRecipes(recipes: Recipe[], s: Pick<Settings, "diet" | "dislikes">): Recipe[] {
  const dislikes = s.dislikes.map(norm).filter(Boolean);
  return recipes.filter(
    (rec) =>
      s.diet.every((d) => rec.tags.includes(d)) &&
      !rec.ingredients.some((i) => dislikes.some((d) => norm(i.name).includes(d))),
  );
}

/**
 * Combine ingredients of chosen recipes (scaled to household servings) and
 * subtract what the pantry already has in the same unit.
 */
export function buildShoppingList(
  chosen: Recipe[],
  pantry: PantryItem[],
  householdServings: number,
): Ingredient[] {
  const need = new Map<string, Ingredient>();
  for (const rec of chosen) {
    const scale = householdServings / (rec.servings || 1);
    for (const ing of rec.ingredients) {
      const key = `${norm(ing.name)}|${ing.unit}`;
      const cur = need.get(key);
      const qty = ing.qty * scale;
      if (cur) cur.qty += qty;
      else need.set(key, { name: ing.name, unit: ing.unit, qty });
    }
  }
  const out: Ingredient[] = [];
  for (const [key, ing] of need) {
    const have = pantry
      .filter((p) => `${norm(p.name)}|${p.unit}` === key)
      .reduce((sum, p) => sum + p.qty, 0);
    const missing = Math.ceil((ing.qty - have) * 100) / 100;
    if (missing > 0) out.push({ ...ing, qty: missing });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** True when this week's reminder time has passed and nothing is chosen or reminded yet. */
export function reminderDue(now: Date, s: Settings, week: Week | undefined): boolean {
  if (week && (week.selected.length > 0 || week.remindedAt)) return false;
  const [h, m] = s.reminderTime.split(":").map(Number);
  const sunday = new Date(weekStartOf(now) + "T00:00:00");
  const due = new Date(sunday);
  due.setDate(sunday.getDate() + s.reminderDay);
  due.setHours(h ?? 0, m ?? 0, 0, 0);
  return now >= due;
}

export const fmtQty = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0+$/, ""));

const COUNT_UNITS = new Set(["each", "can", "jar", "bag", "bunch", "head", "box", "pack", "bottle", "loaf", "dozen", "quart", "piece", "stalk"]);
const WEIGHT_UNITS = new Set(["lb", "oz"]);

/**
 * Quantity to ask DoorDash for. Count units round up to whole items, lb/oz become
 * pounds (decimals allowed for weight-priced items), and cooking measures
 * (cup, tbsp, clove...) mean one package.
 */
export function purchaseQuantity(qty: number, unit: string): number {
  const u = unit.toLowerCase();
  if (WEIGHT_UNITS.has(u)) return Math.max(0.25, Math.round((u === "oz" ? qty / 16 : qty) * 4) / 4);
  if (COUNT_UNITS.has(u)) return Math.max(1, Math.ceil(qty));
  return 1;
}

/** DoorDash statuses (from `dd-cli order status`) mapped to the app's order status. */
export function mapDdStatus(dd: string): OrderStatus {
  if (dd === "pending" || dd === "") return "processing";
  if (dd === "completed") return "completed";
  if (dd === "cancelled") return "cancelled";
  if (dd === "action_required" || dd === "order_declined") return "needs_action";
  return "placed";
}
