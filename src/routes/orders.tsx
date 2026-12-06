import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import { approveOrder, dismissOrder, refreshOrder } from "@/lib/app.functions";
import type { Order, OrderStatus } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";

export const Route = createFileRoute("/orders")({
  head: () => ({
    meta: [
      { title: "Orders — Pantry & Plate" },
      { name: "description", content: "Review DoorDash price previews and approve grocery orders." },
      { property: "og:title", content: "Orders — Pantry & Plate" },
      { property: "og:description", content: "Review DoorDash price previews and approve grocery orders." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: OrdersPage,
});

const LABEL: Record<OrderStatus, string> = {
  building: "Building cart", preview: "Waiting for your OK", submitting: "Placing order",
  processing: "DoorDash is processing", placed: "Ordered", completed: "Delivered",
  needs_action: "Finish in DoorDash", cancelled: "Cancelled", failed: "Couldn't build cart",
};
const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;

function OrdersPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const refresh = useAction(refreshOrder);
  const processing = data.orders.filter((o) => o.status === "processing" || o.status === "submitting");
  const ids = processing.map((o) => o.id).join(",");

  // DoorDash asks callers to poll every 15s until an order is placed.
  useEffect(() => {
    if (!ids) return;
    const t = setInterval(() => { for (const id of ids.split(",")) refresh.mutate({ id }); }, 15_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  return (
    <div className="space-y-5">
      <h1 className="font-display text-3xl font-bold">Orders</h1>
      {data.orders.length === 0 && <p className="text-sm text-muted-foreground">No orders yet. Build a cart from your shopping list.</p>}
      <ul className="space-y-3">
        {data.orders.map((o) => <OrderCard key={o.id} order={o} onRefresh={() => refresh.mutate({ id: o.id })} refreshing={refresh.isPending} />)}
      </ul>
    </div>
  );
}

function OrderCard({ order: o, onRefresh, refreshing }: { order: Order; onRefresh: () => void; refreshing: boolean }) {
  const approve = useAction(approveOrder);
  const dismiss = useAction(dismissOrder);
  const [tip, setTip] = useState(((o.suggestedTipCents ?? 0) / 100).toFixed(2));
  const tipCents = Math.max(0, Math.round((Number(tip) || 0) * 100));
  const lastLog = o.log.at(-1);

  return (
    <li className="rounded-2xl border bg-card p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{o.storeName ?? "DoorDash"}</p>
          <p className="text-xs text-muted-foreground">{new Date(o.createdAt).toLocaleString()}</p>
        </div>
        <Badge variant={o.status === "failed" || o.status === "needs_action" ? "destructive" : o.status === "placed" || o.status === "completed" ? "default" : "secondary"}>
          {LABEL[o.status]}
        </Badge>
      </div>

      {o.total && (
        <p className="mt-3 font-display text-2xl font-bold">
          {o.total} <span className="font-sans text-sm font-normal text-muted-foreground">{o.tipCents !== undefined ? `+ ${dollars(o.tipCents)} tip` : "before tip"}</span>
        </p>
      )}

      {o.matched && o.matched.length > 0 && (
        <details className="mt-3 rounded-xl bg-muted/60 p-3 text-sm">
          <summary className="cursor-pointer font-medium">What DoorDash picked ({o.matched.length})</summary>
          <ul className="mt-2 space-y-1">
            {o.matched.map((m) => (
              <li key={`${m.requested}-${m.name}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <span className="min-w-0">{m.quantity} × {m.name} <span className="text-xs text-muted-foreground">for {m.requested}</span></span>
                <span className="text-muted-foreground">{m.price}</span>
              </li>
            ))}
          </ul>
          {o.breakdown && o.breakdown.length > 0 && (
            <ul className="mt-3 space-y-1 border-t pt-2">
              {o.breakdown.map((b) => <li key={b.label} className="flex justify-between gap-2 text-muted-foreground"><span>{b.label}</span><span>{b.amount}</span></li>)}
            </ul>
          )}
        </details>
      )}
      {o.notes && o.notes.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-accent">{o.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      )}
      {(o.address || o.cardName) && (
        <p className="mt-2 text-xs text-muted-foreground">
          {o.address && <>Deliver to {o.address}. </>}
          {o.cardName ? <>Charging {o.cardName}.</> : o.status === "preview" && <>Charges your default DoorDash payment method.</>}
        </p>
      )}
      {o.ddStatus && <p className="mt-2 text-xs text-muted-foreground">DoorDash status: {o.ddStatus.replace(/_/g, " ")}</p>}
      {(o.status === "failed" || o.status === "needs_action") && lastLog && (
        <p className="mt-2 rounded-lg bg-destructive/10 p-2 text-xs text-destructive">{lastLog}</p>
      )}

      {o.status === "preview" && (
        <div className="mt-4 space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <span className="shrink-0">Dasher tip $</span>
            <Input aria-label="Dasher tip in dollars" type="number" min="0" step="0.5" value={tip} onChange={(e) => setTip(e.target.value)} className="w-24" />
            {o.suggestedTipCents !== undefined && <span className="text-xs text-muted-foreground">suggested {dollars(o.suggestedTipCents)}</span>}
          </label>
          <div className="flex gap-2">
            <Button className="flex-1" disabled={approve.isPending} onClick={() => approve.mutate({ id: o.id, tipCents })}>
              {approve.isPending ? "Placing order…" : `Approve & order (${o.total} + ${dollars(tipCents)} tip)`}
            </Button>
            <Button variant="outline" disabled={dismiss.isPending} onClick={() => dismiss.mutate({ id: o.id })}>Discard</Button>
          </div>
          <p className="text-xs text-muted-foreground">This places a real DoorDash order and charges your card.</p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {(o.status === "processing" || o.status === "placed") && (
          <Button size="sm" variant="outline" disabled={refreshing} onClick={onRefresh}><RefreshCw /> Check status</Button>
        )}
        {o.checkoutUrl && (
          <Button size="sm" asChild><a href={o.checkoutUrl} target="_blank" rel="noreferrer"><ExternalLink /> Open in DoorDash</a></Button>
        )}
        {(o.status === "failed" || o.status === "cancelled") && (
          <Button size="sm" variant="outline" disabled={dismiss.isPending} onClick={() => dismiss.mutate({ id: o.id })}>Remove</Button>
        )}
      </div>
    </li>
  );
}
