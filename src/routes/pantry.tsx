import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import { deletePantryItem, savePantryItem } from "@/lib/app.functions";
import { fmtQty } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";

export const Route = createFileRoute("/pantry")({
  head: () => ({
    meta: [
      { title: "Pantry — Pantry & Plate" },
      { name: "description", content: "Keep track of what you already have at home." },
      { property: "og:title", content: "Pantry — Pantry & Plate" },
      { property: "og:description", content: "Keep track of what you already have at home." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: PantryPage,
});

function PantryPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const save = useAction(savePantryItem);
  const del = useAction(deletePantryItem);
  const [name, setName] = useState("");
  const [qty, setQty] = useState("1");
  const [unit, setUnit] = useState("each");
  const [filter, setFilter] = useState("");
  const items = [...data.pantry]
    .filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-5">
      <h1 className="font-display text-3xl font-bold">Pantry</h1>
      <form
        className="grid grid-cols-[minmax(0,1fr)_4.5rem_5.5rem_auto] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          save.mutate({ name, qty: Number(qty) || 0, unit: unit || "each" }, { onSuccess: () => setName("") });
        }}
      >
        <Input aria-label="Item name" placeholder="Add item, e.g. rice" value={name} onChange={(e) => setName(e.target.value)} />
        <Input aria-label="Quantity" type="number" step="any" min="0" value={qty} onChange={(e) => setQty(e.target.value)} />
        <Input aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
        <Button type="submit" disabled={save.isPending}>Add</Button>
      </form>
      <p className="text-xs text-muted-foreground">Use the same unit as recipes (cup, each, lb, can…) so the shopping list can subtract it.</p>
      {data.pantry.length > 6 && <Input placeholder="Search pantry" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">Your pantry is empty. Add what you have, or it fills up when orders are placed.</p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card">
          {items.map((p) => (
            <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium capitalize">{p.name}</p>
                <p className={`text-sm ${p.qty === 0 ? "text-destructive" : "text-muted-foreground"}`}>
                  {p.qty === 0 ? "Out" : `${fmtQty(p.qty)} ${p.unit}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button size="icon" variant="ghost" aria-label={`Less ${p.name}`} onClick={() => save.mutate({ id: p.id, name: p.name, unit: p.unit, qty: Math.max(0, p.qty - 1) })}><Minus /></Button>
                <Button size="icon" variant="ghost" aria-label={`More ${p.name}`} onClick={() => save.mutate({ id: p.id, name: p.name, unit: p.unit, qty: p.qty + 1 })}><Plus /></Button>
                <Button size="sm" variant="outline" onClick={() => save.mutate({ id: p.id, name: p.name, unit: p.unit, qty: 0 })}>Out</Button>
                <Button size="icon" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => del.mutate({ id: p.id })}><Trash2 /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
