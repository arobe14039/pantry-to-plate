import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { weekStartOf, type Order } from "./meals";
import { allRecipes, patchOrder, refreshOrderStatus } from "./app.server";
import { authStatus, buildCart, checkoutUrl, DdError, defaultCardName, isMock, previewOrder, submitOrder as ddSubmit } from "./doordash.server";
import { notify } from "./ha.server";
import { newId, readData, updateData } from "./store.server";

export const getState = createServerFn({ method: "GET" }).handler(async () => {
  const d = await readData();
  const week = weekStartOf(new Date());
  return {
    settings: d.settings,
    pantry: d.pantry,
    orders: [...d.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30),
    recipes: allRecipes(d),
    week,
    selected: d.weeks[week]?.selected ?? [],
    mock: await isMock(),
  };
});

export const toggleMeal = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ recipeId: z.string() }).parse(d))
  .handler(({ data }) =>
    updateData((d) => {
      const wk = weekStartOf(new Date());
      const w = (d.weeks[wk] ??= { selected: [] });
      w.selected = w.selected.includes(data.recipeId)
        ? w.selected.filter((x) => x !== data.recipeId)
        : [...w.selected, data.recipeId];
    }),
  );

const pantrySchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(80),
  qty: z.number().min(0).max(10000),
  unit: z.string().trim().min(1).max(20),
});
export const savePantryItem = createServerFn({ method: "POST" })
  .inputValidator((d) => pantrySchema.parse(d))
  .handler(({ data }) =>
    updateData((d) => {
      const existing = data.id ? d.pantry.find((p) => p.id === data.id) : undefined;
      if (existing) Object.assign(existing, { name: data.name, qty: data.qty, unit: data.unit });
      else d.pantry.push({ id: newId(), name: data.name, qty: data.qty, unit: data.unit });
    }),
  );

export const deletePantryItem = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string() }).parse(d))
  .handler(({ data }) => updateData((d) => { d.pantry = d.pantry.filter((p) => p.id !== data.id); }));

export const saveSettings = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({
      householdServings: z.number().int().min(1).max(20),
      mealsPerWeek: z.number().int().min(1).max(14),
      diet: z.array(z.string()),
      dislikes: z.array(z.string().max(40)),
      reminderDay: z.number().int().min(0).max(6),
      reminderTime: z.string().regex(/^\d{2}:\d{2}$/),
      notifyService: z.string().max(100),
      storeQuery: z.string().max(80),
    }).parse(d),
  )
  .handler(({ data }) => updateData((d) => { d.settings = data; }));

const lineSchema = z.object({ name: z.string(), qty: z.number(), unit: z.string(), include: z.boolean() });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const getDoorDashStatus = createServerFn({ method: "GET" }).handler(() => authStatus());

/** Approval 1 (the list): builds a DoorDash cart and prices it. Nothing is bought here. */
export const createOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ lines: z.array(lineSchema).min(1) }).parse(d))
  .handler(async ({ data }) => {
    const id = newId();
    const order: Order = {
      id, weekStart: weekStartOf(new Date()), createdAt: new Date().toISOString(),
      status: "building", lines: data.lines, log: ["Building DoorDash cart"],
    };
    const before = await readData();
    const ownCarts = before.orders.filter((o) => o.status === "preview" || o.status === "failed").flatMap((o) => (o.cartUuid ? [o.cartUuid] : []));
    await updateData((d) => {
      // Older unapproved previews point at carts we're about to replace.
      for (const o of d.orders) if (o.status === "preview") Object.assign(o, { status: "cancelled", log: [...o.log, "Replaced by a newer cart"] });
      d.orders.push(order);
    });
    try {
      const cart = await buildCart(data.lines.filter((l) => l.include), before.settings.storeQuery, ownCarts);
      await patchOrder(id, (o) => Object.assign(o, { storeId: cart.storeId, storeName: cart.storeName, cartUuid: cart.cartUuid, matched: cart.matched, notes: cart.notes }));
      const p = await previewOrder(cart.cartUuid);
      const cardName = p.cardName ?? (await defaultCardName().catch(() => undefined));
      await patchOrder(id, (o) => {
        Object.assign(o, { status: "preview", ...p, ...(cardName ? { cardName } : {}) });
        o.log.push("Preview ready");
      });
      await notify(before.settings.notifyService, "Grocery cart ready", `${cart.storeName}: ${p.total} before tip. Open Pantry & Plate to approve.`);
    } catch (e) {
      await patchOrder(id, (o) => { o.status = "failed"; o.log.push(errMsg(e)); });
    }
    return { id };
  });

/** Approval 2 (the price + tip + card): places the real order. Runs at most once per cart. */
export const approveOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string(), tipCents: z.number().int().min(0).max(100_00) }).parse(d))
  .handler(async ({ data }) => {
    // Flip to "submitting" inside the write lock so a double-click can't submit twice.
    const o = await updateData((d) => {
      const x = d.orders.find((y) => y.id === data.id);
      if (!x || x.status !== "preview" || !x.cartUuid) return undefined;
      x.status = "submitting";
      x.tipCents = data.tipCents;
      return { ...x };
    });
    if (!o?.cartUuid) throw new Error("This order isn't ready to approve.");
    try {
      const uuid = await ddSubmit(o.cartUuid, data.tipCents, o.cardId);
      await patchOrder(o.id, (x) => Object.assign(x, { status: "processing", ddOrderId: uuid, log: [...x.log, `Submitted to DoorDash: ${uuid}`] }));
      await refreshOrderStatus(o.id);
    } catch (e) {
      const code = e instanceof DdError ? e.code : "unknown";
      // A timed-out submit may still have gone through: don't offer a retry.
      const unsure = code === "timeout" || code === "unreachable" || code === "unknown";
      const url = !unsure ? await checkoutUrl(o.cartUuid).catch(() => undefined) : undefined;
      await patchOrder(o.id, (x) => {
        x.status = "needs_action";
        x.log.push(unsure ? `${errMsg(e)} It may still have gone through: check your DoorDash orders before trying again.` : errMsg(e));
        if (url) x.checkoutUrl = url;
      });
    }
  });

export const refreshOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string() }).parse(d))
  .handler(({ data }) => refreshOrderStatus(data.id));

export const dismissOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string() }).parse(d))
  .handler(({ data }) => updateData((d) => { d.orders = d.orders.filter((o) => o.id !== data.id || !["preview", "failed", "cancelled"].includes(o.status)); }));
