import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { norm, qtyPlan, weekStartOf, type Order, type Promo, type Recipe } from "./meals";
import { allRecipes, patchOrder, refreshOrderStatus } from "./app.server";
import { authStatus, nearbyStores, finishSignIn, signOut, startSignIn, addToCart, applyPromo, buildCart, listPromos, priceIngredients, removePromo, checkoutUrl, deleteCart, findItems, itemDetails, startCart, removeCartLine, showCart, DdError, defaultCardName, isMock, listAddresses, listCards, previewOrder, setDefaultAddress, setDefaultCard, submitOrder as ddSubmit, type Preview, type PreviewOpts } from "./doordash.server";
import { notify } from "./ha.server";
import { newId, readData, updateData } from "./store.server";

export const getState = createServerFn({ method: "GET" }).handler(async () => {
  const d = await readData();
  const week = weekStartOf(new Date());
  return {
    settings: d.settings,
    pantry: d.pantry,
    orders: [...d.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30),
    recipes: allRecipes(d).map(({ steps: _s, ...r }) => r), // steps load per recipe
    prices: d.prices ?? { status: "idle" as const, items: {} },
    week,
    selected: d.weeks[week]?.selected ?? [],
    favorites: d.favorites ?? [],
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

export const toggleFavorite = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ recipeId: z.string().max(80) }).parse(d))
  .handler(({ data }) =>
    updateData((d) => {
      const f = d.favorites ?? [];
      d.favorites = f.includes(data.recipeId) ? f.filter((x) => x !== data.recipeId) : [...f, data.recipeId];
    }),
  );

const recipeSchema = z.object({
  id: z.string().max(80).optional(),
  name: z.string().trim().min(1).max(120),
  meal: z.enum(["lunch", "dinner"]),
  minutes: z.number().int().min(1).max(1440),
  servings: z.number().int().min(1).max(20),
  methods: z.array(z.enum(["one-pot", "slow-cooker", "sheet-pan"])).max(3),
  image: z.string().url().startsWith("https://").max(500).optional(),
  ingredients: z.array(z.object({ name: z.string().trim().min(1).max(120), qty: z.number().min(0).max(1000), unit: z.string().trim().min(1).max(20), staple: z.boolean().optional() })).min(1).max(60),
  steps: z.array(z.string().trim().min(1).max(2000)).max(40),
});

/** Creates or updates one of the user's own recipes. Built-in recipes can't be edited. */
export const saveRecipe = createServerFn({ method: "POST" })
  .inputValidator((d) => recipeSchema.parse(d))
  .handler(({ data }) =>
    updateData((d) => {
      const id = data.id && d.customRecipes.some((r) => r.id === data.id) ? data.id : `my-${newId()}`;
      const { image, ...rest } = data;
      const r: Recipe = { ...rest, id, tags: [], cuisine: "My recipe", custom: true, ingredients: data.ingredients.map(({ staple, ...i }) => (staple ? { ...i, staple } : i)), ...(image ? { image } : {}) };
      const i = d.customRecipes.findIndex((x) => x.id === id);
      if (i >= 0) d.customRecipes[i] = r; else d.customRecipes.push(r);
      return { id };
    }),
  );

export const deleteRecipe = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string().max(80) }).parse(d))
  .handler(({ data }) =>
    updateData((d) => {
      d.customRecipes = d.customRecipes.filter((r) => r.id !== data.id);
      d.favorites = (d.favorites ?? []).filter((x) => x !== data.id);
      for (const w of Object.values(d.weeks)) w.selected = w.selected.filter((x) => x !== data.id);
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
      mealsPerWeek: z.number().int().min(0).max(14),
      lunchesPerWeek: z.number().int().min(0).max(14),
      diet: z.array(z.string()),
      dislikes: z.array(z.string().max(40)),
      reminderDay: z.number().int().min(0).max(6),
      reminderTime: z.string().regex(/^\d{2}:\d{2}$/),
      notifyService: z.string().max(100),
      storeQuery: z.string().max(120),
      storeId: z.string().max(80),
    }).parse(d),
  )
  .handler(({ data }) => updateData((d) => { d.settings = data; }));

const lineSchema = z.object({ name: z.string(), qty: z.number(), unit: z.string(), include: z.boolean() });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const getDoorDashStatus = createServerFn({ method: "GET" }).handler(() => authStatus());

export const startDoorDashSignIn = createServerFn({ method: "POST" }).handler(async () => ({ url: await startSignIn() }));

export const finishDoorDashSignIn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ address: z.string().trim().min(4).max(4000) }).parse(d))
  .handler(({ data }) => finishSignIn(data.address));

export const signOutDoorDash = createServerFn({ method: "POST" }).handler(() => signOut());

/** Sign-in, saved cards and saved addresses for the Settings page. */
export const getDoorDashAccount = createServerFn({ method: "GET" }).handler(async () => {
  const auth = await authStatus();
  if (!auth.ok) return { auth, cards: [], addresses: [], stores: [] };
  let cardsError: string | undefined;
  const [cards, addresses, stores] = await Promise.all([listCards().catch((e: unknown) => { cardsError = errMsg(e); return []; }), listAddresses().catch(() => []), nearbyStores().catch(() => [])]);
  return { auth, cards, addresses, stores, ...(cardsError ? { cardsError } : {}) };
});

export const setDoorDashDefault = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ kind: z.enum(["card", "address"]), id: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    if (data.kind === "card") { await setDefaultCard(data.id); }
    else await setDefaultAddress(data.id);
  });

/** Stores a preview on the order. Scheduled previews name no card, so name the default. */
async function applyPreview(id: string, p: Preview, opts: PreviewOpts & { scheduledLabel?: string }) {
  const cardName = p.cardName ?? (await defaultCardName().catch(() => undefined));
  await patchOrder(id, (o) => {
    const { cardName: _c, cardId, ...rest } = p;
    Object.assign(o, rest);
    if (cardName) o.cardName = cardName; else delete o.cardName;
    if (cardId) o.cardId = cardId; else delete o.cardId;
    o.choices = {
      ...(opts.scheduledTime ? { scheduledTime: opts.scheduledTime } : {}),
      ...(opts.scheduledLabel ? { scheduledLabel: opts.scheduledLabel } : {}),
      ...(opts.priority && !opts.scheduledTime ? { priority: true } : {}),
      ...(opts.noCredits ? { noCredits: true } : {}),
      ...(cardId ? { cardId } : {}),
    };
  });
}

/** Re-prices the preview for a delivery time, Priority, card or credits choice. Nothing is bought. */
export const updatePreview = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({
    id: z.string(),
    scheduledTime: z.string().max(40).optional(),
    scheduledLabel: z.string().max(80).optional(),
    priority: z.boolean().optional(),
    noCredits: z.boolean().optional(),
    cardId: z.string().max(200).optional(),
  }).parse(d))
  .handler(async ({ data }) => {
    const o = (await readData()).orders.find((x) => x.id === data.id);
    if (!o || o.status !== "preview" || !o.cartUuid) throw new Error("This order can't be changed any more.");
    const opts: PreviewOpts = {
      ...(data.scheduledTime ? { scheduledTime: data.scheduledTime } : {}),
      ...(data.priority ? { priority: true } : {}),
      ...(data.noCredits ? { noCredits: true } : {}),
      ...(data.cardId ? { cardId: data.cardId } : {}),
    };
    const p = await previewOrder(o.cartUuid, opts);
    await applyPreview(data.id, p, { ...opts, ...(data.scheduledLabel ? { scheduledLabel: data.scheduledLabel } : {}) });
  });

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
      const cart = await buildCart(data.lines.filter((l) => l.include), before.settings.storeQuery, ownCarts, before.settings.storeId, before.prices?.items ?? {}, before.prices?.storeId);
      const cartLines = await showCart(cart.cartUuid).catch(() => []);
      await patchOrder(id, (o) => Object.assign(o, { storeId: cart.storeId, storeName: cart.storeName, cartUuid: cart.cartUuid, menuId: cart.menuId, cartLines, matched: cart.matched, notes: cart.notes }));
      const p = await previewOrder(cart.cartUuid);
      await applyPreview(id, p, {});
      await patchOrder(id, (o) => { o.status = "preview"; o.log.push("Preview ready"); });
      await notify(before.settings.notifyService, "Grocery cart ready", `${cart.storeName}: ${p.total} before tip. Open the Cart tab in Pantry & Plate to review and check out.`);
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
      const c = o.choices ?? {};
      const tip = o.fulfillment === "PICKUP" ? 0 : data.tipCents; // pickup has no Dasher
      const uuid = await ddSubmit(o.cartUuid, tip, {
        ...(c.scheduledTime ? { scheduledTime: c.scheduledTime } : {}),
        ...(c.priority ? { priority: true } : {}),
        ...(c.noCredits ? { noCredits: true } : {}),
        ...(o.cardId ? { cardId: o.cardId } : {}),
      });
      await patchOrder(o.id, (x) => Object.assign(x, { status: "processing", ddOrderId: uuid, submittedAt: new Date().toISOString(), history: [{ status: "submitted", at: new Date().toISOString() }], log: [...x.log, `Submitted to DoorDash: ${uuid}`] }));
      await refreshOrderStatus(o.id);
    } catch (e) {
      const code = e instanceof DdError ? e.code : "unknown";
      // DoorDash said for certain nothing was placed: put the cart back so it can be fixed and checked out again.
      if (code === "CART_PAYMENT_METHOD_REQUIRED") {
        const url = await checkoutUrl(o.cartUuid).catch(() => undefined);
        await patchOrder(o.id, (x) => { x.status = "preview"; x.log.push(errMsg(e)); if (url) x.checkoutUrl = url; });
        throw new Error(errMsg(e));
      }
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

// ---- Cart editing (cart show / add-items / remove-item / delete / find-items) ----

/** The open cart, or a clear error. Only an unsubmitted cart can change. */
async function openCart(id: string) {
  const o = (await readData()).orders.find((x) => x.id === id);
  if (!o || o.status !== "preview" || !o.cartUuid || !o.storeId) throw new Error("This cart can't be changed any more.");
  return o as Order & { cartUuid: string; storeId: string };
}

/** After any cart change: reload the lines and re-price with the same checkout choices. */
async function syncCart(o: Order & { cartUuid: string }, notes?: string[]) {
  // Lowering a quantity re-adds the line at the end; keep the order the user knows.
  const pos = new Map((o.cartLines ?? []).map((l, i) => [l.itemId, i]));
  const cartLines = (await showCart(o.cartUuid)).sort((a, b) => (pos.get(a.itemId) ?? 1e6) - (pos.get(b.itemId) ?? 1e6));
  await patchOrder(o.id, (x) => {
    x.cartLines = cartLines;
    if (notes) x.notes = notes;
  });
  if (cartLines.length === 0) return;
  const c = o.choices ?? {};
  const opts: PreviewOpts = {
    ...(c.scheduledTime ? { scheduledTime: c.scheduledTime } : {}),
    ...(c.priority ? { priority: true } : {}),
    ...(c.noCredits ? { noCredits: true } : {}),
    ...(o.cardId ? { cardId: o.cardId } : {}),
  };
  const p = await previewOrder(o.cartUuid, opts);
  await applyPreview(o.id, p, { ...opts, ...(c.scheduledLabel ? { scheduledLabel: c.scheduledLabel } : {}) });
}

async function needMenuId(o: Order & { cartUuid: string; storeId: string }, itemId: string): Promise<string> {
  if (o.menuId) return o.menuId;
  throw new Error(`This cart was made before editing was supported. Empty it and build a new one. (${itemId})`);
}

export const setCartQty = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string(), lineId: z.string().min(1).max(200), quantity: z.number().min(0).max(99) }).parse(d))
  .handler(async ({ data }) => {
    const o = await openCart(data.id);
    // Read fresh quantities from DoorDash so a stale screen can't double-add.
    const line = (await showCart(o.cartUuid)).find((l) => l.lineId === data.lineId);
    if (!line) { await syncCart(o); return { errors: [] as string[] }; }
    const plan = qtyPlan(line.quantity, data.quantity);
    let errors: string[] = [];
    if (plan.remove) await removeCartLine(o.cartUuid, line.lineId);
    if (plan.add > 0) errors = await addToCart(o.storeId, await needMenuId(o, line.itemId), o.cartUuid, [{ itemId: line.itemId, name: line.name, quantity: plan.add }]);
    await syncCart(o);
    return { errors };
  });

export const removeFromCart = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string(), lineId: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    const o = await openCart(data.id);
    await removeCartLine(o.cartUuid, data.lineId);
    await syncCart(o);
  });

export const addCartItem = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string(), itemId: z.string().min(1).max(200), name: z.string().max(200), quantity: z.number().min(0.01).max(99) }).parse(d))
  .handler(async ({ data }) => {
    const o = await openCart(data.id);
    const errors = await addToCart(o.storeId, await needMenuId(o, data.itemId), o.cartUuid, [{ itemId: data.itemId, name: data.name, quantity: data.quantity }]);
    await syncCart(o);
    return { errors };
  });

/** The store to search: the open cart's store, else the one picked in Settings. */
async function searchStoreId(id?: string) {
  const d = await readData();
  const o = id ? d.orders.find((x) => x.id === id && x.status === "preview") : undefined;
  const storeId = o?.storeId ?? d.settings.storeId;
  if (!storeId) throw new Error("Pick your grocery store in Settings first, so search knows where to look.");
  return storeId;
}

export const searchCartStore = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string().optional(), query: z.string().trim().min(2).max(80) }).parse(d))
  .handler(async ({ data }) => findItems(await searchStoreId(data.id), data.query));

export const getItemDetails = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string().optional(), itemId: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    const { menuId: _m, ...rest } = await itemDetails(await searchStoreId(data.id), data.itemId);
    return rest;
  });

/** With no cart open: starts one at the Settings store with this item, then prices it. */
export const startCartWithItem = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ itemId: z.string().min(1).max(200), name: z.string().max(200), quantity: z.number().min(0.01).max(99) }).parse(d))
  .handler(async ({ data }) => {
    const before = await readData();
    if (before.orders.some((o) => o.status === "preview" || o.status === "building")) throw new Error("You already have a cart open. Add to that one.");
    const storeId = before.settings.storeId;
    if (!storeId) throw new Error("Pick your grocery store in Settings first.");
    const ownCarts = before.orders.filter((o) => o.status === "failed").flatMap((o) => (o.cartUuid ? [o.cartUuid] : []));
    const cart = await startCart(storeId, data, ownCarts);
    const id = newId();
    const order: Order = {
      id, weekStart: weekStartOf(new Date()), createdAt: new Date().toISOString(), status: "preview", lines: [],
      storeId, ...(before.settings.storeQuery ? { storeName: before.settings.storeQuery } : {}), cartUuid: cart.cartUuid, menuId: cart.menuId,
      log: ["Cart started from search"],
    };
    await updateData((d) => { d.orders.push(order); });
    await syncCart(order as Order & { cartUuid: string });
    return { id, errors: cart.errors };
  });

/** Empties the DoorDash cart and closes it here. Nothing was bought. */
export const emptyCart = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string() }).parse(d))
  .handler(async ({ data }) => {
    const o = (await readData()).orders.find((x) => x.id === data.id);
    if (!o || !["preview", "failed"].includes(o.status)) throw new Error("This cart can't be emptied.");
    if (o.cartUuid) await deleteCart(o.cartUuid).catch(() => undefined);
    await updateData((d) => { d.orders = d.orders.filter((x) => x.id !== data.id); });
  });

// ---- Recipes, price check and promos ----

export const getRecipe = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ id: z.string().max(80) }).parse(d))
  .handler(async ({ data }) => {
    const r = allRecipes(await readData()).find((x) => x.id === data.id);
    if (!r) throw new Error("Recipe not found");
    return r;
  });

/** Starts a background price check of every recipe ingredient at the chosen store. Buys nothing. */
export const startPriceCheck = createServerFn({ method: "POST" }).handler(async () => {
  const started = await updateData((d) => {
    if (d.prices?.status === "running" && d.prices.checkedAt && Date.now() - Date.parse(d.prices.checkedAt) < 15 * 60_000) return false;
    d.prices = { ...(d.prices ?? { items: {} }), status: "running", progress: "Starting price check", checkedAt: new Date().toISOString() };
    delete d.prices.error;
    return true;
  });
  if (!started) return;
  const d = await readData();
  const names = [...new Map(allRecipes(d).flatMap((r) => r.ingredients).filter((i) => !i.staple).map((i) => [norm(i.name), i.name])).values()];
  void (async () => {
    try {
      const res = await priceIngredients(names, d.settings.storeId, d.settings.storeQuery, (msg) => updateData((x) => { if (x.prices) x.prices.progress = msg; }));
      await updateData((x) => { x.prices = { status: "idle", storeId: res.storeId, storeName: res.storeName, checkedAt: new Date().toISOString(), items: res.items }; });
    } catch (e) {
      await updateData((x) => { x.prices = { ...(x.prices ?? { items: {} }), status: "error", error: errMsg(e) }; delete x.prices.progress; });
    }
  })();
});

export const getPromos = createServerFn({ method: "GET" }).handler(async () => {
  const d = await readData();
  const cart = d.orders.find((o) => o.status === "preview");
  const storeId = cart?.storeId ?? d.prices?.storeId ?? d.settings.storeId;
  if (!storeId) return { promos: [] as Promo[], storeName: undefined as string | undefined };
  const promos = await listPromos(storeId).catch(() => []);
  return { promos, storeName: cart?.storeName ?? d.prices?.storeName ?? d.settings.storeQuery };
});

const promoSchema = z.object({ code: z.string().trim().min(1).max(60), campaignId: z.string().max(80).optional(), adGroupId: z.string().max(80).optional(), adId: z.string().max(80).optional(), title: z.string().max(200).optional(), description: z.string().max(500).optional() });

export const applyCartPromo = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string(), promo: promoSchema }).parse(d))
  .handler(async ({ data }) => {
    const o = await openCart(data.id);
    const p: Promo = Object.fromEntries(Object.entries(data.promo).filter(([, v]) => v !== undefined)) as Promo;
    const off = await applyPromo(o.cartUuid, p);
    await patchOrder(o.id, (x) => { x.appliedPromos = [...(x.appliedPromos ?? []).filter((y) => y.code !== p.code), p]; });
    await syncCart(o);
    return { discountCents: off };
  });

export const removeCartPromo = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string(), code: z.string().max(60) }).parse(d))
  .handler(async ({ data }) => {
    const o = await openCart(data.id);
    const p = o.appliedPromos?.find((y) => y.code === data.code);
    if (!p) return;
    await removePromo(o.cartUuid, p);
    await patchOrder(o.id, (x) => { x.appliedPromos = (x.appliedPromos ?? []).filter((y) => y.code !== data.code); });
    await syncCart(o);
  });
