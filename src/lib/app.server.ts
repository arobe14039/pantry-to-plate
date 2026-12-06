import { mapDdStatus, RECIPES, reminderDue, weekStartOf, type AppData, type Order, type Recipe } from "./meals";
import { checkoutUrl, orderStatus } from "./doordash.server";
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

/** Polls `dd-cli order status` for one order and records the result. */
export async function refreshOrderStatus(id: string): Promise<void> {
  const o = (await readData()).orders.find((x) => x.id === id);
  if (!o?.ddOrderId || !ACTIVE.has(o.status)) return;
  let dd: string;
  try { dd = await orderStatus(o.ddOrderId); } catch (e) {
    await patchOrder(id, (x) => { x.log.push(`Status check failed: ${e instanceof Error ? e.message : String(e)}`); });
    return;
  }
  const next = mapDdStatus(dd);
  const url = next === "needs_action" && o.cartUuid ? await checkoutUrl(o.cartUuid).catch(() => undefined) : undefined;
  const { settings } = await readData();
  await patchOrder(id, (x, d) => {
    if (x.ddStatus !== dd) x.log.push(`DoorDash status: ${dd || "unknown"}`);
    x.ddStatus = dd;
    x.status = next;
    if (url) x.checkoutUrl = url;
    if (next === "placed" || next === "completed") stockPantry(x, d);
  });
  if (next !== o.status) {
    if (next === "placed") await notify(settings.notifyService, "Groceries ordered", `${o.storeName ?? "DoorDash"} confirmed your order.`);
    if (next === "needs_action") await notify(settings.notifyService, "Grocery order needs you", "Finish your order in the DoorDash app.");
  }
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
