import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, MapPin, Minus, Plus, Search, ShoppingCart, Ticket, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import { addCartItem, applyCartPromo, emptyCart, getPromos, removeCartPromo, removeFromCart, searchCartStore, setCartQty } from "@/lib/app.functions";
import { fmtQty, type CartLine, type Order, type StoreItem } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";

export const Route = createFileRoute("/cart")({
  head: () => ({
    meta: [
      { title: "Cart — Pantry & Plate" },
      { name: "description", content: "Review and edit your DoorDash grocery cart before checkout." },
      { property: "og:title", content: "Cart — Pantry & Plate" },
      { property: "og:description", content: "Review and edit your DoorDash grocery cart before checkout." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: CartPage,
});

const cents = (price?: string) => {
  const n = Number((price ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && price ? Math.round(n * 100) : undefined;
};
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const showErrors = (r: { errors: string[] } | undefined) => r?.errors.forEach((e) => toast.error(e));

function CartPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const cart = data.orders.find((o) => o.status === "preview" || o.status === "building")
    ?? data.orders.find((o) => o.status === "failed");

  return (
    <div className="space-y-5">
      <h1 className="font-display text-3xl font-bold">Cart</h1>
      {!cart ? (
        <div className="space-y-3 rounded-2xl border border-dashed p-8 text-center">
          <ShoppingCart className="mx-auto size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Your cart is empty. Build one from your shopping list.</p>
          <Button asChild><Link to="/shopping">Go to shopping list</Link></Button>
        </div>
      ) : cart.status === "building" ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Finding your items at DoorDash…</p>
      ) : cart.status === "failed" ? (
        <FailedCart order={cart} />
      ) : (
        <OpenCart order={cart} />
      )}
    </div>
  );
}

function FailedCart({ order: o }: { order: Order }) {
  const empty = useAction(emptyCart);
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-4">
      <p className="font-medium">DoorDash couldn't build this cart</p>
      <p className="rounded-lg bg-destructive/10 p-2 text-xs text-destructive">{o.log.at(-1)}</p>
      <div className="flex gap-2">
        <Button asChild size="sm"><Link to="/shopping">Back to shopping list</Link></Button>
        <Button size="sm" variant="outline" disabled={empty.isPending} onClick={() => empty.mutate({ id: o.id })}>Dismiss</Button>
      </div>
    </div>
  );
}

function OpenCart({ order: o }: { order: Order }) {
  const qty = useAction(setCartQty);
  const remove = useAction(removeFromCart);
  const empty = useAction(emptyCart);
  const busy = qty.isPending || remove.isPending || empty.isPending;
  const [touched, setTouched] = useState<string>();
  const pendingLine = qty.isPending || remove.isPending ? touched : undefined;
  const lines = o.cartLines ?? [];
  const count = lines.reduce((a, l) => a + (l.unit ? 1 : l.quantity), 0);
  const subtotal = lines.reduce((a, l) => a + (cents(l.price) ?? 0) * l.quantity, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{o.storeName ?? "DoorDash"}</p>
          {o.address && <p className="flex items-center gap-1 truncate text-xs text-muted-foreground"><MapPin className="size-3 shrink-0" /> {o.address}</p>}
        </div>
        <span className="shrink-0 text-sm text-muted-foreground">{fmtQty(count)} {count === 1 ? "item" : "items"}</span>
      </div>

      {lines.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nothing in the cart. Search below to add items.</p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card" aria-label="Cart items">
          {lines.map((l) => (
            <CartRow key={l.lineId} line={l} disabled={busy} pending={pendingLine === l.lineId}
              onQty={(q) => { setTouched(l.lineId); qty.mutate({ id: o.id, lineId: l.lineId, quantity: q }, { onSuccess: showErrors }); }}
              onRemove={() => { setTouched(l.lineId); remove.mutate({ id: o.id, lineId: l.lineId }); }} />
          ))}
        </ul>
      )}

      {o.notes && o.notes.length > 0 && (
        <div className="rounded-xl bg-accent/15 p-3 text-xs">
          <p className="font-medium">Couldn't add from your list</p>
          <ul>{o.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}

      <AddItems order={o} disabled={busy} />

      <Coupons order={o} disabled={busy || lines.length === 0} />

      <section className="space-y-2 rounded-2xl border bg-card p-4">
        <h2 className="font-display text-lg font-semibold">Order summary</h2>
        {o.breakdown && o.breakdown.length > 0 ? (
          o.breakdown.map((b) => <p key={b.label} className="flex justify-between gap-2 text-sm text-muted-foreground"><span>{b.label}</span><span>{b.amount}</span></p>)
        ) : (
          <p className="flex justify-between text-sm text-muted-foreground"><span>Items</span><span>{usd(subtotal)}</span></p>
        )}
        <p className="flex items-baseline justify-between gap-2 border-t pt-2">
          <span className="text-sm">Total before tip</span>
          <span className="font-display text-2xl font-bold" data-testid="cart-total">{busy ? <Loader2 className="inline size-5 animate-spin" /> : lines.length ? o.total : "$0.00"}</span>
        </p>
        <p className="text-xs text-muted-foreground">Prices come from DoorDash and update after every change. Delivery time, payment and tip are chosen at checkout.</p>
        <Button asChild={!busy && lines.length > 0} size="lg" className="w-full bg-accent text-accent-foreground hover:bg-accent/90" disabled={busy || lines.length === 0}>
          {!busy && lines.length > 0 ? <Link to="/checkout">Go to checkout</Link> : <span>Go to checkout</span>}
        </Button>
        <Button variant="ghost" size="sm" className="w-full text-muted-foreground" disabled={busy}
          onClick={() => { if (confirm("Empty this cart? Everything in it is removed from DoorDash too.")) empty.mutate({ id: o.id }); }}>
          <Trash2 /> Empty cart
        </Button>
      </section>
    </div>
  );
}

function CartRow({ line: l, disabled, pending, onQty, onRemove }: { line: CartLine; disabled: boolean; pending: boolean; onQty: (q: number) => void; onRemove: () => void }) {
  const step = l.unit ? 0.5 : 1;
  const each = cents(l.price);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 px-4 py-3">
      <div className="min-w-0">
        <p className="font-medium">{l.name}</p>
        {l.price && <p className="text-xs text-muted-foreground">{l.price}{l.unit ? ` / ${l.unit}` : " each"}</p>}
      </div>
      <p className="shrink-0 text-right font-medium tabular-nums">{each !== undefined ? usd(Math.round(each * l.quantity)) : ""}</p>
      <div className="flex items-center gap-1" role="group" aria-label={`Quantity of ${l.name}`}>
        <Button size="icon" variant="outline" className="size-8" aria-label={`Decrease ${l.name}`} disabled={disabled || l.quantity <= step} onClick={() => onQty(l.quantity - step)}><Minus /></Button>
        <span className="w-12 text-center text-sm tabular-nums" aria-live="polite">{pending ? <Loader2 className="mx-auto size-4 animate-spin" /> : `${fmtQty(l.quantity)}${l.unit ? ` ${l.unit}` : ""}`}</span>
        <Button size="icon" variant="outline" className="size-8" aria-label={`Increase ${l.name}`} disabled={disabled} onClick={() => onQty(l.quantity + step)}><Plus /></Button>
      </div>
      <Button size="sm" variant="ghost" className="justify-self-end text-muted-foreground" aria-label={`Remove ${l.name}`} disabled={disabled} onClick={onRemove}><Trash2 /> Remove</Button>
    </li>
  );
}

function AddItems({ order: o, disabled }: { order: Order; disabled: boolean }) {
  const [q, setQ] = useState("");
  const searchFn = useServerFn(searchCartStore);
  const search = useMutation({ mutationFn: (query: string) => searchFn({ data: { id: o.id, query } }), onError: (e) => toast.error(e.message) });
  const add = useAction(addCartItem);
  const inCart = new Set((o.cartLines ?? []).map((l) => l.itemId));
  return (
    <section className="space-y-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim().length >= 2) search.mutate(q.trim()); }}>
        <Input aria-label={`Search ${o.storeName ?? "the store"}`} placeholder={`Add something from ${o.storeName ?? "this store"}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" variant="outline" disabled={search.isPending || q.trim().length < 2}>
          {search.isPending ? <Loader2 className="animate-spin" /> : <Search />} Search
        </Button>
      </form>
      {search.data && (
        search.data.length === 0 ? <p className="text-sm text-muted-foreground">No matches at this store.</p> : (
          <ul className="divide-y rounded-2xl border" aria-label="Search results">
            {search.data.map((it: StoreItem) => (
              <li key={it.itemId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  {it.image && <img src={it.image} alt="" width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-md object-cover" />}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{it.name}</p>
                    {it.price && <p className="text-xs text-muted-foreground">{it.price}</p>}
                  </div>
                </div>
                <Button size="sm" variant={inCart.has(it.itemId) ? "secondary" : "default"} disabled={disabled || add.isPending}
                  onClick={() => add.mutate({ id: o.id, itemId: it.itemId, name: it.name, quantity: 1 }, { onSuccess: (r) => { showErrors(r); if (!r.errors.length) toast.success(`Added ${it.name}`); } })}>
                  <Plus /> {inCart.has(it.itemId) ? "Add another" : "Add"}
                </Button>
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}

function Coupons({ order: o, disabled }: { order: Order; disabled: boolean }) {
  const promos = useQuery({ queryKey: ["promos", o.storeId ?? ""], queryFn: () => getPromos() });
  const apply = useAction(applyCartPromo);
  const remove = useAction(removeCartPromo);
  const [code, setCode] = useState("");
  const applied = new Set((o.appliedPromos ?? []).map((p) => p.code));
  const busy = disabled || apply.isPending || remove.isPending;
  const onApplied = (r: { discountCents: number }) => toast.success(r.discountCents ? `Coupon applied: ${usd(r.discountCents)} off` : "Coupon applied");
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4" aria-label="Coupons">
      <h2 className="flex items-center gap-1.5 font-semibold"><Ticket className="size-4 text-accent" /> Coupons</h2>
      {(o.appliedPromos ?? []).map((p) => (
        <p key={p.code} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-sm">
          <span className="min-w-0">Applied: <strong>{p.title ?? p.code}</strong></span>
          <Button size="sm" variant="ghost" aria-label={`Remove coupon ${p.code}`} disabled={busy} onClick={() => remove.mutate({ id: o.id, code: p.code })}><X /></Button>
        </p>
      ))}
      {promos.isLoading && <p className="text-xs text-muted-foreground">Checking DoorDash for coupons…</p>}
      {promos.data?.promos.filter((p) => !applied.has(p.code)).map((p) => (
        <div key={p.code} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-dashed border-accent p-3 text-sm">
          <div className="min-w-0">
            <p className="font-medium">{p.title ?? p.code}</p>
            {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
          </div>
          <Button size="sm" disabled={busy} onClick={() => apply.mutate({ id: o.id, promo: p }, { onSuccess: onApplied })}>Apply</Button>
        </div>
      ))}
      {promos.data && promos.data.promos.length === 0 && <p className="text-xs text-muted-foreground">No store coupons for this cart right now.</p>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) apply.mutate({ id: o.id, promo: { code: code.trim() } }, { onSuccess: (r) => { onApplied(r); setCode(""); } }); }}>
        <Input aria-label="Promo code" placeholder="Have a promo code?" value={code} onChange={(e) => setCode(e.target.value)} />
        <Button type="submit" variant="outline" disabled={busy || !code.trim()}>Apply</Button>
      </form>
    </section>
  );
}
