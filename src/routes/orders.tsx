import { createFileRoute, useHydrated } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Check, Clock, CreditCard, ExternalLink, KeyRound, MapPin, RefreshCw, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAction } from "@/hooks/use-action";
import { approveOrder, dismissOrder, getDoorDashAccount, refreshOrder, setDoorDashDefault, updatePreview } from "@/lib/app.functions";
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
const ACTIVE: OrderStatus[] = ["building", "preview", "submitting", "processing", "placed", "needs_action"];
const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Times render after hydration so server and browser timezones can't disagree. */
function useClock() {
  const hydrated = useHydrated();
  return {
    time: (iso?: string) => (hydrated && iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""),
    day: (iso?: string) => {
      if (!hydrated || !iso) return "";
      const d = new Date(iso);
      const today = new Date();
      const tmr = new Date(); tmr.setDate(today.getDate() + 1);
      if (d.toDateString() === today.toDateString()) return "Today";
      if (d.toDateString() === tmr.toDateString()) return "Tomorrow";
      return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
    },
  };
}

function OrdersPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const refresh = useAction(refreshOrder);
  const active = data.orders.filter((o) => ACTIVE.includes(o.status));
  const past = data.orders.filter((o) => !ACTIVE.includes(o.status));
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
      {data.orders.length === 0 && <p className="text-sm text-muted-foreground">No orders yet. Build a cart from your shopping list.</p>}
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
        <Badge variant={o.status === "failed" || o.status === "needs_action" ? "destructive" : o.status === "preview" ? "default" : "secondary"}>{LABEL[o.status]}</Badge>
      </div>

      <div className="space-y-4 p-4">
        {(o.status === "processing" || o.status === "placed" || o.status === "submitting") && <Tracker order={o} />}
        {o.status === "building" && <p className="text-sm text-muted-foreground">Finding your items at DoorDash…</p>}
        {o.status === "preview" && <PreviewPanel order={o} />}
        {o.status !== "preview" && <ItemList order={o} />}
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

function PreviewPanel({ order: o }: { order: Order }) {
  const c = useClock();
  const approve = useAction(approveOrder);
  const dismiss = useAction(dismissOrder);
  const update = useAction(updatePreview);
  const setDefault = useAction(setDoorDashDefault);
  const account = useQuery({ queryKey: ["dd-account"], queryFn: () => getDoorDashAccount() });
  const pickup = o.fulfillment === "PICKUP";
  const [tipCents, setTipCents] = useState(o.suggestedTipCents ?? 0);
  const [custom, setCustom] = useState(false);
  const [pinOk, setPinOk] = useState(false);
  const ch = o.choices ?? {};
  const d = o.delivery;
  const base = { id: o.id, ...(ch.noCredits ? { noCredits: true } : {}), ...(o.cardId ? { cardId: o.cardId } : {}) };
  const busy = update.isPending;
  const slotsByDay = new Map<string, NonNullable<typeof d>["slots"]>();
  for (const s of d?.slots ?? []) slotsByDay.set(s.day, [...(slotsByDay.get(s.day) ?? []), s]);
  const blocked = (o.pinRequired && !pinOk) || (d?.inRegion === false);

  return (
    <div className="space-y-5">
      <ItemList order={o} open />

      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Clock className="size-4" /> When</h3>
        {d?.inRegion === false && <p className="text-sm text-destructive">This address is outside the store's delivery area.</p>}
        <div className="flex flex-wrap gap-2">
          {d?.asapAvailable !== false && (
            <Button size="sm" variant={!ch.scheduledTime && !ch.priority ? "default" : "outline"} disabled={busy}
              onClick={() => update.mutate(base)}>
              As soon as possible{d?.asapEta ? ` · ${d.asapEta}` : ""}
            </Button>
          )}
          {d?.priority && (
            <Button size="sm" variant={ch.priority ? "default" : "outline"} disabled={busy}
              onClick={() => update.mutate({ ...base, priority: true })}>
              <Zap /> {d.priority.title}{d.priority.message ? ` · ${d.priority.message}` : ""}
            </Button>
          )}
        </div>
        {slotsByDay.size > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Or schedule a delivery window</p>
            {[...slotsByDay].map(([day, slots]) => (
              <div key={day} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-2">
                <span className="pt-1.5 text-xs font-medium">{c.day(slots[0]?.start ?? slots[0]?.iso) || day}</span>
                <div className="flex flex-wrap gap-1.5">
                  {slots.map((s) => (
                    <Button key={s.iso} size="sm" variant={ch.scheduledTime === s.iso ? "default" : "outline"} disabled={busy}
                      onClick={() => update.mutate({ ...base, scheduledTime: s.iso, scheduledLabel: `${c.day(s.start ?? s.iso)} ${s.label}` })}>
                      {s.label}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {busy && <p className="text-xs text-muted-foreground">Updating price…</p>}
      </section>

      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><CreditCard className="size-4" /> Payment</h3>
        {account.data && account.data.cards.length > 0 ? (
          <>
            <select aria-label="Card to charge" className="h-9 w-full rounded-md border bg-background px-3 text-sm" disabled={busy || setDefault.isPending}
              value={o.cardId ?? account.data.cards.find((k) => ch.scheduledTime ? k.isDefault : k.name === o.cardName)?.id ?? account.data.cards.find((k) => k.isDefault)?.id ?? ""}
              onChange={async (e) => {
                const cardId = e.target.value;
                if (ch.scheduledTime) {
                  // Scheduled orders always charge the DoorDash default, so switch the default first.
                  await setDefault.mutateAsync({ kind: "card", id: cardId });
                  await account.refetch();
                  update.mutate({ ...base, scheduledTime: ch.scheduledTime, ...(ch.scheduledLabel ? { scheduledLabel: ch.scheduledLabel } : {}) });
                } else update.mutate({ ...base, cardId, ...(ch.priority ? { priority: true } : {}) });
              }}>
              {account.data.cards.map((k) => <option key={k.id} value={k.id}>{k.name}{k.isDefault ? " (default)" : ""}</option>)}
            </select>
            {ch.scheduledTime && <p className="text-xs text-muted-foreground">Scheduled orders charge your DoorDash default card, so picking a card here also makes it your default.</p>}
          </>
        ) : (
          <p className="text-sm">{account.isLoading ? "Loading your saved cards…" : (o.cardName ?? "Your default DoorDash payment method")}</p>
        )}
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Use my DoorDash credits{o.credits ? ` (${o.credits} applied)` : ""}</span>
          <Switch checked={!ch.noCredits} disabled={busy} onCheckedChange={(on) => update.mutate({ ...base, ...(on ? {} : { noCredits: true }), ...(ch.scheduledTime ? { scheduledTime: ch.scheduledTime, ...(ch.scheduledLabel ? { scheduledLabel: ch.scheduledLabel } : {}) } : {}), ...(ch.priority ? { priority: true } : {}) })} />
        </label>
      </section>

      <section className="space-y-1 text-sm">
        {o.breakdown?.map((b) => <p key={b.label} className="flex justify-between gap-2 text-muted-foreground"><span>{b.label}</span><span>{b.amount}</span></p>)}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {o.dashpass && <Badge variant="secondary">DashPass applied</Badge>}
          {o.promos?.map((p) => <Badge key={p} variant="secondary">{p}</Badge>)}
        </div>
      </section>

      {!pickup && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Dasher tip</h3>
          <div className="flex flex-wrap gap-1.5">
            {(o.tipOptions ?? []).map((t) => (
              <Button key={t.cents} size="sm" variant={!custom && tipCents === t.cents ? "default" : "outline"} onClick={() => { setCustom(false); setTipCents(t.cents); }}>
                {dollars(t.cents)}{t.percent !== undefined ? ` · ${t.percent}%` : ""}
              </Button>
            ))}
            <Button size="sm" variant={!custom && tipCents === 0 ? "default" : "outline"} onClick={() => { setCustom(false); setTipCents(0); }}>No tip</Button>
            <Button size="sm" variant={custom ? "default" : "outline"} onClick={() => setCustom(true)}>Other</Button>
          </div>
          {custom && (
            <Input aria-label="Dasher tip in dollars" type="number" min="0" step="0.5" className="w-28" defaultValue={(tipCents / 100).toFixed(2)}
              onChange={(e) => setTipCents(Math.max(0, Math.round((Number(e.target.value) || 0) * 100)))} />
          )}
        </section>
      )}

      {o.pinRequired && (
        <label className="flex items-start gap-2 rounded-lg bg-accent/15 p-3 text-sm">
          <input type="checkbox" className="mt-1" checked={pinOk} onChange={(e) => setPinOk(e.target.checked)} />
          <span><KeyRound className="mr-1 inline size-4" />This order needs a PIN at handoff — no contactless drop-off. You'll find the PIN on the order tracking page in the DoorDash app. I'm OK with that.</span>
        </label>
      )}

      <div className="space-y-2 rounded-xl border p-3">
        <p className="flex items-baseline justify-between gap-2">
          <span className="text-sm text-muted-foreground">Total</span>
          <span className="font-display text-2xl font-bold">{o.total} <span className="font-sans text-sm font-normal text-muted-foreground">+ {dollars(pickup ? 0 : tipCents)} tip</span></span>
        </p>
        <p className="text-xs text-muted-foreground">
          {ch.scheduledTime ? `Delivers ${ch.scheduledLabel ?? "at the chosen time"}` : ch.priority ? "Priority delivery" : `Delivers ASAP${d?.asapEta ? `, about ${d.asapEta}` : ""}`}
          {o.address ? ` to ${o.address}` : ""}.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button className="min-w-0 flex-1" disabled={approve.isPending || busy || blocked} onClick={() => approve.mutate({ id: o.id, tipCents: pickup ? 0 : tipCents })}>
            <Check /> {approve.isPending ? "Placing order…" : `Place order on ${o.cardName ?? "default card"}`}
          </Button>
          <Button variant="outline" disabled={dismiss.isPending} onClick={() => dismiss.mutate({ id: o.id })}>Discard</Button>
        </div>
        <p className="text-xs text-muted-foreground">This places a real DoorDash order and charges the card right away.</p>
      </div>
    </div>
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
