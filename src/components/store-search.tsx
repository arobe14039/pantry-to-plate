import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Minus, Plus, Search, ShoppingCart } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAction } from "@/hooks/use-action";
import { addCartItem, getItemDetails, searchCartStore, startCartWithItem } from "@/lib/app.functions";
import { fmtQty, type ItemDetails, type Order, type StoreItem } from "@/lib/meals";

const showErrors = (r: { errors: string[] } | undefined) => r?.errors.forEach((e) => toast.error(e));

/** Search the DoorDash store. Adds to the cart, or with onPick hands the item to the caller (e.g. a recipe). */
export function StoreSearch({ order: o, disabled, storeName, initialQuery, title = "Add your own items", onPick, pickLabel }: { order?: Order | undefined; disabled: boolean; storeName?: string | undefined; initialQuery?: string | undefined; title?: string; onPick?: (it: StoreItem) => void; pickLabel?: string }) {
  const [q, setQ] = useState(initialQuery ?? "");
  const [open, setOpen] = useState<StoreItem | null>(null);
  const searchFn = useServerFn(searchCartStore);
  const search = useMutation({ mutationFn: (query: string) => searchFn({ data: { ...(o ? { id: o.id } : {}), query } }), onError: (e) => toast.error(e.message) });
  const add = useAction(addCartItem);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if ((initialQuery ?? "").trim().length >= 2) search.mutate(initialQuery!.trim()); }, [initialQuery]);
  const start = useAction(startCartWithItem);
  const busy = disabled || add.isPending || start.isPending;
  const inCart = new Set((o?.cartLines ?? []).map((l) => l.itemId));
  const where = o?.storeName ?? storeName ?? "your store";
  const addItem = (it: StoreItem, quantity = 1) => {
    if (onPick) { onPick(it); setOpen(null); return; }
    const done = (r: { errors: string[] }) => { showErrors(r); if (!r.errors.length) toast.success(`Added ${it.name}`); setOpen(null); };
    if (o) add.mutate({ id: o.id, itemId: it.itemId, name: it.name, quantity }, { onSuccess: done });
    else start.mutate({ itemId: it.itemId, name: it.name, quantity }, { onSuccess: done });
  };
  return (
    <section className="space-y-3" aria-label="Search the store">
      <h2 className="font-semibold">{title}</h2>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim().length >= 2) search.mutate(q.trim()); }}>
        <Input aria-label={`Search ${where}`} placeholder={`Search ${where} — milk, coffee, paper towels…`} value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" variant="outline" disabled={search.isPending || q.trim().length < 2}>
          {search.isPending ? <Loader2 className="animate-spin" /> : <Search />} Search
        </Button>
      </form>
      {search.data && (
        search.data.length === 0 ? <p className="text-sm text-muted-foreground">No matches at this store.</p> : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Search results">
            {search.data.map((base: StoreItem) => <ResultCard key={base.itemId} base={base} orderId={o?.id}>{(it) => (
              <li key={it.itemId} className="flex flex-col overflow-hidden rounded-2xl border bg-card">
                <button type="button" className="flex flex-1 flex-col text-left" onClick={() => setOpen(it)} aria-label={`Details for ${it.name}`}>
                  <div className="relative aspect-square bg-muted">
                    {it.image ? <img src={it.image} alt="" loading="lazy" className="size-full object-contain p-2" /> : <ShoppingCart className="absolute inset-0 m-auto size-8 text-muted-foreground" />}
                    {it.discount && <span className="absolute left-2 top-2 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">{it.discount}</span>}
                  </div>
                  <div className="flex-1 space-y-0.5 p-3">
                    <p className="flex flex-wrap items-baseline gap-1.5">
                      {it.price && <span className="font-semibold tabular-nums">{it.price}</span>}
                      {it.originalPrice && <span className="text-xs text-muted-foreground line-through">{it.originalPrice}</span>}
                    </p>
                    {it.brand && <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{it.brand}</p>}
                    <p className="line-clamp-2 text-sm">{it.name}</p>
                    <p className="text-xs text-muted-foreground">{[it.size && !it.name.includes(it.size) ? it.size : undefined, it.unitPrice, it.soldByWeight ? "sold by weight" : undefined].filter(Boolean).join(" · ")}</p>
                    {it.outOfStock && <p className="text-xs font-medium text-destructive">Out of stock</p>}
                  </div>
                </button>
                <div className="p-3 pt-0">
                  <Button size="sm" className="w-full" variant={inCart.has(it.itemId) ? "secondary" : "default"} disabled={busy || it.outOfStock} onClick={() => addItem(it)}>
                    <Plus /> {pickLabel ?? (inCart.has(it.itemId) ? "Add another" : "Add")}
                  </Button>
                </div>
              </li>
            )}</ResultCard>)}
          </ul>
        )
      )}
      <ItemDialog {...(pickLabel ? { pickLabel } : {})} item={open} {...(o ? { orderId: o.id } : {})} busy={busy} onClose={() => setOpen(null)} onAdd={addItem} />
    </section>
  );
}

/** Search results often lack photo and price; fill them from item-details (cached, shared with the dialog). */
function ResultCard({ base, orderId, children }: { base: StoreItem; orderId?: string | undefined; children: (it: StoreItem) => React.ReactNode }) {
  const details = useQuery({
    queryKey: ["item", base.itemId],
    queryFn: () => getItemDetails({ data: { ...(orderId ? { id: orderId } : {}), itemId: base.itemId } }),
    enabled: !base.image || !base.price || !base.size,
    staleTime: 30 * 60_000,
  });
  const d = details.data;
  if (!d) return <>{children(withSize(base))}</>;
  const filled = Object.fromEntries(Object.entries(d).filter(([k, v]) => v !== undefined && !["images", "options", "extra"].includes(k)));
  const image = base.image ?? d.images[0] ?? d.image;
  // item-details (and the cart) often name the product with its size, e.g. "… Creamer (32 fl oz)".
  const name = d.name && d.name.length > base.name.length && d.name.toLowerCase().includes(base.name.toLowerCase()) ? d.name : base.name;
  return <>{children(withSize({ ...filled, ...base, name, ...(base.price ? {} : d.price ? { price: d.price } : {}), ...(image ? { image } : {}) } as StoreItem))}</>;
}

/** Puts the package size at the end of the title, as DoorDash's cart does, unless the name already has it. */
function withSize(it: StoreItem): StoreItem {
  const size = it.size?.trim();
  if (!size || it.name.toLowerCase().includes(size.toLowerCase())) return it;
  return { ...it, name: `${it.name} (${size})` };
}

function ItemDialog({ item, orderId, busy, onClose, onAdd, pickLabel }: { pickLabel?: string; item: StoreItem | null; orderId?: string; busy: boolean; onClose: () => void; onAdd: (it: StoreItem, qty: number) => void }) {
  const [qty, setQty] = useState(1);
  const details = useQuery({
    queryKey: ["item", item?.itemId ?? ""],
    queryFn: () => getItemDetails({ data: { ...(orderId ? { id: orderId } : {}), itemId: item?.itemId ?? "" } }),
    enabled: !!item,
  });
  const d = { ...item, ...details.data } as (StoreItem & Partial<ItemDetails>) | undefined;
  const step = d?.soldByWeight ? 0.5 : 1;
  return (
    <Dialog open={!!item} onOpenChange={(v) => { if (!v) { onClose(); setQty(1); } }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {d && item && (
          <>
            <DialogHeader>
              {d.brand && <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{d.brand}</p>}
              <DialogTitle>{d.name}</DialogTitle>
              <DialogDescription>{[d.size, d.unitPrice].filter(Boolean).join(" · ") || "Product details from DoorDash"}</DialogDescription>
            </DialogHeader>
            <div className="flex gap-2 overflow-x-auto">
              {(d.images?.length ? d.images : d.image ? [d.image] : []).map((src) => (
                <img key={src} src={src} alt={d.name} className="size-40 shrink-0 rounded-xl bg-muted object-contain p-2" />
              ))}
            </div>
            <p className="flex flex-wrap items-baseline gap-2">
              {d.price && <span className="text-2xl font-bold tabular-nums">{d.price}</span>}
              {d.originalPrice && <span className="text-muted-foreground line-through">{d.originalPrice}</span>}
              {d.discount && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">{d.discount}</span>}
              {d.outOfStock && <span className="text-sm font-medium text-destructive">Out of stock</span>}
            </p>
            {details.isPending && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading details…</p>}
            {details.isError && <p className="text-sm text-muted-foreground">DoorDash didn't send more details for this item.</p>}
            {d.description && <p className="text-sm">{d.description}</p>}
            {!!d.options?.length && <p className="rounded-lg bg-muted px-3 py-2 text-sm">Needs a choice of {d.options.join(", ")} — pick it in the DoorDash app.</p>}
            {!!d.extra?.length && (
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                {d.extra.map((x) => (<Fragment key={x.label}><dt className="capitalize text-muted-foreground">{x.label}</dt><dd className="break-words">{x.value}</dd></Fragment>))}
              </dl>
            )}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1">
                <Button size="icon" variant="outline" className="size-8" aria-label="Decrease quantity" disabled={qty <= step} onClick={() => setQty((x) => Math.max(step, x - step))}><Minus /></Button>
                <span className="w-10 text-center tabular-nums">{fmtQty(qty)}</span>
                <Button size="icon" variant="outline" className="size-8" aria-label="Increase quantity" onClick={() => setQty((x) => x + step)}><Plus /></Button>
              </div>
              <Button className="flex-1" disabled={busy || d.outOfStock || !!d.options?.length} onClick={() => { onAdd(item, qty); setQty(1); }}>
                {busy ? <Loader2 className="animate-spin" /> : <Plus />} {pickLabel ?? "Add to cart"}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

