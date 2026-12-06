import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Check, Clock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { getDoorDashStatus, toggleMeal } from "@/lib/app.functions";
import { filterRecipes } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "This week's meals — Pantry & Plate" },
      { name: "description", content: "Pick this week's meals from suggestions that fit your diet." },
      { property: "og:title", content: "This week's meals — Pantry & Plate" },
      { property: "og:description", content: "Pick this week's meals from suggestions that fit your diet." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: MealsPage,
});

function MealsPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const toggle = useAction(toggleMeal);
  const dd = useQuery({ queryKey: ["dd-status"], queryFn: () => getDoorDashStatus() });
  const options = filterRecipes(data.recipes, data.settings);
  const goal = data.settings.mealsPerWeek;
  const picked = data.selected.length;
  const weekLabel = new Date(data.week + "T00:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric" });

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-primary p-6 text-primary-foreground">
        <p className="text-sm opacity-80">Week of {weekLabel}</p>
        <h1 className="mt-1 font-display text-3xl font-bold leading-tight">
          {picked >= goal ? "Your week is planned." : `Pick ${goal - picked} more meal${goal - picked === 1 ? "" : "s"}`}
        </h1>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-primary-foreground/20">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.min(100, (picked / goal) * 100)}%` }} />
        </div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-sm opacity-90">{picked} of {goal} chosen</span>
          {picked > 0 && (
            <Button asChild variant="secondary" size="sm">
              <Link to="/shopping">See shopping list</Link>
            </Button>
          )}
        </div>
      </section>

      {dd.data && !dd.data.ok && (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-semibold">Connect DoorDash to order groceries</p>
            <p className="text-sm text-muted-foreground">{dd.data.message ?? "You're not signed in yet."}</p>
          </div>
          <Button asChild className="shrink-0"><Link to="/settings" hash="doordash">Sign in to DoorDash</Link></Button>
        </div>
      )}

      {data.mock && (
        <p className="rounded-xl border border-dashed bg-muted px-4 py-3 text-sm text-muted-foreground">
          Test mode: the DoorDash CLI isn't installed here, so orders are simulated.
        </p>
      )}

      <section>
        <h2 className="mb-3 font-display text-xl font-semibold">Options for you</h2>
        {options.length === 0 ? (
          <p className="text-sm text-muted-foreground">No meals match your diet and dislikes. Loosen them in Settings.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {options.map((r) => {
              const on = data.selected.includes(r.id);
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    disabled={toggle.isPending}
                    onClick={() => toggle.mutate({ recipeId: r.id })}
                    className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-2xl border p-4 text-left transition-colors ${on ? "border-primary bg-secondary" : "bg-card hover:border-primary/40"}`}
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{r.name}</p>
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="size-3.5" /> {r.minutes} min · {r.ingredients.length} ingredients
                      </p>
                      <p className="mt-2 line-clamp-1 text-xs text-muted-foreground">{r.ingredients.map((i) => i.name).join(", ")}</p>
                    </div>
                    <span className={`grid size-8 shrink-0 place-items-center rounded-full ${on ? "bg-primary text-primary-foreground" : "border"}`}>
                      {on ? <Check className="size-4" /> : <Plus className="size-4" />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
