import { useHydrated } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, Clock, CreditCard, KeyRound, Zap } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAction } from "@/hooks/use-action";
import { approveOrder, getDoorDashAccount, setDoorDashDefault, updatePreview } from "@/lib/app.functions";
import type { Order } from "@/lib/meals";

export const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Times render after hydration so server and browser timezones can't disagree. */
export function useClock() {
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

export function CheckoutPanel({ order: o, onPlaced }: { order: Order; onPlaced: () => void }) {
  const c = useClock();
  const approve = useAction(approveOrder);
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
          <Button className="min-w-0 flex-1" disabled={approve.isPending || busy || blocked} onClick={() => approve.mutate({ id: o.id, tipCents: pickup ? 0 : tipCents }, { onSuccess: onPlaced })}>
            <Check /> {approve.isPending ? "Placing order…" : `Place order on ${o.cardName ?? "default card"}`}
          </Button>
        </div>
        {o.checkoutUrl && (
          <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
            {o.log.at(-1)}{" "}
            <a className="font-medium underline" href={o.checkoutUrl} target="_blank" rel="noreferrer">Finish this order in DoorDash</a>
          </p>
        )}
        <p className="text-xs text-muted-foreground">This places a real DoorDash order and charges the card right away.</p>
      </div>
    </div>
  );
}

