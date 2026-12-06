import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ExternalLink, MapPin, RefreshCw, ShoppingCart } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { dollars, useClock } from "@/components/checkout";
import { useAction } from "@/hooks/use-action";
import { dismissOrder, refreshOrder } from "@/lib/app.functions";
import { DD_STATUS_TEXT, TRACK_STEPS, trackStep, type Order, type OrderStatus } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/orders")({
  head: () => ({
    meta: [
      { title: "Orders — Pantry & Plate" },
      { name: "description", content: "See exactly what's being ordered, where each order is and when it arrives." },
      { property: "og:title", content: "Orders — Pantry & Plate" },
      { property: "og:description", content: "See exactly what's being ordered, where each order is and when it arrives." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: OrdersPage,
});

const LABEL: Record<OrderStatus, string> = {
  building: "Building cart", preview: "Waiting for your OK", submitting: "Placing order",
  processing: "Processing", placed: "In progress", completed: "Delivered",
  needs_action: "Finish in DoorDash", cancelled: "Cancelled", failed: "Couldn't build cart",
};
const ACTIVE: OrderStatus[] = ["submitting", "processing", "placed", "needs_action"];
/** Carts that haven't been checked out live on the Cart tab. */
const IN_CART: OrderStatus[] = ["building", "preview", "failed"];

function OrdersPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const refresh = useAction(refreshOrder);
  const active = data.orders.filter((o) => ACTIVE.includes(o.status));
  const past = data.orders.filter((o) => !ACTIVE.includes(o.status) && !IN_CART.includes(o.status));
  const cart = data.orders.find((o) => o.status === "preview" || o.status === "building");
  const fast = data.orders.filter((o) => o.status === "processing" || o.status === "submitting").map((o) => o.id).join(",");
  const moving = data.orders.filter((o) => o.status === "placed").map((o) => o.id).join(",");

  // Processing: DoorDash suggests a short wait between checks. Delivery in progress: once a minute.
  useEffect(() => {
    const timers: ReturnType<typeof setInterval>[] = [];
    if (fast) timers.push(setInterval(() => { for (const id of fast.split(",")) refresh.mutate({ id }); }, 15_000));
    if (moving) timers.push(setInterval(() => { for (const id of moving.split(",")) refresh.mutate({ id }); }, 60_000));
    return () => timers.forEach(clearInterval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fast, moving]);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-bold">Orders</h1>
      {cart && (
        <Link to="/cart" className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary/5 p-4 text-sm">
          <ShoppingCart className="size-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">You have a cart waiting at {cart.storeName ?? "DoorDash"}. Check out to place the order.</span>
          <span className="shrink-0 font-medium text-primary">Go to cart</span>
        </Link>
      )}
      {active.length === 0 && past.length === 0 && <p className="text-sm text-muted-foreground">No orders yet. Orders show up here once you check out your cart.</p>}
      {active.length > 0 && (
        <ul className="space-y-4">
          {active.map((o) => <OrderCard key={o.id} order={o} onRefresh={() => refresh.mutate({ id: o.id })} refreshing={refresh.isPending} />)}
        </ul>
      )}
      {past.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold">Past orders</h2>
          <ul className="space-y-3">{past.map((o) => <PastOrder key={o.id} order={o} />)}</ul>
        </section>
      )}
    </div>
  );
}

function OrderCard({ order: o, onRefresh, refreshing }: { order: Order; onRefresh: () => void; refreshing: boolean }) {
  const dismiss = useAction(dismissOrder);
  const lastLog = o.log.at(-1);
  return (
    <li className="overflow-hidden rounded-2xl border bg-card">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 p-4 pb-0">
        <div className="min-w-0">
          <p className="truncate font-medium">{o.storeName ?? "DoorDash"}</p>
          {o.address && <p className="flex items-center gap-1 truncate text-xs text-muted-foreground"><MapPin className="size-3 shrink-0" /> {o.address}</p>}
        </div>
        <Badge variant={o.status === "failed" || o.status === "needs_action" ? "destructive" : "secondary"}>{LABEL[o.status]}</Badge>
      </div>

      <div className="space-y-4 p-4">
        {(o.status === "processing" || o.status === "placed" || o.status === "submitting") && <Tracker order={o} />}
        <ItemList order={o} />
        {(o.status === "failed" || o.status === "needs_action") && lastLog && (
          <p className="rounded-lg bg-destructive/10 p-2 text-xs text-destructive">{lastLog}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {(o.status === "processing" || o.status === "placed") && (
            <Button size="sm" variant="outline" disabled={refreshing} onClick={onRefresh}><RefreshCw /> Check now</Button>
          )}
          {o.checkoutUrl && <Button size="sm" asChild><a href={o.checkoutUrl} target="_blank" rel="noreferrer"><ExternalLink /> Open in DoorDash</a></Button>}
          {o.status === "failed" && <Button size="sm" variant="outline" disabled={dismiss.isPending} onClick={() => dismiss.mutate({ id: o.id })}>Remove</Button>}
        </div>
      </div>
    </li>
  );
}

/** Big arrival time, progress steps and a timeline of what DoorDash reported. */
function Tracker({ order: o }: { order: Order }) {
  const c = useClock();
  const t = o.tracking;
  const step = trackStep(o.ddStatus);
  const scheduled = o.choices?.scheduledLabel;
  let arrival = "Waiting for DoorDash's estimate";
  if (t?.windowStart && t.windowEnd) arrival = `${c.time(t.windowStart)} – ${c.time(t.windowEnd)}`;
  else if (t?.quotedAt) arrival = `around ${c.time(t.quotedAt)}`;
  else if (scheduled) arrival = scheduled;
  const arrivalDay = c.day(t?.windowStart ?? t?.quotedAt);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-primary/10 p-4" data-testid="arrival">
        <p className="text-xs font-medium uppercase tracking-wide text-primary">Arrives {arrivalDay}</p>
        <p className="font-display text-3xl font-bold">{arrival}</p>
        <p className="mt-1 text-sm">{t?.message ?? DD_STATUS_TEXT[o.ddStatus ?? "pending"] ?? "Waiting for DoorDash"}</p>
        {t?.lateReason && <p className="mt-1 text-xs text-destructive">Running late: {t.lateReason}</p>}
      </div>

      <ol className="grid grid-cols-5 gap-1" aria-label="Order progress">
        {TRACK_STEPS.map((label, i) => (
          <li key={label} className="space-y-1.5">
            <div className={cn("h-1.5 rounded-full", i <= step ? "bg-primary" : "bg-muted", i === step + 1 && "animate-pulse bg-primary/40")} />
            <p className={cn("text-[11px] leading-tight", i <= step ? "font-medium" : "text-muted-foreground")}>{label}</p>
          </li>
        ))}
      </ol>

      {o.history && o.history.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Timeline</summary>
          <ul className="mt-2 space-y-1 border-l pl-3">
            {[...o.history].reverse().map((h) => (
              <li key={`${h.status}-${h.at}`} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
                <span className="text-muted-foreground">{c.time(h.at)}</span>
                <span className="min-w-0">{h.status === "submitted" ? "Sent to DoorDash" : DD_STATUS_TEXT[h.status] ?? h.status.replace(/_/g, " ")}</span>
              </li>
            ))}
          </ul>
          {t?.checkedAt && <p className="mt-2 text-xs text-muted-foreground">Last checked {c.time(t.checkedAt)}</p>}
        </details>
      )}
      {o.total && <p className="text-sm text-muted-foreground">Charged {o.total}{o.tipCents !== undefined ? ` + ${dollars(o.tipCents)} tip` : ""}{o.cardName ? ` on ${o.cardName}` : ""}</p>}
    </div>
  );
}

/** What's in the cart: DoorDash's priced items, else what it matched. */
function ItemList({ order: o, open = false }: { order: Order; open?: boolean }) {
  const items = o.items && o.items.length > 0
    ? o.items.map((i) => ({ key: i.name, qty: i.quantity, name: i.name, sub: undefined as string | undefined, price: i.unitPrice ? `${i.unitPrice} ea` : undefined }))
    : (o.matched ?? []).map((m) => ({ key: `${m.requested}-${m.name}`, qty: m.quantity, name: m.name, sub: `for ${m.requested}`, price: m.price }));
  if (items.length === 0) return null;
  return (
    <details open={open} className="rounded-xl bg-muted/60 p-3 text-sm">
      <summary className="cursor-pointer font-medium">{items.length} items in this order</summary>
      <ul className="mt-2 divide-y">
        {items.map((m) => (
          <li key={m.key} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] gap-2 py-1.5">
            <span className="font-medium tabular-nums">{m.qty}×</span>
            <span className="min-w-0">{m.name}{m.sub && <span className="block text-xs text-muted-foreground">{m.sub}</span>}</span>
            <span className="text-muted-foreground">{m.price}</span>
          </li>
        ))}
      </ul>
      {o.notes && o.notes.length > 0 && (
        <div className="mt-2 rounded-lg bg-accent/15 p-2 text-xs">
          <p className="font-medium">Not in the cart</p>
          <ul>{o.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}
    </details>
  );
}

function PastOrder({ order: o }: { order: Order }) {
  const c = useClock();
  const dismiss = useAction(dismissOrder);
  const short = o.receipt?.filter((r) => r.requested !== undefined && r.fulfilled !== undefined && r.fulfilled < r.requested) ?? [];
  return (
    <li className="rounded-2xl border bg-card p-4 text-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{o.storeName ?? "DoorDash"}</p>
          <p className="text-xs text-muted-foreground">
            {o.status === "completed" && o.tracking?.deliveredAt ? `Delivered ${c.day(o.tracking.deliveredAt)} at ${c.time(o.tracking.deliveredAt)}` : `${c.day(o.createdAt)} ${c.time(o.createdAt)}`}
            {o.total ? ` · ${o.total}${o.tipCents !== undefined ? ` + ${dollars(o.tipCents)} tip` : ""}` : ""}
          </p>
        </div>
        <Badge variant="secondary">{LABEL[o.status]}</Badge>
      </div>
      {o.tracking?.cancellationReason && <p className="mt-2 text-xs text-destructive">{o.tracking.cancellationReason}</p>}
      {short.length > 0 && (
        <div className="mt-2 rounded-lg bg-accent/15 p-2 text-xs">
          <p className="font-medium">Delivered short</p>
          <ul>{short.map((r) => <li key={r.name}>{r.name}: got {r.fulfilled} of {r.requested}</li>)}</ul>
        </div>
      )}
      <div className="mt-2"><ItemList order={o} /></div>
      {o.status !== "completed" && (
        <Button size="sm" variant="ghost" className="mt-2" disabled={dismiss.isPending} onClick={() => dismiss.mutate({ id: o.id })}>Remove</Button>
      )}
    </li>
  );
}
