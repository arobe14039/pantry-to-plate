// Client-safe types, built-in recipes and shopping-list math.
import RECIPE_DATA from "./recipes.json";

export type Ingredient = { name: string; qty: number; unit: string; staple?: boolean };
export type MealType = "lunch" | "dinner";
export type CookMethod = "one-pot" | "slow-cooker" | "sheet-pan";
export type Recipe = {
  id: string;
  name: string;
  meal: MealType;
  tags: string[];
  methods: CookMethod[];
  minutes: number;
  servings: number;
  cuisine?: string;
  image?: string;
  source?: string;
  ingredients: Ingredient[];
  steps?: string[];
  custom?: boolean;
};
/** A DoorDash price for one ingredient at the chosen store, in cents. */
export type PriceInfo = {
  itemId: string;
  name: string; // the product DoorDash would buy
  cents: number;
  originalCents?: number; // pre-sale price when on sale
  discountText?: string;
  swappedFrom?: string; // the default pick, when a cheaper product was chosen instead
};
export type PriceBook = {
  storeId?: string;
  storeName?: string;
  checkedAt?: string;
  status: "idle" | "running" | "error";
  progress?: string;
  error?: string;
  items: Record<string, PriceInfo>; // keyed by norm(ingredient name)
};
export type Promo = { code: string; campaignId?: string; adGroupId?: string; adId?: string; title?: string; description?: string };
export type PantryItem = { id: string; name: string; qty: number; unit: string };
export type Settings = {
  householdServings: number;
  mealsPerWeek: number; // dinners
  lunchesPerWeek: number;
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
export type CartLine = { lineId: string; itemId: string; name: string; quantity: number; price?: string; originalPrice?: string; unit?: string };
/** A `find-items` search hit that can be added to the cart. */
/** A store product as find-items / item-details describe it; every field but id and name is optional. */
export type StoreItem = {
  itemId: string; name: string; price?: string; originalPrice?: string; discount?: string;
  brand?: string; size?: string; unitPrice?: string; image?: string; description?: string;
  outOfStock?: boolean; rating?: string; soldByWeight?: boolean;
};
export type ItemDetails = StoreItem & { images: string[]; options: string[]; extra: { label: string; value: string }[] };
export type MatchedItem = { requested: string; name: string; quantity: number; price?: string; originalPrice?: string };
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
  appliedPromos?: Promo[];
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
  prices?: PriceBook;
  favorites?: string[]; // recipe ids the user starred
};

export const DEFAULT_SETTINGS: Settings = {
  householdServings: 2,
  mealsPerWeek: 4,
  lunchesPerWeek: 3,
  diet: [],
  dislikes: [],
  reminderDay: 0,
  reminderTime: "10:00",
  notifyService: "",
  storeQuery: "",
  storeId: "",
};

/** Real recipes (TheMealDB), tagged with meal type, cook time and cooking method. */
export const RECIPES: Recipe[] = RECIPE_DATA as Recipe[];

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
      if (ing.staple) continue; // salt, pepper, water: assumed on hand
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

export type RecipeCost = { cents: number; saleCents: number; priced: number; missing: number; covered: number; onSale: string[] };

/**
 * Estimated grocery cost of one recipe at household servings, from DoorDash prices.
 * Ingredients the pantry covers cost nothing; staples are skipped; cooking measures
 * (tbsp, cup...) cost one package, like the order does.
 */
export function recipeCost(rec: Recipe, prices: Record<string, PriceInfo>, pantry: PantryItem[], householdServings: number): RecipeCost {
  const out: RecipeCost = { cents: 0, saleCents: 0, priced: 0, missing: 0, covered: 0, onSale: [] };
  const need = buildShoppingList([rec], pantry, householdServings);
  out.covered = rec.ingredients.filter((i) => !i.staple).length - need.length;
  for (const ing of need) {
    const p = prices[norm(ing.name)];
    if (!p) { out.missing++; continue; }
    const q = purchaseQuantity(ing.qty, ing.unit);
    out.cents += Math.round(p.cents * q);
    if (p.originalCents && p.originalCents > p.cents) {
      out.saleCents += Math.round((p.originalCents - p.cents) * q);
      out.onSale.push(ing.name);
    }
    out.priced++;
  }
  return out;
}

/** "$3.49" -> 349. */
export function toCents(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) : undefined;
  if (typeof v !== "string") return undefined;
  const n = Number(v.replace(/[^0-9.]/g, ""));
  return v && Number.isFinite(n) && /\d/.test(v) ? Math.round(n * 100) : undefined;
}
