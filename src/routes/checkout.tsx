import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CheckoutPanel } from "@/components/checkout";
import { fmtQty } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [
      { title: "Checkout — Pantry & Plate" },
      { name: "description", content: "Pick delivery time, payment and tip, then place your DoorDash order." },
      { property: "og:title", content: "Checkout — Pantry & Plate" },
      { property: "og:description", content: "Pick delivery time, payment and tip, then place your DoorDash order." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: CheckoutPage,
});

function CheckoutPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const navigate = useNavigate();
  const o = data.orders.find((x) => x.status === "preview");
  const lines = o?.cartLines ?? [];

  if (!o || lines.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-3xl font-bold">Checkout</h1>
        <p className="text-sm text-muted-foreground">There's nothing to check out right now.</p>
        <Button asChild><Link to="/cart">Go to cart</Link></Button>
      </div>
    );
  }
  const count = lines.reduce((a, l) => a + (l.unit ? 1 : l.quantity), 0);
  return (
    <div className="space-y-5">
      <Link to="/cart" className="inline-flex items-center gap-1 text-sm text-primary"><ArrowLeft className="size-4" /> Back to cart</Link>
      <h1 className="font-display text-3xl font-bold">Checkout</h1>
      <details className="rounded-xl bg-muted/60 p-3 text-sm">
        <summary className="cursor-pointer font-medium">{fmtQty(count)} items from {o.storeName ?? "DoorDash"}</summary>
        <ul className="mt-2 divide-y">
          {lines.map((l) => (
            <li key={l.lineId} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-2 py-1.5">
              <span className="font-medium tabular-nums">{fmtQty(l.quantity)}{l.unit ? ` ${l.unit}` : "×"}</span>
              <span className="min-w-0">{l.name}</span>
            </li>
          ))}
        </ul>
        <Link to="/cart" className="mt-2 inline-block text-xs text-primary underline">Edit cart</Link>
      </details>
      <CheckoutPanel order={o} onPlaced={() => navigate({ to: "/orders" })} />
    </div>
  );
}
