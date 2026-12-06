import { mapDdStatus, RECIPES, reminderDue, weekStartOf, type AppData, type Order, type Recipe, type Tracking } from "./meals";
import { checkoutUrl, orderReceipt, orderStatus } from "./doordash.server";
import { notify } from "./ha.server";
import { newId, readData, updateData } from "./store.server";

export const allRecipes = (d: AppData): Recipe[] => [...RECIPES, ...d.customRecipes];

export async function patchOrder(id: string, fn: (o: Order, d: AppData) => void): Promise<void> {
  await updateData((d) => {
    const o = d.orders.find((x) => x.id === id);
    if (o) fn(o, d);
  });
}

/** Adds an order's items to the pantry once, when DoorDash confirms it was placed. */
function stockPantry(o: Order, d: AppData) {
  if (o.stocked) return;
  for (const l of o.lines.filter((y) => y.include)) {
    const p = d.pantry.find((q) => q.name.toLowerCase() === l.name.toLowerCase() && q.unit === l.unit);
    if (p) p.qty += l.qty;
    else d.pantry.push({ id: newId(), name: l.name, qty: l.qty, unit: l.unit });
  }
  o.stocked = true;
}

const ACTIVE = new Set(["processing", "placed"]);

/** "5:40 PM" in the server's timezone, for notifications. */
const clock = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : undefined);

/** Best "arrives" phrase for a notification. */
export function etaPhrase(t?: Tracking): string {
  if (!t) return "";
  if (t.windowStart && t.windowEnd) return ` Arrives ${clock(t.windowStart)}–${clock(t.windowEnd)}.`;
  if (t.quotedAt) return ` Arrives around ${clock(t.quotedAt)}.`;
  return "";
}

/** Polls `dd-cli order status` for one order and records the result. */
export async function refreshOrderStatus(id: string): Promise<void> {
  const o = (await readData()).orders.find((x) => x.id === id);
  if (!o?.ddOrderId || !ACTIVE.has(o.status)) return;
  let res: Awaited<ReturnType<typeof orderStatus>>;
  try { res = await orderStatus(o.ddOrderId); } catch (e) {
    await patchOrder(id, (x) => { x.log.push(`Status check failed: ${e instanceof Error ? e.message : String(e)}`); });
    return;
  }
  const dd = res.status;
  const next = mapDdStatus(dd);
  const url = next === "needs_action" && o.cartUuid ? await checkoutUrl(o.cartUuid).catch(() => undefined) : undefined;
  const receipt = next === "completed" ? await orderReceipt(o.ddOrderId).catch(() => undefined) : undefined;
  const { settings } = await readData();
  await patchOrder(id, (x, d) => {
    if (x.ddStatus !== dd) {
      x.log.push(`DoorDash status: ${dd || "unknown"}`);
      (x.history ??= []).push({ status: dd || "unknown", at: res.tracking.checkedAt });
    }
    x.ddStatus = dd;
    x.status = next;
    x.tracking = { ...x.tracking, ...res.tracking };
    if (url) x.checkoutUrl = url;
    if (receipt && receipt.length) x.receipt = receipt;
    if (next === "placed" || next === "completed") stockPantry(x, d);
  });
  if (dd === o.ddStatus) return;
  const store = o.storeName ?? "DoorDash";
  const eta = etaPhrase(res.tracking);
  const svc = settings.notifyService;
  if (next === "placed" && o.status !== "placed") await notify(svc, "Groceries ordered", `${store} confirmed your order.${eta}`);
  else if (dd === "picked_up") await notify(svc, "Groceries on the way", `Your Dasher picked up your ${store} order.${eta}`);
  else if (dd === "dasher_nearby") await notify(svc, "Groceries almost there", "Your Dasher is nearby.");
  if (next === "completed") await notify(svc, "Groceries delivered", `Your ${store} order was delivered. Your pantry is updated.`);
  if (next === "cancelled") await notify(svc, "Grocery order cancelled", res.tracking.cancellationReason ?? `DoorDash cancelled your ${store} order.`);
  if (next === "needs_action") await notify(svc, "Grocery order needs you", "Finish your order in the DoorDash app.");
}

/** Called every few minutes by the add-on: weekly reminder + order status updates. */
export async function reminderTick(now = new Date()): Promise<string> {
  const d = await readData();
  for (const o of d.orders.filter((x) => ACTIVE.has(x.status))) await refreshOrderStatus(o.id);
  const wk = weekStartOf(now);
  if (!reminderDue(now, d.settings, d.weeks[wk])) return "not due";
  await notify(d.settings.notifyService, "Pick this week's meals", "You haven't chosen meals yet. Open Pantry & Plate to pick and order.");
  await updateData((x) => {
    x.weeks[wk] = { selected: x.weeks[wk]?.selected ?? [], remindedAt: now.toISOString() };
  });
  return "sent";
}
