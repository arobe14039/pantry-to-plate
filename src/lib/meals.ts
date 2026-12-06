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
  storeQuery: string; // name of the chosen store (or a name to match)
  storeId: string; // DoorDash store_id from find-nearby-stores; "" lets DoorDash choose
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
/** A line of the open DoorDash cart (`cart show` items[]). lineId is the cart-line id, itemId the menu item. */
export type CartLine = { lineId: string; itemId: string; name: string; quantity: number; price?: string; unit?: string };
/** A `find-items` search hit that can be added to the cart. */
export type StoreItem = { itemId: string; name: string; price?: string; image?: string };
export type MatchedItem = { requested: string; name: string; quantity: number; price?: string };
/** A line of the priced cart (quote.store_order_cart.orders[].order_items[]). */
export type QuotedItem = { name: string; quantity: number; unitPrice?: string };
/** A scheduled delivery window from quote.delivery_availability.available_days[]. */
export type DeliverySlot = { day: string; label: string; iso: string; start?: string; end?: string };
export type Delivery = {
  asapAvailable: boolean;
  asapEta?: string; // e.g. "35-50 min"
  scheduledAvailable: boolean;
  slots: DeliverySlot[];
  priority?: { title: string; message?: string };
  inRegion: boolean;
};
export type TipOption = { percent?: number; cents: number };
/** What `order status` says about timing. ISO strings. */
export type Tracking = {
  quotedAt?: string;
  windowStart?: string;
  windowEnd?: string;
  deliveredAt?: string;
  message?: string;
  lateReason?: string;
  cancellationReason?: string;
  checkedAt: string;
};
export type StatusEvent = { status: string; at: string };
export type ReceiptLine = { name: string; requested?: number; fulfilled?: number; price?: string };
/** Delivery choices the user made on the preview; the same values go to submit. */
export type OrderChoices = { scheduledTime?: string; scheduledLabel?: string; priority?: boolean; noCredits?: boolean; cardId?: string };
export type Order = {
  id: string;
  weekStart: string;
  createdAt: string;
  status: OrderStatus;
  lines: OrderLine[];
  storeName?: string;
  storeId?: string;
  cartUuid?: string;
  menuId?: string; // needed by cart add-items
  cartLines?: CartLine[]; // live cart contents, refreshed after every change
  matched?: MatchedItem[];
  notes?: string[]; // items DoorDash couldn't find or add
  total?: string; // before tip
  breakdown?: { label: string; amount: string }[];
  address?: string;
  cardName?: string;
  cardId?: string;
  suggestedTipCents?: number;
  tipOptions?: TipOption[];
  tipCents?: number;
  items?: QuotedItem[];
  delivery?: Delivery;
  choices?: OrderChoices;
  pinRequired?: boolean;
  dashpass?: boolean;
  credits?: string; // credits applied, display string
  promos?: string[];
  fulfillment?: string; // DELIVERY | PICKUP
  submittedAt?: string;
  tracking?: Tracking;
  history?: StatusEvent[];
  receipt?: ReceiptLine[];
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
  storeId: "",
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

/** Progress steps shown on an order, in DoorDash's order. */
export const TRACK_STEPS = ["Ordered", "Store confirmed", "Shopping", "On the way", "Delivered"] as const;

/** Index into TRACK_STEPS for a DoorDash status; -1 while still processing. */
export function trackStep(dd: string | undefined): number {
  switch (dd) {
    case "placed": case "scheduled": return 0;
    case "store_confirmed": return 1;
    case "dasher_assigned": case "dasher_at_store": case "ready_for_pickup": return 2;
    case "picked_up": case "dasher_nearby": return 3;
    case "completed": return 4;
    default: return -1;
  }
}

/** Plain-language line for each DoorDash status. */
export const DD_STATUS_TEXT: Record<string, string> = {
  pending: "DoorDash is processing your payment",
  placed: "Order placed",
  scheduled: "Scheduled for later",
  store_confirmed: "The store confirmed your order",
  dasher_assigned: "A Dasher is heading to the store",
  dasher_at_store: "Your Dasher is shopping at the store",
  ready_for_pickup: "Ready at the store",
  picked_up: "On the way to you",
  dasher_nearby: "Your Dasher is almost there",
  completed: "Delivered",
  cancelled: "Cancelled",
  action_required: "DoorDash needs you to verify the order",
  order_declined: "DoorDash declined the order",
};

/**
 * How to reach a target quantity on a cart line. DoorDash has no "set quantity":
 * add-items sums into the line, remove-item drops it (see `cart add-items --help`).
 */
export function qtyPlan(current: number, target: number): { remove: boolean; add: number } {
  const t = Math.max(0, Math.round(target * 100) / 100);
  if (t === current) return { remove: false, add: 0 };
  if (t > current) return { remove: false, add: Math.round((t - current) * 100) / 100 };
  return { remove: true, add: t };
}
