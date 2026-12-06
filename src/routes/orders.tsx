import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { approveOrder, dismissOrder } from "@/lib/app.functions";
import type { OrderStatus } from "@/lib/meals";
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
  draft: "Draft", building: "Building cart", preview: "Waiting for your OK", submitting: "Placing", placed: "Ordered", failed: "Failed",
};

function OrdersPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const approve = useAction(approveOrder, "Order placed on DoorDash");
  const dismiss = useAction(dismissOrder);

  return (
    <div className="space-y-5">
      <h1 className="font-display text-3xl font-bold">Orders</h1>
      {data.orders.length === 0 && <p className="text-sm text-muted-foreground">No orders yet. Build a cart from your shopping list.</p>}
      <ul className="space-y-3">
        {data.orders.map((o) => {
          const items = o.lines.filter((l) => l.include);
          return (
            <li key={o.id} className="rounded-2xl border bg-card p-4">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{o.storeName ?? "DoorDash"}</p>
                  <p className="text-xs text-muted-foreground">{new Date(o.createdAt).toLocaleString()} · {items.length} items</p>
                </div>
                <Badge variant={o.status === "failed" ? "destructive" : o.status === "placed" ? "default" : "secondary"}>{LABEL[o.status]}</Badge>
              </div>
              {o.total && <p className="mt-3 font-display text-2xl font-bold">{o.total}</p>}
              <p className="mt-2 line-clamp-2 text-sm capitalize text-muted-foreground">{items.map((l) => l.name).join(", ")}</p>
              {o.ddOrderId && <p className="mt-2 text-xs text-muted-foreground">DoorDash order {o.ddOrderId}</p>}
              {o.status === "failed" && <p className="mt-2 rounded-lg bg-destructive/10 p-2 text-xs text-destructive">{o.log.at(-1)}</p>}
              {(o.status === "preview" || o.status === "failed") && (
                <div className="mt-4 flex gap-2">
                  {o.status === "preview" && (
                    <Button className="flex-1" disabled={approve.isPending} onClick={() => approve.mutate({ id: o.id })}>
                      {approve.isPending ? "Placing order…" : `Approve & order ${o.total ?? ""}`}
                    </Button>
                  )}
                  <Button variant="outline" disabled={dismiss.isPending} onClick={() => dismiss.mutate({ id: o.id })}>Discard</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
