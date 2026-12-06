// Runs the DoorDash CLI (dd-cli v0.2.x) inside the add-on container.
// Flow (from `dd-cli <cmd> --help`): build-grocery-list -> cart list/delete ->
// cart add-items -> order preview -> [user approves + tip] -> order submit --yes -> order status.
// Auth: DD_CLI_ACCESS_TOKEN (from `dd-cli export-token`, lasts ~72h).
// Without a dd-cli binary (e.g. the Lovable preview) it answers with realistic fixtures.
import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { purchaseQuantity, type Ingredient, type MatchedItem } from "./meals";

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
  auth_expired: "Your DoorDash sign-in expired. Run `dd-cli export-token` again and paste the new token in the add-on's Configuration.",
  auth_missing: "DoorDash isn't signed in. Paste a token from `dd-cli export-token` into the add-on's Configuration.",
  auth_forbidden: "DoorDash rejected the sign-in. Make a new token with `dd-cli export-token`.",
  keychain_unavailable: "DoorDash isn't signed in. Paste a token from `dd-cli export-token` into the add-on's Configuration.",
  gated: "Your DoorDash account isn't enabled for the CLI yet (it's waitlist-only).",
  timeout: "DoorDash took too long to answer.",
  unreachable: "Couldn't reach DoorDash. Check the server's internet connection.",
  rate_limited: "DoorDash is rate-limiting requests. Try again in a few minutes.",
};

type Json = Record<string, unknown>;

function exec(args: string[], intent = true): Promise<Json> {
  return new Promise((resolve, reject) => {
    execFile(BIN(), ["--json-output", ...args, ...(intent ? ["--intent", INTENT] : [])], { timeout: 90_000, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const exitCode = typeof err.code === "number" ? err.code : 1;
        let code = "unknown";
        let message = (stderr || stdout || err.message).trim();
        const line = stderr.split("\n").find((l) => l.trim().startsWith("{"));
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

async function dd(args: string[]): Promise<Json> {
  return (await isMock()) ? mock(args) : exec(args);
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
  matched: MatchedItem[];
  notes: string[];
};

/** Resolves the list at a grocery store and puts it in a fresh DoorDash cart. */
export async function buildCart(items: Ingredient[], storePref: string, ownCarts: string[]): Promise<CartResult> {
  const wanted = items.map((i) => ({ name: i.name, quantity: purchaseQuantity(i.qty, i.unit) }));
  const args = ["build-grocery-list", "--items-json", JSON.stringify(wanted)];
  const pref = storePref.trim();
  if (pref && pref.toLowerCase() !== "grocery") args.push("--desired-mx-name", pref);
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

  const lines = found.map((f) => ({ item_id: str(f["id"]) ?? "", item_name: str(f["name"]) ?? "", quantity: Number(f["quantity"] ?? 1) }));
  const added = body(await dd(["cart", "add-items", "--store-id", storeId, "--menu-id", menuId, "--items-json", JSON.stringify(lines)]));
  const cartUuid = str(added["cart_uuid"]);
  if (!cartUuid) throw new DdError(str(added["message"]) ?? "DoorDash couldn't create the cart.", "tool", 7);

  const notes: string[] = [];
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
    }));
  return { storeId, storeName, cartUuid, matched, notes };
}

export type Preview = {
  total: string;
  breakdown: { label: string; amount: string }[];
  address?: string;
  cardName?: string;
  cardId?: string;
  suggestedTipCents?: number;
};

export async function previewOrder(cartUuid: string): Promise<Preview> {
  const r = body(await dd(["order", "preview", "--cart-uuid", cartUuid]));
  const quote = obj(r["quote"]);
  const total = str(obj(quote["net_total_before_tip"])["display_string"]) ?? "see DoorDash";
  const breakdown = arr(quote["line_items"]).map((l) => ({
    label: str(l["label"]) ?? "",
    amount: str(obj(l["final_money"])["display_string"]) ?? "",
  }));
  const tipGroup = arr(quote["tips_suggestion_details"])[0];
  let suggestedTipCents: number | undefined;
  if (tipGroup) {
    const idx = Number(tipGroup["default_index"]);
    const val = arr(tipGroup["percentage_to_amount_monetary_values"])[idx];
    if (val && typeof val["unit_amount"] === "number") suggestedTipCents = val["unit_amount"];
  }
  const pm = obj(r["payment_method"]);
  const address = str(obj(quote["delivery_address"])["printable_address"]);
  const cardName = str(pm["display_name"]);
  const cardId = str(pm["card_id"]);
  return {
    total, breakdown,
    ...(address ? { address } : {}),
    ...(cardName ? { cardName } : {}),
    ...(cardId ? { cardId } : {}),
    ...(suggestedTipCents !== undefined ? { suggestedTipCents } : {}),
  };
}

/** Default card name, for when the preview names none (see `order submit --help`). */
export async function defaultCardName(): Promise<string | undefined> {
  const r = body(await dd(["payment-method", "list"]));
  const list = arr(r["payment_methods"] ?? r["cards"]);
  const def = list.find((c) => c["is_default"] === true);
  return def ? str(def["display_name"]) : undefined;
}

/** Places the order. Charges a real card. Returns DoorDash's order_uuid. */
export async function submitOrder(cartUuid: string, tipCents: number, cardId?: string): Promise<string> {
  const args = ["order", "submit", "--cart-uuid", cartUuid, "--tip-cents", String(tipCents), "--yes"];
  if (cardId) args.push("--card-id", cardId);
  const r = body(await dd(args));
  const reason = str(r["error_reason"]);
  if (reason) throw new DdError(reason === "AGENTIC_RESTRICTED_ITEM_NOT_ALLOWED" ? "This cart has age-restricted items, so it has to be finished in the DoorDash app." : reason, "tool", 7);
  const uuid = str(r["order_uuid"]);
  if (!uuid) throw new DdError(str(r["message"]) ?? "DoorDash didn't confirm the order.", "bad_response", 6);
  return uuid;
}

export async function orderStatus(orderUuid: string): Promise<string> {
  const r = body(await dd(["order", "status", "--order-uuid", orderUuid]));
  return str(r["status"]) ?? str(obj(r["order"])["status"]) ?? "";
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
function mock(args: string[]): Json {
  const cmd = args.slice(0, 2).join(" ");
  const flag = (f: string) => args[args.indexOf(f) + 1] ?? "";
  if (args[0] === "build-grocery-list") {
    const items = JSON.parse(flag("--items-json")) as { name: string; quantity: number }[];
    return {
      store_name: "Mock Fresh Market", menu_id: "m-1", message: null,
      items: items.map((it, i) => ({ id: `it-${i}`, name: it.name.replace(/\b\w/g, (c) => c.toUpperCase()), quantity: it.quantity, price: `$${(2.49 + i * 0.5).toFixed(2)}`, store_id: "1001" })),
    };
  }
  if (cmd === "cart list") return { carts: [] };
  if (cmd === "cart delete") return { success: true };
  if (cmd === "cart add-items") return { success: true, cart_uuid: `mock-cart-${Date.now().toString(36)}`, item_errors: [] };
  if (cmd === "order preview") {
    return {
      payment_method: { display_name: "Visa ending in 4242", card_id: "pmf_mock" },
      quote: {
        net_total_before_tip: { display_string: "$48.17" },
        line_items: [
          { label: "Subtotal", final_money: { display_string: "$38.43" } },
          { label: "Delivery fee", final_money: { display_string: "$3.99" } },
          { label: "Taxes & fees", final_money: { display_string: "$5.75" } },
        ],
        delivery_address: { printable_address: "123 Test St (test mode)" },
        tips_suggestion_details: [{ default_index: 1, percentage_to_amount_monetary_values: [{ unit_amount: 300 }, { unit_amount: 500 }, { unit_amount: 700 }] }],
      },
    };
  }
  if (cmd === "order submit") return { order_uuid: `mock-order-${Date.now().toString(36)}` };
  if (cmd === "order status") {
    const id = flag("--order-uuid");
    const n = (mockStatus.get(id) ?? 0) + 1;
    mockStatus.set(id, n);
    return { status: n < 2 ? "pending" : n < 3 ? "placed" : "dasher_assigned" };
  }
  if (cmd === "order checkout-url") return { checkout_url: "https://www.doordash.com/" };
  if (cmd === "payment-method list") return { payment_methods: [{ display_name: "Visa ending in 4242", is_default: true }] };
  return {};
}
