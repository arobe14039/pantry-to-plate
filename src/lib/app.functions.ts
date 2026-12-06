import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { weekStartOf, type Order } from "./meals";
import { allRecipes } from "./app.server";
import { buildCart, isMock, submitOrder as ddSubmit } from "./doordash.server";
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

/** Builds a DoorDash cart for the included lines and stores the price preview. */
export const createOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ lines: z.array(lineSchema).min(1) }).parse(d))
  .handler(async ({ data }) => {
    const id = newId();
    const order: Order = {
      id, weekStart: weekStartOf(new Date()), createdAt: new Date().toISOString(),
      status: "building", lines: data.lines, log: ["Building cart with dd-cli"],
    };
    await updateData((d) => { d.orders.push(order); });
    const { settings } = await readData();
    try {
      const cart = await buildCart(data.lines.filter((l) => l.include), settings.storeQuery);
      await updateData((d) => {
        const o = d.orders.find((x) => x.id === id);
        if (o) Object.assign(o, { status: "preview", storeId: cart.storeId, storeName: cart.storeName, total: cart.total, log: [...o.log, "Preview ready"] });
      });
      await notify(settings.notifyService, "Grocery cart ready", `${cart.storeName}: ${cart.total}. Open Meal Planner to approve.`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await updateData((d) => {
        const o = d.orders.find((x) => x.id === id);
        if (o) Object.assign(o, { status: "failed", log: [...o.log, msg] });
      });
    }
    return { id };
  });

/** Places the order on DoorDash after the user approves the preview, then stocks the pantry. */
export const approveOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string() }).parse(d))
  .handler(async ({ data }) => {
    const d0 = await readData();
    const o = d0.orders.find((x) => x.id === data.id);
    if (!o || o.status !== "preview" || !o.storeId) throw new Error("This order isn't ready to approve.");
    try {
      const ddOrderId = await ddSubmit(o.storeId);
      await updateData((d) => {
        const x = d.orders.find((y) => y.id === data.id);
        if (!x) return;
        Object.assign(x, { status: "placed", ddOrderId, log: [...x.log, `Placed: ${ddOrderId}`] });
        for (const l of x.lines.filter((y) => y.include)) {
          const p = d.pantry.find((q) => q.name.toLowerCase() === l.name.toLowerCase() && q.unit === l.unit);
          if (p) p.qty += l.qty;
          else d.pantry.push({ id: newId(), name: l.name, qty: l.qty, unit: l.unit });
        }
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await updateData((d) => {
        const x = d.orders.find((y) => y.id === data.id);
        if (x) Object.assign(x, { status: "failed", log: [...x.log, msg] });
      });
    }
  });

export const dismissOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string() }).parse(d))
  .handler(({ data }) => updateData((d) => { d.orders = d.orders.filter((o) => o.id !== data.id || o.status === "placed"); }));
