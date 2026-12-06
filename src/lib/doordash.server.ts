// Runs the DoorDash CLI (dd-cli v0.2.x) inside the add-on container.
// Flow (from `dd-cli <cmd> --help`): build-grocery-list -> cart list/delete ->
// cart add-items -> order preview -> [user approves + tip] -> order submit --yes -> order status.
// Auth: DD_CLI_ACCESS_TOKEN (from `dd-cli export-token`, lasts ~72h).
// Without a dd-cli binary (e.g. the Lovable preview) it answers with realistic fixtures.
import { execFile } from "node:child_process";
import { access, constants, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { norm, purchaseQuantity, toCents, type CartLine, type PriceInfo, type Promo, type Delivery, type DeliverySlot, type StoreItem, type ItemDetails, type Ingredient, type MatchedItem, type QuotedItem, type ReceiptLine, type TipOption, type Tracking } from "./meals";

const BIN = () => process.env["DD_CLI_PATH"] ?? "dd-cli";
const INTENT =
  'Summary: Help the user buy groceries for the weekly meals they planned\nuser prompt/purpose: "Plan and buy my weekly meals so I don\'t have to grocery shop"';

export async function isMock(): Promise<boolean> {
  if (process.env["DD_CLI_MOCK"] === "true") return true;
  if (!process.env["DD_CLI_PATH"]) return true;
  try { await access(BIN(), constants.X_OK); return false; } catch { return true; }
}

export class DdError extends Error {
  constructor(message: string, readonly code: string, readonly exitCode: number) { super(message); }
}

const FRIENDLY: Record<string, string> = {
  CART_PAYMENT_METHOD_REQUIRED: "DoorDash couldn't charge any card on your account, so no order was placed. Pick another card at checkout, or add a card in DoorDash and try again.",
  auth_expired: "Your DoorDash sign-in expired. Sign in again under Settings → DoorDash.",
  auth_missing: "DoorDash isn't signed in. Sign in under Settings → DoorDash.",
  auth_forbidden: "DoorDash rejected the sign-in. Sign in again under Settings → DoorDash.",
  keychain_unavailable: "DoorDash isn't signed in. Sign in under Settings → DoorDash.",
  gated: "Your DoorDash account isn't enabled for the CLI yet (it's waitlist-only).",
  timeout: "DoorDash took too long to answer.",
  unreachable: "Couldn't reach DoorDash. Check the server's internet connection.",
  rate_limited: "DoorDash is rate-limiting requests. Try again in a few minutes.",
};

type Json = Record<string, unknown>;

// Sign-in made from the Settings page. It is saved in DATA_DIR and wins over the add-on option,
// because it is always the newer one. dd-cli keeps its pending sign-in under HOME.
const dataDir = () => process.env["DATA_DIR"] ?? path.resolve(".data");
const tokenFile = () => path.join(dataDir(), "dd-token.json");
type SavedToken = { token: string; expiresAt?: string };
async function savedToken(): Promise<SavedToken | undefined> {
  try { const t = JSON.parse(await readFile(tokenFile(), "utf8")) as SavedToken; return t.token ? t : undefined; } catch { return undefined; }
}
async function cliEnv(): Promise<NodeJS.ProcessEnv> {
  const home = path.join(dataDir(), "dd-home");
  await mkdir(home, { recursive: true });
  const saved = await savedToken();
  return { ...process.env, HOME: home, ...(saved ? { DD_CLI_ACCESS_TOKEN: saved.token } : {}) };
}
function run(args: string[], input?: string): Promise<{ stdout: string; stderr: string }> {
  return cliEnv().then((env) => new Promise((resolve, reject) => {
    const child = execFile(BIN(), args, { timeout: 60_000, env }, (err, stdout, stderr) => {
      if (err) {
        const msg = stderr.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("Error:")).pop();
        return reject(new Error(msg?.replace(/^Error:\s*/, "").replace(/Run `dd-cli (login|export-token) --start` again/g, "Click Sign in again") ?? "DoorDash sign-in didn't finish. Start again."));
      }
      resolve({ stdout, stderr });
    });
    if (input !== undefined) { child.stdin?.end(input); }
  }));
}

/** Step 1: a DoorDash sign-in address to open in any browser (valid 10 minutes). */
export async function startSignIn(): Promise<string> {
  if (await isMock()) return "https://identity.doordash.com/authorize?test-mode=1";
  const { stdout } = await run(["export-token", "--start"]);
  const url = stdout.split("\n").map((l) => l.trim()).find((l) => l.startsWith("https://"));
  if (!url) throw new Error("DoorDash didn't return a sign-in address. Try again.");
  return url;
}

/** Step 2: the address the browser landed on after sign-in (or just its code). Saves the token. */
export async function finishSignIn(address: string): Promise<{ expiresAt?: string }> {
  if (await isMock()) return {};
  const { stdout } = await run(["--json-output", "export-token", "--finish", "-"], address.trim() + "\n");
  let token = "", expiresAt: string | undefined;
  try {
    const j = JSON.parse(stdout.trim().split("\n").pop() ?? "") as { access_token?: string; expires_at?: string | null };
    token = j.access_token ?? ""; expiresAt = j.expires_at ?? undefined;
  } catch { /* handled below */ }
  if (!token) throw new Error("DoorDash didn't return a sign-in. Start again.");
  await mkdir(dataDir(), { recursive: true });
  await writeFile(tokenFile(), JSON.stringify({ token, ...(expiresAt ? { expiresAt } : {}) }), { mode: 0o600 });
  return expiresAt ? { expiresAt } : {};
}

export async function signOut(): Promise<void> {
  await rm(tokenFile(), { force: true });
}

async function exec(args: string[], intent = true): Promise<Json> {
  const env = await cliEnv();
  return new Promise((resolve, reject) => {
    execFile(BIN(), ["--json-output", ...args, ...(intent ? ["--intent", INTENT] : [])], { timeout: 90_000, maxBuffer: 20 * 1024 * 1024, env }, (err, stdout, stderr) => {
      if (err) {
        const exitCode = typeof err.code === "number" ? err.code : 1;
        let code = "unknown";
        let message = (stderr || stdout || err.message).trim();
        const line = stderr.split("\n").find((l) => l.trim().startsWith("{"));
        // Tool failures print a JSON result on stdout: {"success":false,"error_type":"…","error_message":"…"}
        try {
          const out = JSON.parse(stdout) as Json;
          const t = str(out["error_type"]);
          if (out["success"] === false && t) return reject(new DdError(FRIENDLY[t] ?? cleanToolMessage(str(out["error_message"]) ?? str(out["message"]) ?? t), t, exitCode));
        } catch { /* not JSON */ }
        if (line) {
          try {
            const e = (JSON.parse(line) as { error?: { code?: string; message?: string } }).error;
            code = e?.code ?? code;
            message = e?.message ?? message;
          } catch { /* keep raw text */ }
        }
        return reject(new DdError(FRIENDLY[code] ?? message.slice(0, 600), code, exitCode));
      }
      try { resolve(JSON.parse(stdout) as Json); } catch { resolve({ content: stdout }); }
    });
  });
}

/** DoorDash's messages are written for an AI agent ("Do not resubmit…"); keep only the first sentence, without the code prefix and ref. */
function cleanToolMessage(m: string): string {
  return (m.replace(/^[A-Z_]+:\s*/, "").replace(/\(ref:[^)]*\)/, "").split(/(?<=\.)\s/)[0] ?? m).trim().slice(0, 300);
}

async function dd(args: string[]): Promise<Json> {
  const r = (await isMock()) ? mock(args) : await exec(args);
  // Any command can answer {"success":false,"error_type":…} with exit 0; turn it into a plain message
  // (per-item errors from add-items are reported by the caller instead).
  const t = str(r["error_type"]);
  if (r["success"] === false && t && !Array.isArray(r["item_errors"])) throw new DdError(FRIENDLY[t] ?? cleanToolMessage(str(r["error_message"]) ?? str(r["message"]) ?? t), t, 7);
  return r;
}

// ---- small readers for the JSON shapes documented in --help ----
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined);
/** Some responses wrap the payload in `result`; read from either. */
const body = (r: Json): Json => (r["result"] && typeof r["result"] === "object" ? { ...r, ...obj(r["result"]) } : r);

export type CartResult = {
  storeId: string;
  storeName: string;
  cartUuid: string;
  menuId: string;
  matched: MatchedItem[];
  notes: string[];
};

/** Resolves the list at a grocery store and puts it in a fresh DoorDash cart. */
export async function buildCart(items: Ingredient[], storePref: string, ownCarts: string[], storeIdPref = "", cheaper: Record<string, PriceInfo> = {}, cheaperStore?: string): Promise<CartResult> {
  const wanted = items.map((i) => ({ name: i.name, quantity: purchaseQuantity(i.qty, i.unit) }));
  const args = ["build-grocery-list", "--items-json", JSON.stringify(wanted)];
  const pref = storePref.trim();
  if (storeIdPref) args.push("--store-id", storeIdPref);
  else if (pref && pref.toLowerCase() !== "grocery") args.push("--desired-mx-name", pref);
  const list = body(await dd(args));

  const found = arr(list["items"]);
  if (found.length === 0) throw new DdError(str(list["message"]) ?? "DoorDash couldn't match any items on your list.", "tool", 7);
  const storeId = str(found[0]?.["store_id"]);
  if (!storeId) throw new DdError("DoorDash didn't say which store it picked.", "bad_response", 6);
  const storeName = str(list["store_name"]) ?? "DoorDash store";
  let menuId = str(list["menu_id"]);
  if (!menuId) {
    const det = body(await dd(["item-details", "--store-id", storeId, "--item-id", str(found[0]?.["id"]) ?? ""]));
    menuId = str(det["menu_id"]);
  }
  if (!menuId) throw new DdError("DoorDash didn't return a menu for this store.", "bad_response", 6);

  // One open cart per store, and add-items APPENDS. Clear carts we made earlier;
  // never touch a cart the user started themselves.
  const carts = arr(body(await dd(["cart", "list", "--store-id", storeId]))["carts"]);
  for (const c of carts) {
    const uuid = str(c["cart_uuid"]);
    if (!uuid) continue;
    if (ownCarts.includes(uuid)) await dd(["cart", "delete", "--cart-uuid", uuid]);
    else throw new DdError(`You already have an open DoorDash cart at ${storeName}. Check out or delete it in the DoorDash app, then try again.`, "tool", 7);
  }

  // Cost saver: when the price check found a cheaper product at this store, buy that instead.
  const swaps: string[] = [];
  const lines = found.map((f, i) => {
    const alt = cheaperStore === storeId ? cheaper[norm(wanted[i]?.name ?? "")] : undefined;
    const price = toCents(f["price"]);
    if (alt?.swappedFrom && price !== undefined && alt.cents < price && alt.itemId !== str(f["id"])) {
      swaps.push(`${alt.name} instead of ${str(f["name"])} (saves ${((price - alt.cents) / 100).toFixed(2)} each)`);
      f = { ...f, id: alt.itemId, name: alt.name, price: `$${(alt.cents / 100).toFixed(2)}` };
      found[i] = f;
    }
    return { item_id: str(f["id"]) ?? "", item_name: str(f["name"]) ?? "", quantity: Number(f["quantity"] ?? 1) };
  });
  const added = body(await dd(["cart", "add-items", "--store-id", storeId, "--menu-id", menuId, "--items-json", JSON.stringify(lines)]));
  const cartUuid = str(added["cart_uuid"]);
  if (!cartUuid) throw new DdError(str(added["message"]) ?? "DoorDash couldn't create the cart.", "tool", 7);

  const notes: string[] = swaps.map((x) => `Cheaper pick: ${x}`);
  const msg = str(list["message"]);
  if (msg) notes.push(msg);
  for (const e of arr(added["item_errors"])) notes.push(`${str(e["item_name"]) ?? "An item"}: ${str(e["error_message"]) ?? "couldn't be added"}`);
  const failed = new Set(arr(added["item_errors"]).map((e) => str(e["item_id"])));

  const matched: MatchedItem[] = found
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => !failed.has(str(f["id"])))
    .map(({ f, i }) => ({
      requested: wanted[i]?.name ?? "",
      name: str(f["name"]) ?? "",
      quantity: Number(f["quantity"] ?? 1),
      ...(str(f["price"]) ? { price: str(f["price"]) as string } : {}),
      ...(str(f["original_price"]) && str(f["original_price"]) !== str(f["price"]) ? { originalPrice: str(f["original_price"]) as string } : {}),
    }));
  if (storeIdPref && storeId !== storeIdPref) notes.unshift(`DoorDash used ${storeName} because ${pref || "your chosen store"} wasn't available.`);
  return { storeId, storeName, cartUuid, menuId, matched, notes };
}

/** Current cart contents (`cart show`; no prices beyond per-line price). */
export async function showCart(cartUuid: string): Promise<CartLine[]> {
  const r = body(await dd(["cart", "show", "--cart-uuid", cartUuid]));
  return arr(obj(r["cart"])["items"] ?? r["items"]).flatMap((e) => {
    const lineId = str(e["id"]); const itemId = str(e["item_id"]);
    if (!lineId || !itemId) return [];
    // Sale price first, then the regular price; the higher "was" price is kept for the strikethrough.
    const price = priceOf(e, "discounted_price", "sale_price", "promo_price", "display_price", "price", "unit_price_monetary_fields", "price_monetary_fields");
    const orig = priceOf(e, "original_price", "strikethrough_price", "strikethrough_price_monetary_fields", "base_price", "regular_price");
    const originalPrice = orig && price && toCents(orig)! > toCents(price)! ? orig : undefined;
    const unit = e["purchase_type"] === "PURCHASE_TYPE_MEASUREMENT" ? str(e["measurement_unit"]) : undefined;
    return [{ lineId, itemId, name: str(e["name"]) ?? "Item", quantity: Number(e["quantity"] ?? 1), ...(price ? { price } : {}), ...(originalPrice ? { originalPrice } : {}), ...(unit ? { unit } : {}) }];
  });
}

/** Appends to the cart (quantities sum into an existing line). Returns per-item error messages. */
export async function addToCart(storeId: string, menuId: string, cartUuid: string, items: { itemId: string; name: string; quantity: number }[]): Promise<string[]> {
  const lines = items.map((i) => ({ item_id: i.itemId, item_name: i.name, quantity: i.quantity }));
  const r = body(await dd(["cart", "add-items", "--store-id", storeId, "--menu-id", menuId, "--cart-uuid", cartUuid, "--items-json", JSON.stringify(lines)]));
  const errs = arr(r["item_errors"]).map((e) => {
    const req = arr(e["required_options"]).map((o) => str(o["name"])).filter(Boolean);
    return `${str(e["item_name"]) ?? "An item"}: ${req.length ? `needs a choice of ${req.join(", ")} (pick it in the DoorDash app)` : str(e["error_message"]) ?? "couldn't be added"}`;
  });
  if (r["success"] === false && errs.length === 0) throw new DdError(str(r["message"]) ?? "DoorDash couldn't update the cart.", "tool", 7);
  return errs;
}

export async function removeCartLine(cartUuid: string, lineId: string): Promise<void> {
  await dd(["cart", "remove-item", "--cart-uuid", cartUuid, "--cart-item-id", lineId]);
}

export async function deleteCart(cartUuid: string): Promise<void> {
  await dd(["cart", "delete", "--cart-uuid", cartUuid]);
}

const pick = (e: Json, ...keys: string[]) => { for (const k of keys) { const v = e[k]; const s = str(v) ?? money(v); if (s?.trim()) return s.trim(); } return undefined; };
const https = (v: unknown) => { const s = str(v) ?? str(obj(v)["url"]); return s?.startsWith("https://") ? s : undefined; };

/** Turns any DoorDash price shape ("$3.99", 3.99, 399 cents, {display_string}, {unit_amount}) into "$3.99". */
function priceText(v: unknown, key = ""): string | undefined {
  if (typeof v === "string") { const t = v.trim(); if (!t) return undefined; if (/^\$/.test(t)) return t; const n = Number(t); return Number.isFinite(n) && n > 0 ? priceText(n, key) : /\d/.test(t) ? t : undefined; }
  if (typeof v === "number") { if (!(v > 0)) return undefined; const cents = /cents|amount/i.test(key) || (Number.isInteger(v) && v >= 100); return `$${(cents ? v / 100 : v).toFixed(2)}`; }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Json;
    return priceText(o["display_string"], "") ?? priceText(o["unit_amount"], "unit_amount") ?? priceText(o["amount"], "amount") ?? priceText(o["value"], key);
  }
  return undefined;
}
function priceOf(e: Json, ...keys: string[]) { for (const k of keys) { const s = priceText(e[k], k); if (s) return s; } return undefined; }
/** Last resort: any field whose name mentions price (not unit/original/strikethrough), one level deep. */
function scanPrice(e: Json): string | undefined {
  const ok = (k: string) => /price/i.test(k) && !/unit|per|original|strike|base|regular/i.test(k);
  for (const [k, v] of Object.entries(e)) if (ok(k)) { const s = priceText(v, k); if (s) return s; }
  for (const v of Object.values(e)) if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, w] of Object.entries(v as Json)) if (ok(k)) { const s = priceText(w, k); if (s) return s; }
  return undefined;
}

/** Reads whatever product fields DoorDash sent; field names vary, so try the known spellings. */
function parseItem(e: Json): StoreItem | undefined {
  const itemId = str(e["item_id"] ?? e["id"]);
  if (!itemId) return undefined;
  const price = priceOf(e, "price", "display_price", "price_display", "price_monetary_fields", "unit_price_monetary_fields", "price_cents", "unit_amount", "current_price", "sale_price", "item_price")
    ?? scanPrice(e);
  const original = priceOf(e, "original_price", "strikethrough_price", "strikethrough_price_monetary_fields", "base_price", "regular_price");
  const image = https(e["image_url"] ?? e["img_url"] ?? e["image"] ?? e["photo_url"] ?? arr(e["images"])[0]);
  const stock = e["in_stock"] ?? e["is_available"] ?? e["available"];
  const raw: Record<string, string | boolean | undefined> = {
    price, originalPrice: original && (!price || (toCents(original) ?? 0) > (toCents(price) ?? 0)) ? original : undefined,
    discount: pick(e, "discount_text", "promo_text", "badge_text"),
    brand: pick(e, "brand", "brand_name"),
    size: pick(e, "size", "display_size", "unit_size", "package_size", "display_unit"),
    unitPrice: pick(e, "unit_price", "price_per_unit", "display_unit_price", "price_per_unit_display"),
    image, description: pick(e, "description", "item_description"),
    outOfStock: stock === false || e["out_of_stock"] === true ? true : undefined,
    rating: pick(e, "rating", "average_rating"),
    soldByWeight: e["purchase_type"] === "PURCHASE_TYPE_MEASUREMENT" || e["sold_by_weight"] === true ? true : undefined,
  };
  const it = { itemId, name: pick(e, "name", "item_name") ?? "Item", ...Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined)) } as StoreItem;
  return it;
}

/** Searches a store's catalog (`find-items`). */
export async function findItems(storeId: string, query: string): Promise<StoreItem[]> {
  const r = body(await dd(["find-items", "--store-id", storeId, "--query", query]));
  const res = r["results"];
  const list = Array.isArray(res) ? arr(res) : Object.values(obj(res)).flatMap((v) => arr(v));
  const seen = new Set<string>();
  return list.flatMap((e) => {
    const it = parseItem(e);
    if (!it || seen.has(it.itemId)) return [];
    seen.add(it.itemId);
    return [it];
  }).slice(0, 30);
}

/** Full product info (`item-details`): description, photos, required choices, menu id. */
export async function itemDetails(storeId: string, itemId: string): Promise<ItemDetails & { menuId?: string }> {
  const r = body(await dd(["item-details", "--store-id", storeId, "--item-id", itemId]));
  const e = { ...r, ...obj(r["result"]), ...obj(r["item"]) };
  if (!priceOf(e, "price") && !scanPrice(e)) console.warn("[item-details] no price field; keys:", Object.keys(e).join(","));
  const base = parseItem(e) ?? { itemId, name: "Item" };
  const images = [...new Set([base.image, ...arr(e["images"]).map(https), ...(Array.isArray(e["image_urls"]) ? (e["image_urls"] as unknown[]).map(https) : [])].filter((x): x is string => !!x))];
  const options = arr(e["options"] ?? e["option_lists"] ?? e["extras"]).flatMap((o) => (o["required"] === true || Number(o["min_num_options"] ?? 0) > 0 ? [str(o["name"]) ?? "an option"] : []));
  const known = new Set(["brand", "brand_name", "size", "display_size", "unit_size", "package_size", "display_unit", "unit_price", "price_per_unit", "display_unit_price", "original_price", "strikethrough_price", "discount_text", "in_stock", "is_available", "image_urls", "menu_id", "item_id", "id", "name", "item_name", "price", "description", "image_url", "images", "menu_id", "options", "option_lists", "extras", "success", "result", "item", "store_id"]);
  const extra = Object.entries(e).flatMap(([k, v]) => {
    if (known.has(k)) return [];
    const s = typeof v === "string" || typeof v === "number" ? String(v) : typeof v === "boolean" ? (v ? "Yes" : "No") : undefined;
    return s && s.length < 120 && !s.startsWith("http") ? [{ label: k.replace(/_/g, " "), value: s }] : [];
  }).slice(0, 12);
  const menuId = str(e["menu_id"]);
  return { ...base, images, options, extra, ...(menuId ? { menuId } : {}) };
}

/** Starts a cart at a store with one item. Refuses when the user has their own cart open there. */
export async function startCart(storeId: string, item: { itemId: string; name: string; quantity: number }, ownCarts: string[]): Promise<{ cartUuid: string; menuId: string; errors: string[] }> {
  const det = await itemDetails(storeId, item.itemId);
  if (!det.menuId) throw new DdError("DoorDash didn't return a menu for this store.", "bad_response", 6);
  for (const c of arr(body(await dd(["cart", "list", "--store-id", storeId]))["carts"])) {
    const uuid = str(c["cart_uuid"]);
    if (!uuid) continue;
    if (ownCarts.includes(uuid)) await dd(["cart", "delete", "--cart-uuid", uuid]);
    else throw new DdError("You already have an open DoorDash cart at this store. Check out or delete it in the DoorDash app, then try again.", "tool", 7);
  }
  const r = body(await dd(["cart", "add-items", "--store-id", storeId, "--menu-id", det.menuId, "--items-json", JSON.stringify([{ item_id: item.itemId, item_name: item.name, quantity: item.quantity }])]));
  const cartUuid = str(r["cart_uuid"]);
  const errors = arr(r["item_errors"]).map((x) => `${str(x["item_name"]) ?? item.name}: ${str(x["error_message"]) ?? "couldn't be added"}`);
  if (!cartUuid) throw new DdError(errors[0] ?? str(r["message"]) ?? "DoorDash couldn't create the cart.", "tool", 7);
  return { cartUuid, menuId: det.menuId, errors };
}

// ---- Price check: what each ingredient costs at the store this week ----

export type PriceCheck = { storeId: string; storeName: string; items: Record<string, PriceInfo> };

/**
 * Prices ingredient names with build-grocery-list (DoorDash's pick, with sale prices),
 * then find-items for a cheaper product of the same kind. Runs in batches.
 */
export async function priceIngredients(names: string[], storeIdPref: string, storePref: string, onProgress: (msg: string) => Promise<void>): Promise<PriceCheck> {
  const items: Record<string, PriceInfo> = {};
  let storeId = storeIdPref, storeName = "";
  const BATCH = 25;
  for (let i = 0; i < names.length; i += BATCH) {
    const chunk = names.slice(i, i + BATCH);
    await onProgress(`Checking prices ${Math.min(i + BATCH, names.length)} of ${names.length}`);
    const args = ["build-grocery-list", "--items-json", JSON.stringify(chunk.map((name) => ({ name, quantity: 1 })))];
    if (storeId) args.push("--store-id", storeId);
    else if (storePref.trim() && storePref.trim().toLowerCase() !== "grocery") args.push("--desired-mx-name", storePref.trim());
    const r = body(await dd(args));
    const found = arr(r["items"]);
    storeName ||= str(r["store_name"]) ?? "";
    storeId ||= str(found[0]?.["store_id"]) ?? "";
    found.forEach((f, j) => {
      const key = norm(chunk[j] ?? "");
      const cents = toCents(f["price"]); const id = str(f["id"]);
      if (!key || cents === undefined || !id) return;
      const orig = toCents(f["original_price"]);
      const text = str(f["discount_text"]) ?? str(f["discount"]);
      items[key] = { itemId: id, name: str(f["name"]) ?? chunk[j] ?? "", cents, ...(orig && orig > cents ? { originalCents: orig } : {}), ...(text ? { discountText: text } : {}) };
    });
  }
  if (!storeId) return { storeId, storeName, items };
  // Cheaper alternatives: one find-items call resolves many queries.
  const keys = Object.keys(items);
  for (let i = 0; i < keys.length; i += BATCH) {
    const chunk = keys.slice(i, i + BATCH);
    await onProgress(`Looking for cheaper picks ${Math.min(i + BATCH, keys.length)} of ${keys.length}`);
    let r: Json;
    try { r = body(await dd(["find-items", "--store-id", storeId, ...chunk.flatMap((k) => ["--query", k])])); } catch { continue; }
    const res = obj(r["results"]);
    for (const k of chunk) {
      const cur = items[k]!;
      const word = k.split(" ").pop() ?? k;
      const options = arr(res[k] ?? res[Object.keys(res).find((q) => norm(q) === k) ?? ""]).slice(0, 6).flatMap((e) => {
        const id = str(e["item_id"] ?? e["id"]); const cents = toCents(e["price"]) ?? toCents(str(obj(e["price"])["display_string"]));
        const name = str(e["name"] ?? e["item_name"]) ?? "";
        return id && cents !== undefined && norm(name).includes(word) ? [{ id, cents, name, orig: toCents(e["original_price"]) }] : [];
      });
      const best = options.sort((a, b) => a.cents - b.cents)[0];
      if (best && best.cents < cur.cents && best.id !== cur.itemId) {
        items[k] = { itemId: best.id, name: best.name, cents: best.cents, swappedFrom: cur.name, ...(best.orig && best.orig > best.cents ? { originalCents: best.orig } : {}) };
      }
    }
  }
  return { storeId, storeName, items };
}

// ---- Promotions (promo list / apply / remove) ----

export async function listPromos(storeId: string): Promise<Promo[]> {
  const r = body(await dd(["promo", "list", "--store-id", storeId]));
  return arr(r["promotions"]).flatMap((p) => {
    const code = str(p["code"]);
    if (!code) return [];
    const o: Promo = { code };
    const set = (k: keyof Promo, v: unknown) => { const x = str(v); if (x) o[k] = x; };
    set("campaignId", p["campaign_id"]); set("adGroupId", p["ad_group_id"]); set("adId", p["ad_id"]);
    set("title", p["title"]); set("description", p["description"]);
    return [o];
  });
}

const promoFlags = (p: Promo) => ["--promo-code", p.code, ...(p.campaignId ? ["--campaign-id", p.campaignId] : []), ...(p.adGroupId ? ["--ad-group-id", p.adGroupId] : []), ...(p.adId ? ["--ad-id", p.adId] : [])];

/** Applies a promo. Returns the discount in cents, or throws DoorDash's reason. */
export async function applyPromo(cartUuid: string, p: Promo): Promise<number> {
  const r = body(await dd(["promo", "apply", "--cart-uuid", cartUuid, ...promoFlags(p)]));
  if (r["success"] === false) {
    const sub = typeof r["subtotal_cents"] === "number" ? ` (cart subtotal $${((r["subtotal_cents"] as number) / 100).toFixed(2)}; check the promo's minimum)` : "";
    throw new DdError(`${str(r["message"]) ?? "DoorDash didn't accept this promo."}${sub}`, "tool", 7);
  }
  return typeof r["discount_cents"] === "number" ? (r["discount_cents"] as number) : 0;
}

export async function removePromo(cartUuid: string, p: Promo): Promise<void> {
  await dd(["promo", "remove", "--cart-uuid", cartUuid, ...promoFlags(p)]);
}

export type Preview = {
  total: string;
  breakdown: { label: string; amount: string }[];
  items: QuotedItem[];
  delivery: Delivery;
  address?: string;
  cardName?: string;
  cardId?: string;
  suggestedTipCents?: number;
  tipOptions: TipOption[];
  pinRequired: boolean;
  dashpass: boolean;
  credits?: string;
  promos: string[];
  fulfillment?: string;
};

export type PreviewOpts = { cardId?: string; scheduledTime?: string; priority?: boolean; noCredits?: boolean };

/** Flags shared by preview and submit; submit must get the SAME values (see `order submit --help`). */
function orderFlags(o: PreviewOpts): string[] {
  const f: string[] = [];
  if (o.scheduledTime) f.push("--scheduled-time", o.scheduledTime);
  else if (o.priority) f.push("--priority"); // Priority is ASAP-only
  if (o.noCredits) f.push("--no-apply-credits");
  if (o.cardId && !o.scheduledTime) f.push("--card-id", o.cardId); // --card-id is ASAP-only
  return f;
}

const money = (v: unknown) => str(obj(v)["display_string"]);

export async function previewOrder(cartUuid: string, opts: PreviewOpts = {}): Promise<Preview> {
  const r = body(await dd(["order", "preview", "--cart-uuid", cartUuid, ...orderFlags(opts)]));
  if (r["success"] === false) throw new DdError(str(r["message"]) ?? "DoorDash couldn't price this cart.", "tool", 7);
  const quote = obj(r["quote"]);
  const total = money(quote["net_total_before_tip"]) ?? "see DoorDash";
  const breakdown = arr(quote["line_items"]).map((l) => ({ label: str(l["label"]) ?? "", amount: money(l["final_money"]) ?? "" }));

  const cart = obj(quote["store_order_cart"]);
  const items: QuotedItem[] = arr(cart["orders"]).flatMap((o) => arr(o["order_items"])).map((e) => {
    const unitPrice = money(e["unit_price_monetary_fields"]);
    return { name: str(obj(e["item"])["name"]) ?? str(e["name"]) ?? "Item", quantity: Number(e["quantity"] ?? 1), ...(unitPrice ? { unitPrice } : {}) };
  });

  const da = obj(quote["delivery_availability"]);
  const slots: DeliverySlot[] = arr(da["available_days"]).flatMap((day) => {
    const t = obj(day["day_timestamp"]);
    const dayKey = [t["year"], t["month"], t["day"]].map((n) => String(n ?? "").padStart(2, "0")).join("-");
    return arr(day["time_windows"]).flatMap((w) => {
      const iso = str(w["midpoint_timestamp"]) ?? str(w["range_min"]);
      if (!iso) return [];
      const start = str(w["range_min"]);
      const end = str(w["range_max"]);
      return [{ day: dayKey, label: str(w["display_string"]) ?? iso, iso, ...(start ? { start } : {}), ...(end ? { end } : {}) }];
    });
  });
  const prio = arr(da["delivery_options"]).find((d) => d["delivery_option_type"] === "PRIORITY");
  const asapEta = str(da["asap_minutes_range_string"]);
  const prioMsg = prio ? str(prio["option_quote_message"]) : undefined;
  const delivery: Delivery = {
    asapAvailable: da["asap_available"] !== false,
    ...(asapEta ? { asapEta } : {}),
    scheduledAvailable: da["scheduled_delivery_available"] === true,
    slots,
    ...(prio ? { priority: { title: str(prio["option_title"]) ?? "Priority delivery", ...(prioMsg ? { message: prioMsg } : {}) } } : {}),
    inRegion: da["is_within_delivery_region"] !== false,
  };

  const tipGroup = arr(quote["tips_suggestion_details"])[0];
  const tipOptions: TipOption[] = [];
  let suggestedTipCents: number | undefined;
  if (tipGroup) {
    const vals = arr(tipGroup["percentage_to_amount_monetary_values"]);
    const pcts = Array.isArray(tipGroup["percentage_values"]) ? (tipGroup["percentage_values"] as unknown[]) : [];
    vals.forEach((v, i) => {
      if (typeof v["unit_amount"] !== "number") return;
      const pct = pcts[i];
      tipOptions.push({ cents: v["unit_amount"], ...(typeof pct === "number" ? { percent: pct } : {}) });
    });
    const idx = Number(tipGroup["default_index"]);
    const def = vals[idx];
    if (def && typeof def["unit_amount"] === "number") suggestedTipCents = def["unit_amount"];
  }

  const creditAmt = obj(obj(quote["credit_details"])["total_credits_applied"]);
  const credits = typeof creditAmt["unit_amount"] === "number" && creditAmt["unit_amount"] > 0 ? str(creditAmt["display_string"]) : undefined;
  const promos = [
    ...arr(quote["promotions"]).map((p) => str(p["title"])),
    ...arr(quote["discount_banner_details"]).map((p) => str(p["discount_details_message"])),
  ].filter((x): x is string => !!x);

  const pm = obj(r["payment_method"]);
  const address = str(obj(quote["delivery_address"])["printable_address"]);
  const cardName = str(pm["display_name"]);
  const cardId = str(pm["card_id"]);
  const fulfillment = str(cart["fulfillment_type"]);
  return {
    total, breakdown, items, delivery, tipOptions, promos: [...new Set(promos)],
    pinRequired: arr(quote["dropoff_options"]).some((d) => d["proof_of_delivery_type"] === "PIN_CODE"),
    dashpass: quote["is_dashpass_applied"] === true,
    ...(credits ? { credits } : {}),
    ...(address ? { address } : {}),
    ...(cardName ? { cardName } : {}),
    ...(cardId ? { cardId } : {}),
    ...(fulfillment ? { fulfillment } : {}),
    ...(suggestedTipCents !== undefined ? { suggestedTipCents } : {}),
  };
}

export type Card = { id: string; name: string; isDefault: boolean };
export type Address = { id: string; label: string; isDefault: boolean };

export async function listCards(): Promise<Card[]> {
  const r = body(await dd(["payment-method", "list"]));
  const list = arr(r["payment_methods"] ?? r["cards"] ?? r["methods"] ?? obj(r["payment"])["payment_methods"]);
  return list.flatMap((raw) => {
    const c = { ...raw, ...obj(raw["card"]) };
    const id = str(c["card_id"] ?? c["payment_method_id"] ?? c["id"] ?? c["uuid"]);
    const brand = str(c["brand"] ?? c["type"] ?? c["card_type"]);
    const last4 = str(c["last4"] ?? c["last_four"]);
    const name = str(c["display_name"]) ?? (brand || last4 ? `${brand ?? "Card"}${last4 ? ` ending in ${last4}` : ""}` : "Card");
    return id ? [{ id, name, isDefault: c["is_default"] === true || c["is_selected"] === true || c["default"] === true }] : [];
  });
}

/** Default card name, for when the preview names none (see `order submit --help`). */
export async function defaultCardName(): Promise<string | undefined> {
  return (await listCards()).find((c) => c.isDefault)?.name;
}

export async function setDefaultCard(cardId: string): Promise<void> {
  await dd(["payment-method", "set", "--card-id", cardId]);
}

export async function listAddresses(): Promise<Address[]> {
  const r = body(await dd(["address", "list"]));
  return arr(r["addresses"] ?? r["consumer_addresses"]).flatMap((a) => {
    const id = str(a["address_id"] ?? a["id"]);
    const label = str(a["printable_address"]) ?? str(a["formatted_address"]) ?? str(a["street"]) ?? str(a["label"]);
    return id && label ? [{ id, label, isDefault: a["is_default"] === true || a["is_selected"] === true }] : [];
  });
}

export type NearbyStore = { id: string; name: string; miles?: number; eta?: string };

/** Grocery stores near the DoorDash default address (find-nearby-stores, 16-mile radius). */
export async function nearbyStores(): Promise<NearbyStore[]> {
  const r = body(await dd(["find-nearby-stores", "--vertical", "grocery", "--max", "25"]));
  return arr(r["stores"]).flatMap((s) => {
    const id = str(s["store_id"]); const name = str(s["name"]);
    const m = Number(s["distance_meters"]);
    const eta = str(s["delivery_time"]);
    return id && name ? [{ id, name, ...(Number.isFinite(m) && m > 0 ? { miles: Math.round((m / 1609) * 10) / 10 } : {}), ...(eta ? { eta } : {}) }] : [];
  }).sort((a, b) => (a.miles ?? 99) - (b.miles ?? 99));
}

export async function setDefaultAddress(addressId: string): Promise<void> {
  await dd(["address", "set", "--address-id", addressId]);
}

/** Places the order. Charges a real card. Returns DoorDash's order_uuid. */
export async function submitOrder(cartUuid: string, tipCents: number, opts: PreviewOpts = {}): Promise<string> {
  const args = ["order", "submit", "--cart-uuid", cartUuid, "--tip-cents", String(tipCents), "--yes", ...orderFlags(opts)];
  const r = body(await dd(args));
  const t = str(r["error_type"]);
  if (r["success"] === false && t) throw new DdError(FRIENDLY[t] ?? cleanToolMessage(str(r["error_message"]) ?? t), t, 7);
  const reason = str(r["error_reason"]);
  if (reason) throw new DdError(reason === "AGENTIC_RESTRICTED_ITEM_NOT_ALLOWED" ? "This cart has age-restricted items, so it has to be finished in the DoorDash app." : reason, "tool", 7);
  const uuid = str(r["order_uuid"]);
  if (!uuid) throw new DdError(str(r["message"]) ?? "DoorDash didn't confirm the order.", "bad_response", 6);
  return uuid;
}

export type StatusResult = { status: string; tracking: Tracking };

export async function orderStatus(orderUuid: string): Promise<StatusResult> {
  const r = body(await dd(["order", "status", "--order-uuid", orderUuid]));
  const o = { ...r, ...obj(r["order"]) };
  const pick = (k: string) => str(o[k]);
  const t: Tracking = { checkedAt: new Date().toISOString() };
  const set = (key: keyof Omit<Tracking, "checkedAt">, v: string | undefined) => { if (v) t[key] = v; };
  set("quotedAt", pick("quoted_delivery_time") ?? pick("estimated_delivery_time"));
  set("windowStart", pick("delivery_window_start"));
  set("windowEnd", pick("delivery_window_end"));
  set("deliveredAt", pick("actual_delivery_time") ?? pick("fulfilled_at"));
  set("message", pick("status_message"));
  set("lateReason", pick("late_reason"));
  set("cancellationReason", pick("cancellation_reason"));
  return { status: pick("status") ?? "", tracking: t };
}

/** What was actually delivered (substitutions, shorts), from `order receipt`. */
export async function orderReceipt(orderUuid: string): Promise<ReceiptLine[]> {
  const r = body(await dd(["order", "receipt", "--order-uuid", orderUuid]));
  const list = arr(r["items"] ?? r["order_items"] ?? obj(r["receipt"])["items"] ?? r["order_item_line_details"]);
  return list.map((e) => {
    const qi = obj(e["item_quantity_info"]);
    const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : undefined);
    const requested = num(e["requested_quantity"] ?? qi["requested_quantity"] ?? e["quantity"]);
    const fulfilled = num(e["fulfilled_quantity"] ?? qi["fulfilled_quantity"]);
    const price = money(e["total_price"]) ?? str(e["price"]);
    return {
      name: str(e["name"]) ?? str(obj(e["item"])["name"]) ?? "Item",
      ...(requested !== undefined ? { requested } : {}),
      ...(fulfilled !== undefined ? { fulfilled } : {}),
      ...(price ? { price } : {}),
    };
  });
}

export async function checkoutUrl(cartUuid: string): Promise<string | undefined> {
  return str(body(await dd(["order", "checkout-url", "--cart-uuid", cartUuid]))["checkout_url"]);
}

export async function authStatus(): Promise<{ ok: boolean; expiresAt?: string; message?: string }> {
  if (await isMock()) return { ok: true, message: "Test mode" };
  try {
    const r = body(await exec(["auth", "status"], false));
    const expiresAt = str(r["expires_at"]);
    return { ok: true, ...(expiresAt ? { expiresAt } : {}) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

// ---- test-mode fixtures, shaped like the documented responses ----
const mockStatus = new Map<string, number>();
const mockStart = new Map<string, number>();
const mockCarts = new Map<string, { id: string; item_id: string; name: string; quantity: number; price: string }[]>();
let mockLineSeq = 0;
const mockPromos = new Set<string>();
const mockPrice = (key: string) => `$${(1.99 + ([...key].reduce((a, c) => a + c.charCodeAt(0), 0) % 60) / 10).toFixed(2)}`;
const mockDefaults = { card: "pmf_mock", address: "a1" };
const MOCK_STORES = [
  { store_id: "1001", name: "Mock Fresh Market", distance_meters: 1300, delivery_time: "25-35 min" },
  { store_id: "1002", name: "Safeway", distance_meters: 3100, delivery_time: "35-45 min" },
  { store_id: "1003", name: "Whole Foods Market", distance_meters: 5600, delivery_time: "40-55 min" },
];
function mock(args: string[]): Json {
  const cmd = args.slice(0, 2).join(" ");
  const flag = (f: string) => args[args.indexOf(f) + 1] ?? "";
  if (args[0] === "build-grocery-list") {
    const items = JSON.parse(flag("--items-json")) as { name: string; quantity: number }[];
    const mockStore = MOCK_STORES.find((s) => args.includes("--store-id") && s.store_id === flag("--store-id")) ?? MOCK_STORES[0]!;
    return {
      store_name: mockStore.name, menu_id: "m-1", message: null, available_stores: MOCK_STORES,
      items: items.map((it) => {
        const id = `it-${it.name.toLowerCase().replace(/\W+/g, "-")}`;
        const price = mockPrice(id); const sale = id.length % 4 === 0;
        return { id, name: it.name.replace(/\b\w/g, (c) => c.toUpperCase()), quantity: it.quantity, price, store_id: mockStore.store_id, ...(sale ? { original_price: `$${(Number(price.slice(1)) + 1).toFixed(2)}`, discount_text: "$1.00 off" } : {}) };
      }),
    };
  }
  if (args[0] === "find-nearby-stores") return { success: true, stores: MOCK_STORES };
  if (cmd === "cart list") return { carts: [] };
  if (cmd === "cart delete") { mockCarts.delete(flag("--cart-uuid")); return { success: true }; }
  if (cmd === "cart add-items") {
    const uuid = flag("--cart-uuid") || `mock-cart-${Date.now().toString(36)}`;
    const cart = mockCarts.get(uuid) ?? [];
    for (const it of JSON.parse(flag("--items-json")) as { item_id: string; item_name: string; quantity: number }[]) {
      const line = cart.find((l) => l.item_id === it.item_id);
      if (line) line.quantity += it.quantity;
      else cart.push({ id: `line-${++mockLineSeq}`, item_id: it.item_id, name: it.item_name, quantity: it.quantity, price: mockPrice(it.item_id) });
    }
    mockCarts.set(uuid, cart);
    return { success: true, cart_uuid: uuid, cart: { items: cart }, item_errors: [] };
  }
  if (cmd === "cart show") return { cart: { id: flag("--cart-uuid"), items: mockCarts.get(flag("--cart-uuid")) ?? [] } };
  if (cmd === "cart remove-item") {
    const uuid = flag("--cart-uuid");
    mockCarts.set(uuid, (mockCarts.get(uuid) ?? []).filter((l) => l.id !== flag("--cart-item-id")));
    return { success: true, cart: { items: mockCarts.get(uuid) } };
  }
  if (args[0] === "find-items") {
    const qs = args.flatMap((a, i) => (a === "--query" ? [args[i + 1] ?? ""] : []));
    if (qs.length > 1) return { success: true, results: Object.fromEntries(qs.map((q) => [q, [{ item_id: `sb-${q.replace(/\W+/g, "-")}`, name: `Store Brand ${q}`, price: q.length % 3 === 0 ? "$0.99" : "$9.99" }]])) };
    const q = flag("--query");
    const base = q.replace(/\b\w/g, (c) => c.toUpperCase());
    const brands = ["Kroger", "Simple Truth Organic", "Private Selection"];
    const sizes = ["16 oz", "12 oz", "32 oz"];
    return { success: true, results: { [q]: [`${base}`, `Organic ${base}`, `${base} Family Size`].map((name, i) => {
      const price = mockPrice(`f-${i}${q}`);
      const onSale = i === 1;
      return {
        item_id: `f-${q.toLowerCase().replace(/\W+/g, "-")}-${i}`, name: `${brands[i]} ${name}`, brand: brands[i], price,
        ...(onSale ? { original_price: `$${(Number(price.slice(1)) + 1).toFixed(2)}`, discount_text: "Save $1.00" } : {}),
        display_size: sizes[i], price_per_unit: `$${(Number(price.slice(1)) / Number.parseInt(sizes[i] ?? "16")).toFixed(2)}/oz`,
        image_url: `https://www.themealdb.com/images/ingredients/${encodeURIComponent(q.split(" ")[0] ?? q)}-Small.png`,
        in_stock: i !== 2 || q.length % 2 === 0,
      };
    }) } };
  }
  if (args[0] === "item-details") {
    const id = flag("--item-id");
    const q = id.replace(/^f-/, "").replace(/-\d+$/, "").replace(/-/g, " ");
    return { success: true, menu_id: "m-1", item_id: id, name: q.replace(/\b\w/g, (c) => c.toUpperCase()), brand: "Kroger", price: mockPrice(id),
      description: `Test-mode description for ${q}. Real details come from DoorDash.`, image_url: `https://www.themealdb.com/images/ingredients/${encodeURIComponent(q.split(" ")[0] ?? q)}.png`,
      display_size: "16 oz", aisle: "Pantry", country_of_origin: "USA", options: [] };
  }
  if (cmd === "order preview") {
    const sched = args.includes("--scheduled-time");
    const prio = args.includes("--priority");
    const sub = (mockCarts.get(flag("--cart-uuid")) ?? []).reduce((a, l) => a + Number(l.price.slice(1)) * l.quantity, 0);
    const usd = (n: number) => `$${n.toFixed(2)}`;
    const promoOff = mockPromos.has(flag("--cart-uuid")) ? 5 : 0;
    const day = (n: number) => { const d = new Date(Date.now() + n * 864e5); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }; };
    const at = (n: number, h: number) => { const d = new Date(Date.now() + n * 864e5); d.setHours(h, 0, 0, 0); return d; };
    const win = (n: number, h: number) => {
      const a = at(n, h); const b = new Date(a.getTime() + 36e5);
      const f = (x: Date) => x.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      return { display_string: `${f(a)}-${f(b)}`, range_min: a.toISOString(), range_max: b.toISOString(), midpoint_timestamp: new Date(a.getTime() + 18e5).toISOString() };
    };
    return {
      success: true,
      payment_method: sched ? {} : { display_name: "Visa ending in 4242", card_id: flag("--card-id") || "pmf_mock" },
      quote: {
        net_total_before_tip: { display_string: usd(sub + 3.99 + 3.84 + sub * 0.05 + (prio ? 2.99 : 0) - promoOff) },
        line_items: [
          { label: "Subtotal", final_money: { display_string: usd(sub) } },
          { label: "Delivery fee", final_money: { display_string: "$3.99" } },
          ...(prio ? [{ label: "Priority", final_money: { display_string: "$2.99" } }] : []),
          { label: "Service fee", final_money: { display_string: "$3.84" } },
          { label: "Taxes & fees", final_money: { display_string: usd(sub * 0.05) } },
          { label: "DashPass savings", final_money: { display_string: "-$0.00" } },
          ...(promoOff ? [{ label: "Promo FRESH5", final_money: { display_string: "-$5.00" } }] : []),
        ],
        store_order_cart: {
          fulfillment_type: "DELIVERY",
          orders: [{ order_items: (mockCarts.get(flag("--cart-uuid")) ?? []).map((l) => ({ item: { name: l.name }, quantity: l.quantity, unit_price_monetary_fields: { display_string: l.price } })) }],
        },
        delivery_availability: {
          asap_available: true, asap_minutes_range_string: "35-50 min", is_within_delivery_region: true, scheduled_delivery_available: true,
          delivery_options: [{ delivery_option_type: "STANDARD" }, { delivery_option_type: "PRIORITY", option_title: "Priority", option_quote_message: "Faster delivery for $2.99" }],
          available_days: [0, 1].map((n) => ({ day_timestamp: day(n), time_windows: (n === 0 ? [18, 19] : [10, 12, 17]).map((h) => win(n, h)) })),
        },
        is_dashpass_applied: true,
        credit_details: { total_credits_applied: { display_string: "$0.00", unit_amount: 0 } },
        promotions: [],
        dropoff_options: [{ proof_of_delivery_type: "NONE" }],
        delivery_address: { printable_address: "123 Test St (test mode)" },
        is_pre_tippable: true,
        tips_suggestion_details: [{ default_index: 1, percentage_values: [10, 15, 20], percentage_to_amount_monetary_values: [{ unit_amount: 400 }, { unit_amount: 600 }, { unit_amount: 800 }] }],
      },
    };
  }
  if (cmd === "promo list") return { promotions: [{ code: "FRESH5", campaign_id: "c1", ad_group_id: "g1", ad_id: "a1", title: "$5 off $35+", description: "Save $5 on grocery orders of $35 or more (test mode)" }] };
  if (cmd === "promo apply") mockPromos.add(flag("--cart-uuid"));
  if (cmd === "promo remove") mockPromos.delete(flag("--cart-uuid"));
  if (cmd === "promo apply") return { success: true, discount_cents: 500, applied_promotions: [{ code: flag("--promo-code") }] };
  if (cmd === "promo remove") return { success: true, discount_cents: 0, applied_promotions: [] };
  if (cmd === "order submit") return { order_uuid: `mock-order-${Date.now().toString(36)}` };
  if (cmd === "order status") {
    const id = flag("--order-uuid");
    const n = (mockStatus.get(id) ?? 0) + 1;
    mockStatus.set(id, n);
    const steps = ["pending", "placed", "store_confirmed", "dasher_assigned", "dasher_at_store", "picked_up", "dasher_nearby", "completed"];
    const status = steps[Math.min(n - 1, steps.length - 1)] ?? "pending";
    const start = mockStart.get(id) ?? Date.now();
    mockStart.set(id, start);
    return {
      status,
      quoted_delivery_time: new Date(start + 45 * 6e4).toISOString(),
      delivery_window_start: new Date(start + 38 * 6e4).toISOString(),
      delivery_window_end: new Date(start + 52 * 6e4).toISOString(),
      ...(status === "completed" ? { actual_delivery_time: new Date().toISOString() } : {}),
    };
  }
  if (cmd === "order receipt") {
    return { items: [
      { name: "Boneless Chicken Breast", requested_quantity: 2, fulfilled_quantity: 2, total_price: { display_string: "$10.98" } },
      { name: "Jasmine Rice 2 lb", requested_quantity: 1, fulfilled_quantity: 1, total_price: { display_string: "$3.99" } },
      { name: "Lemons", requested_quantity: 2, fulfilled_quantity: 1, total_price: { display_string: "$0.79" } },
    ] };
  }
  if (cmd === "order checkout-url") return { checkout_url: "https://www.doordash.com/" };
  if (cmd === "payment-method list") return { payment_methods: [{ display_name: "Visa ending in 4242", card_id: "pmf_mock", is_default: mockDefaults.card === "pmf_mock" }, { display_name: "Mastercard ending in 8210", card_id: "pmf_mock2", is_default: mockDefaults.card === "pmf_mock2" }] };
  if (cmd === "payment-method set") { mockDefaults.card = flag("--card-id"); return { success: true }; }
  if (cmd === "address list") return { addresses: [{ address_id: "a1", printable_address: "123 Test St (test mode)", is_default: mockDefaults.address === "a1" }, { address_id: "a2", printable_address: "500 Office Park Dr", is_default: mockDefaults.address === "a2" }] };
  if (cmd === "address set") { mockDefaults.address = flag("--address-id"); return { success: true }; }
  return {};
}
