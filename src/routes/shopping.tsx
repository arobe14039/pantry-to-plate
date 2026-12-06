import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAction } from "@/hooks/use-action";
import { createOrder } from "@/lib/app.functions";
import { buildShoppingList, fmtQty, type OrderLine } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";

export const Route = createFileRoute("/shopping")({
  head: () => ({
    meta: [
      { title: "Shopping list — Pantry & Plate" },
      { name: "description", content: "Everything this week's meals need that your pantry doesn't have." },
      { property: "og:title", content: "Shopping list — Pantry & Plate" },
      { property: "og:description", content: "Everything this week's meals need that your pantry doesn't have." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: ShoppingPage,
});

function ShoppingPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const navigate = useNavigate();
  const order = useAction(createOrder);
  const chosen = data.recipes.filter((r) => data.selected.includes(r.id));
  const list = useMemo(
    () => buildShoppingList(chosen, data.pantry, data.settings.householdServings),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.selected.join(","), JSON.stringify(data.pantry), data.settings.householdServings],
  );
  const [lines, setLines] = useState<OrderLine[]>([]);
  useEffect(() => setLines(list.map((l) => ({ ...l, include: true }))), [list]);
  const count = lines.filter((l) => l.include).length;

  if (chosen.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-3xl font-bold">Shopping list</h1>
        <p className="text-muted-foreground">Pick some meals first.</p>
        <Button asChild><Link to="/">Choose meals</Link></Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl font-bold">Shopping list</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          For {chosen.map((c) => c.name).join(", ")} · {data.settings.householdServings} servings each, minus your pantry.
        </p>
      </div>
      {lines.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">Your pantry already covers everything. Nothing to order.</p>
      ) : (
        <>
          <ul className="divide-y rounded-2xl border bg-card">
            {lines.map((l, i) => (
              <li key={`${l.name}|${l.unit}`}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                  <Checkbox
                    checked={l.include}
                    onCheckedChange={(v) => setLines((prev) => prev.map((x, j) => (j === i ? { ...x, include: v === true } : x)))}
                  />
                  <span className={`min-w-0 flex-1 capitalize ${l.include ? "" : "text-muted-foreground line-through"}`}>{l.name}</span>
                  <span className="shrink-0 text-sm text-muted-foreground">{fmtQty(l.qty)} {l.unit}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Untick anything you'd rather not order. You'll see DoorDash's real price before anything is bought.</p>
          <p className="text-xs font-medium" data-testid="cart-store">
            Store: {data.settings.storeId ? data.settings.storeQuery || "your chosen store" : data.settings.storeQuery && data.settings.storeQuery !== "grocery" ? `a store named “${data.settings.storeQuery}”` : "DoorDash picks a nearby grocery store"}{" "}
            <Link to="/settings" hash="doordash" className="text-primary underline">Change</Link>
          </p>
          <Button
            size="lg"
            className="w-full bg-accent text-accent-foreground hover:bg-accent/90"
            disabled={count === 0 || order.isPending}
            onClick={() => order.mutate({ lines }, { onSuccess: () => navigate({ to: "/orders" }) })}
          >
            {order.isPending ? "Building your DoorDash cart…" : `Build DoorDash cart (${count} items)`}
          </Button>
        </>
      )}
    </div>
  );
}
