import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ChefHat, Pencil, Heart, Check, Clock, CookingPot, ExternalLink, Flame, Loader2, Plus, RefreshCw, Search, Sheet, Tag, Ticket } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import { getDoorDashStatus, getPromos, getRecipe, startPriceCheck, toggleFavorite, toggleMeal } from "@/lib/app.functions";
import { buildShoppingList, filterRecipes, fmtQty, norm, recipeCost, type CookMethod, type MealType, type Recipe, type RecipeCost } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { StoreSearch } from "@/components/store-search";

const SORTS = { recommended: "Recommended", time: "Cook time", cost: "Lowest cost", savings: "Biggest savings" } as const;
type Sort = keyof typeof SORTS;
const METHODS: Record<CookMethod, { label: string; icon: typeof CookingPot }> = {
  "one-pot": { label: "One pot", icon: CookingPot },
  "slow-cooker": { label: "Crock pot", icon: Flame },
  "sheet-pan": { label: "Sheet pan", icon: Sheet },
};
type Search = { meal?: MealType | undefined; sort?: Sort | undefined; method?: CookMethod | undefined; quick?: boolean | undefined; sale?: boolean | undefined; q?: string | undefined; fav?: boolean | undefined; mine?: boolean | undefined };

export const Route = createFileRoute("/")({
  validateSearch: (s: Record<string, unknown>): Search => {
    const sort = s["sort"]; const method = s["method"]; const q = s["q"];
    return {
      ...(s["meal"] === "lunch" ? { meal: "lunch" as const } : {}),
      ...(typeof sort === "string" && sort in SORTS && sort !== "recommended" ? { sort: sort as Sort } : {}),
      ...(typeof method === "string" && method in METHODS ? { method: method as CookMethod } : {}),
      ...(s["quick"] === true || s["quick"] === "true" ? { quick: true } : {}),
      ...(s["sale"] === true || s["sale"] === "true" ? { sale: true } : {}),
      ...(s["mine"] === true || s["mine"] === "true" ? { mine: true } : {}),
      ...(s["fav"] === true || s["fav"] === "true" ? { fav: true } : {}),
      ...(typeof q === "string" && q ? { q: q.slice(0, 60) } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "This week's meals — Pantry & Plate" },
      { name: "description", content: "Plan lunches and dinners from real recipes, priced at your DoorDash store with this week's sales." },
      { property: "og:title", content: "This week's meals — Pantry & Plate" },
      { property: "og:description", content: "Plan lunches and dinners from real recipes, priced at your DoorDash store with this week's sales." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: MealsPage,
});

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const STALE_MS = 3 * 864e5;

function MealsPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const raw = Route.useSearch();
  const search = { ...raw, meal: raw.meal ?? "dinner", sort: raw.sort ?? "recommended" };
  const navigate = Route.useNavigate();
  const set = (patch: Partial<Search>) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });
  const toggle = useAction(toggleMeal);
  const fave = useAction(toggleFavorite);
  const favs = new Set(data.favorites);
  // Store search waits until typing pauses, so each keystroke isn't a DoorDash call.
  const [storeQ, setStoreQ] = useState((raw.q ?? "").trim());
  useEffect(() => { const t = setTimeout(() => setStoreQ((raw.q ?? "").trim()), 800); return () => clearTimeout(t); }, [raw.q]);
  const check = useAction(startPriceCheck);
  const dd = useQuery({ queryKey: ["dd-status"], queryFn: () => getDoorDashStatus() });
  const promos = useQuery({ queryKey: ["promos", data.prices.storeId ?? ""], queryFn: () => getPromos(), enabled: dd.data?.ok === true });
  const [openId, setOpenId] = useState<string>();
  const s = data.settings;
  const prices = data.prices;
  const running = prices.status === "running";
  const hasPrices = Object.keys(prices.items).length > 0;

  // Keep prices fresh: check automatically when signed in and older than 3 days; poll while running.
  useEffect(() => {
    if (dd.data?.ok && !running && (!prices.checkedAt || Date.now() - Date.parse(prices.checkedAt) > STALE_MS) && prices.status !== "error") check.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dd.data?.ok]);
  const { refetch: refetchState } = useQuery(stateQuery);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void refetchState(), 3000);
    return () => clearInterval(t);
  }, [running, refetchState]);

  const allowed = filterRecipes(data.recipes, s);
  const costs = useMemo(() => new Map(allowed.map((r) => [r.id, recipeCost(r, prices.items, data.pantry, s.householdServings)])), [allowed, prices.items, data.pantry, s.householdServings]);
  const chosen = data.recipes.filter((r) => data.selected.includes(r.id));
  const dinners = chosen.filter((r) => r.meal === "dinner").length;
  const lunches = chosen.filter((r) => r.meal === "lunch").length;

  // Week estimate prices the combined list, so shared ingredients count once.
  const week = useMemo(() => {
    const list = buildShoppingList(chosen, data.pantry, s.householdServings);
    const combo: Recipe = { id: "week", name: "", meal: "dinner", tags: [], methods: [], minutes: 0, servings: s.householdServings, ingredients: list };
    return recipeCost(combo, prices.items, [], s.householdServings);
  }, [chosen, data.pantry, s.householdServings, prices.items]);

  const q = norm(search.q ?? "");
  let shown = allowed.filter((r) => r.meal === search.meal
    && (!search.method || r.methods.includes(search.method))
    && (!search.quick || r.minutes <= 30)
    && (!search.fav || favs.has(r.id))
    && (!search.mine || !!r.custom)
    && (!search.sale || (costs.get(r.id)?.saleCents ?? 0) > 0)
    && (!q || norm(r.name).includes(q) || (r.cuisine && norm(r.cuisine).includes(q)) || r.ingredients.some((i) => norm(i.name).includes(q))));
  const c = (r: Recipe) => costs.get(r.id)!;
  const perServing = (r: Recipe) => (c(r).priced ? c(r).cents / s.householdServings : Infinity);
  if (search.sort === "time") shown = [...shown].sort((a, b) => a.minutes - b.minutes);
  else if (search.sort === "cost") shown = [...shown].sort((a, b) => perServing(a) - perServing(b));
  else if (search.sort === "savings") shown = [...shown].sort((a, b) => c(b).saleCents - c(a).saleCents);
  else shown = [...shown].sort((a, b) => Number(favs.has(b.id)) - Number(favs.has(a.id)) || (c(b).saleCents > 0 ? 1 : 0) - (c(a).saleCents > 0 ? 1 : 0) || c(b).covered - c(a).covered || a.minutes - b.minutes);

  const onSale = allowed.filter((r) => c(r).saleCents > 0).sort((a, b) => c(b).saleCents - c(a).saleCents).slice(0, 8);
  const open = data.recipes.find((r) => r.id === openId);
  const goal = search.meal === "dinner" ? s.mealsPerWeek : s.lunchesPerWeek;
  const pickedHere = search.meal === "dinner" ? dinners : lunches;

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-primary p-6 text-primary-foreground">
        <p className="text-sm opacity-80">Week of {new Date(data.week + "T00:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric" })}</p>
        <h1 className="mt-1 font-display text-3xl font-bold leading-tight">
          {dinners >= s.mealsPerWeek && lunches >= s.lunchesPerWeek ? "Your week is planned." : "Plan this week's meals"}
        </h1>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Progress label="Dinners" n={dinners} goal={s.mealsPerWeek} />
          <Progress label="Lunches" n={lunches} goal={s.lunchesPerWeek} />
        </div>
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <p className="min-w-0 text-sm opacity-90" data-testid="week-estimate">
            {chosen.length === 0 ? "Pick meals below." : hasPrices
              ? <>Groceries about <strong>{usd(week.cents)}</strong>{week.saleCents > 0 && <> · saving <strong>{usd(week.saleCents)}</strong> on sales</>}{week.missing > 0 && ` · ${week.missing} items not priced`}</>
              : `${chosen.length} meals chosen`}
          </p>
          {chosen.length > 0 && <Button asChild variant="secondary" size="sm" className="shrink-0"><Link to="/shopping">Shopping list</Link></Button>}
        </div>
      </section>

      {dd.data && !dd.data.ok && (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-semibold">Connect DoorDash to see prices and order</p>
            <p className="text-sm text-muted-foreground">{dd.data.message ?? "You're not signed in yet."}</p>
          </div>
          <Button asChild className="shrink-0"><Link to="/settings" hash="doordash">Sign in to DoorDash</Link></Button>
        </div>
      )}
      {data.mock && <p className="rounded-xl border border-dashed bg-muted px-4 py-3 text-sm text-muted-foreground">Test mode: the DoorDash CLI isn't installed here, so prices, sales and orders are simulated.</p>}

      <section className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border bg-card p-4 text-sm" aria-label="Prices">
        <div className="min-w-0">
          {running ? (
            <p className="flex items-center gap-2"><Loader2 className="size-4 shrink-0 animate-spin" /> {prices.progress ?? "Checking DoorDash prices…"}</p>
          ) : prices.status === "error" ? (
            <p className="text-destructive">Price check failed: {prices.error}</p>
          ) : hasPrices ? (
            <p>Prices and sales from <strong>{prices.storeName || "your store"}</strong>, checked <ClientTime iso={prices.checkedAt} />. Cheaper store-brand picks are used where found.</p>
          ) : (
            <p className="text-muted-foreground">Check DoorDash for this week's prices and sales to see what each meal costs.</p>
          )}
        </div>
        <Button size="sm" variant="outline" className="shrink-0" disabled={running || check.isPending || dd.data?.ok === false} onClick={() => check.mutate(undefined)}>
          <RefreshCw className={cn(running && "animate-spin")} /> {hasPrices ? "Refresh" : "Check prices"}
        </Button>
      </section>

      {promos.data && promos.data.promos.length > 0 && (
        <section className="space-y-2" aria-label="Coupons">
          <h2 className="flex items-center gap-1.5 font-display text-lg font-semibold"><Ticket className="size-5 text-accent" /> Coupons at {promos.data.storeName || "your store"}</h2>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {promos.data.promos.map((p) => (
              <li key={p.code} className="min-w-56 shrink-0 rounded-xl border border-dashed border-accent bg-accent/10 p-3 text-sm">
                <p className="font-semibold">{p.title ?? p.code}</p>
                {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
                <p className="mt-1 text-xs">Apply it in your Cart before checkout.</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {onSale.length > 0 && (
        <section className="space-y-2" aria-label="On sale this week">
          <h2 className="flex items-center gap-1.5 font-display text-lg font-semibold"><Tag className="size-5 text-accent" /> On sale this week</h2>
          <ul className="flex gap-3 overflow-x-auto pb-1">
            {onSale.map((r) => (
              <li key={r.id} className="w-44 shrink-0">
                <button type="button" onClick={() => setOpenId(r.id)} className="w-full overflow-hidden rounded-xl border bg-card text-left">
                  <RecipeImage recipe={r} className="aspect-[4/3]" />
                  <div className="p-2">
                    <p className="line-clamp-1 text-sm font-medium">{r.name}</p>
                    <p className="text-xs font-semibold text-accent">Save {usd(c(r).saleCents)}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Meal">
          {(["dinner", "lunch"] as const).map((m) => (
            <button key={m} role="tab" aria-selected={search.meal === m} onClick={() => set({ meal: m })}
              className={cn("rounded-lg py-2 text-sm font-medium", search.meal === m ? "bg-card shadow-sm" : "text-muted-foreground")}>
              {m === "dinner" ? `Dinner · ${dinners}/${s.mealsPerWeek}` : `Lunch · ${lunches}/${s.lunchesPerWeek}`}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search recipes" placeholder="Search recipes, cuisines or ingredients" className="pl-9" defaultValue={search.q ?? ""}
                onChange={(e) => set({ q: e.target.value || undefined })} />
            </div>
            <select aria-label="Sort by" className="h-9 rounded-md border bg-background px-2 text-sm" value={search.sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k} disabled={(k === "cost" || k === "savings") && !hasPrices}>{v}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-1.5" aria-label="Filters">
            <Chip on={!!search.mine} onClick={() => set({ mine: search.mine ? undefined : true })}><ChefHat className="size-3.5" /> My recipes</Chip>
            <Chip on={!!search.fav} onClick={() => set({ fav: search.fav ? undefined : true })}><Heart className={cn("size-3.5", search.fav && "fill-current")} /> Favorites{favs.size ? ` (${favs.size})` : ""}</Chip>
            {(Object.keys(METHODS) as CookMethod[]).map((m) => {
              const { label, icon: Icon } = METHODS[m];
              return <Chip key={m} on={search.method === m} onClick={() => set({ method: search.method === m ? undefined : m })}><Icon className="size-3.5" /> {label}</Chip>;
            })}
            <Chip on={!!search.quick} onClick={() => set({ quick: search.quick ? undefined : true })}><Clock className="size-3.5" /> 30 min or less</Chip>
            <Chip on={!!search.sale} disabled={!hasPrices} onClick={() => set({ sale: search.sale ? undefined : true })}><Tag className="size-3.5" /> On sale</Chip>
          </div>
        </div>

        <p className="text-sm text-muted-foreground">
          {pickedHere >= goal ? `You've picked ${pickedHere} ${search.meal}s.` : `Pick ${goal - pickedHere} more ${search.meal}${goal - pickedHere === 1 ? "" : "s"}.`} {shown.length} recipes
        </p>

        {search.fav && shown.some((r) => !data.selected.includes(r.id)) && (
          <Button variant="outline" disabled={toggle.isPending} onClick={async () => { for (const r of shown) if (!data.selected.includes(r.id)) await toggle.mutateAsync({ recipeId: r.id }); }}>
            <Plus /> Add all favorite {search.meal}s to this week
          </Button>
        )}
        {search.fav && favs.size === 0 && <p className="text-sm text-muted-foreground">Tap the heart on a recipe to save it here for future weeks.</p>}
        <Button asChild variant="outline" size="sm"><Link to="/my-recipe"><Plus /> New recipe</Link></Button>
        {shown.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">No recipes match. Clear a filter{allowed.length < data.recipes.length ? " or loosen your diet in Settings" : ""}.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2" aria-label="Recipes">
            {shown.map((r) => (
              <RecipeCard key={r.id} recipe={r} cost={c(r)} servings={s.householdServings} hasPrices={hasPrices}
                on={data.selected.includes(r.id)} busy={toggle.isPending} fav={favs.has(r.id)} onFav={() => fave.mutate({ recipeId: r.id })}
                onToggle={() => toggle.mutate({ recipeId: r.id })} onOpen={() => setOpenId(r.id)} />
            ))}
          </ul>
        )}
      </section>

      {storeQ.length >= 2 && (
        data.settings.storeId
          ? <StoreSearch key={storeQ} disabled={false} order={data.orders.find((o) => o.status === "preview")} storeName={data.settings.storeQuery} initialQuery={storeQ} title={`Items at the store matching "${storeQ}"`} />
          : <p className="text-sm text-muted-foreground">To search the store for individual items, <Link to="/settings" className="underline">pick your grocery store in Settings</Link>.</p>
      )}

      <RecipeDialog recipe={open} cost={open ? costs.get(open.id) : undefined} on={!!open && data.selected.includes(open.id)} busy={toggle.isPending} fav={!!open && favs.has(open.id)} onFav={() => open && fave.mutate({ recipeId: open.id })}
        onToggle={() => open && toggle.mutate({ recipeId: open.id })} onClose={() => setOpenId(undefined)} />
    </div>
  );
}

function Progress({ label, n, goal }: { label: string; n: number; goal: number }) {
  return (
    <div>
      <p className="flex justify-between text-xs opacity-90"><span>{label}</span><span>{n} of {goal}</span></p>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-primary-foreground/20">
        <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${goal ? Math.min(100, (n / goal) * 100) : n ? 100 : 0}%` }} />
      </div>
    </div>
  );
}

function Chip({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick}
      className={cn("inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium disabled:opacity-50", on ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
      {children}
    </button>
  );
}

function ClientTime({ iso }: { iso?: string | undefined }) {
  const [t, setT] = useState("");
  useEffect(() => { if (iso) setT(new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })); }, [iso]);
  return <span>{t}</span>;
}

function RecipeImage({ recipe: r, className }: { recipe: Recipe; className?: string }) {
  return r.image ? (
    <img src={r.image.includes("themealdb.com/images/media/meals") ? `${r.image}/medium` : r.image} alt={r.name} width={500} height={375} loading="lazy" className={cn("w-full bg-muted object-cover", className)} />
  ) : (
    <div className={cn("grid w-full place-items-center bg-muted text-muted-foreground", className)}><CookingPot className="size-8" /></div>
  );
}

function MethodBadges({ recipe: r }: { recipe: Recipe }) {
  return <>{r.methods.map((m) => <Badge key={m} variant="secondary">{METHODS[m].label}</Badge>)}</>;
}

function RecipeCard({ recipe: r, cost, servings, hasPrices, on, busy, fav, onFav, onToggle, onOpen }: { recipe: Recipe; cost: RecipeCost; servings: number; hasPrices: boolean; on: boolean; busy: boolean; fav: boolean; onFav: () => void; onToggle: () => void; onOpen: () => void }) {
  return (
    <li className={cn("overflow-hidden rounded-2xl border bg-card transition-colors", on && "border-primary ring-2 ring-primary/30")}>
      <button type="button" onClick={onOpen} className="relative block w-full text-left" aria-label={`View ${r.name}`}>
        <RecipeImage recipe={r} className="aspect-[4/3]" />
        {cost.saleCents > 0 && <span className="absolute left-2 top-2 rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-accent-foreground">Save {usd(cost.saleCents)}</span>}
      </button>
      <div className="relative space-y-2 p-4">
        <FavButton fav={fav} name={r.name} onClick={onFav} className="absolute -top-12 right-3" />
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <button type="button" onClick={onOpen} className="text-left font-medium leading-snug">{r.name}</button>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1"><Clock className="size-3.5" /> {r.minutes >= 120 ? `${Math.round(r.minutes / 60)} hr` : `${r.minutes} min`}</span>
              {r.cuisine && <span>{r.cuisine}</span>}
            </p>
          </div>
          <Button size="icon" variant={on ? "default" : "outline"} className="shrink-0 rounded-full" aria-pressed={on} aria-label={on ? `Remove ${r.name} from this week` : `Add ${r.name} to this week`} disabled={busy} onClick={onToggle}>
            {on ? <Check /> : <Plus />}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <MethodBadges recipe={r} />
          {hasPrices && cost.priced > 0 && <span className="text-xs font-medium">{usd(cost.cents / servings)}/serving · {usd(cost.cents)} total</span>}
          {cost.covered > 0 && <span className="text-xs text-muted-foreground">· {cost.covered} in pantry</span>}
        </div>
      </div>
    </li>
  );
}

function RecipeDialog({ recipe: r, cost, on, busy, fav, onFav, onToggle, onClose }: { recipe?: Recipe | undefined; cost?: RecipeCost | undefined; on: boolean; busy: boolean; fav: boolean; onFav: () => void; onToggle: () => void; onClose: () => void }) {
  const { data } = useSuspenseQuery(stateQuery);
  const full = useQuery({ queryKey: ["recipe", r?.id], queryFn: () => getRecipe({ data: { id: r!.id } }), enabled: !!r });
  const s = data.settings;
  const need = r ? new Set(buildShoppingList([r], data.pantry, s.householdServings).map((i) => norm(i.name))) : new Set<string>();
  const scale = r ? s.householdServings / (r.servings || 1) : 1;
  return (
    <Dialog open={!!r} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-xl">
        {r && (
          <>
            <RecipeImage recipe={r} className="aspect-[16/9]" />
            <div className="space-y-4 p-5">
              <DialogHeader>
                <DialogTitle className="font-display text-2xl">{r.name}</DialogTitle>
                <DialogDescription>
                  {r.minutes >= 120 ? `${Math.round(r.minutes / 60)} hours` : `${r.minutes} minutes`} · {r.cuisine} · scaled to {s.householdServings} servings
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-wrap gap-1.5"><MethodBadges recipe={r} />{r.tags.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}</div>
              {cost && cost.priced > 0 && (
                <p className="rounded-xl bg-muted p-3 text-sm">
                  About <strong>{usd(cost.cents)}</strong> to buy ({usd(cost.cents / s.householdServings)}/serving)
                  {cost.saleCents > 0 && <> · <span className="font-semibold text-accent">saves {usd(cost.saleCents)} on sale items</span></>}
                </p>
              )}
              <section>
                <h3 className="mb-1 font-semibold">Ingredients</h3>
                <ul className="divide-y text-sm">
                  {r.ingredients.map((i) => {
                    const p = data.prices.items[norm(i.name)];
                    const have = !i.staple && !need.has(norm(i.name));
                    return (
                      <li key={`${i.name}-${i.unit}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
                        <span className="min-w-0">
                          <span className="capitalize">{i.name}</span> <span className="text-muted-foreground">{i.unit === "to taste" ? "to taste" : `${fmtQty(Math.round(i.qty * scale * 100) / 100)} ${i.unit}`}</span>
                          {p && !i.staple && !have && <span className="block text-xs text-muted-foreground">{p.name}{p.swappedFrom ? " (cheaper pick)" : ""}</span>}
                        </span>
                        <span className="text-right text-xs">
                          {i.staple ? <span className="text-muted-foreground">staple</span>
                            : have ? <span className="text-primary">in pantry</span>
                            : p ? <>{p.originalCents && <s className="mr-1 text-muted-foreground">{usd(p.originalCents)}</s>}<span className={cn(p.originalCents && "font-semibold text-accent")}>{usd(p.cents)}</span></>
                            : ""}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
              <section>
                <h3 className="mb-1 font-semibold">Method</h3>
                {full.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : (
                  <ol className="list-decimal space-y-2 pl-5 text-sm">{(full.data?.steps ?? []).map((st, i) => <li key={i}>{st}</li>)}</ol>
                )}
              </section>
              <div className="flex flex-col gap-2 sm:flex-row">
                {r.custom && <Button asChild variant="outline"><Link to="/my-recipe" search={{ id: r.id }}><Pencil /> Edit</Link></Button>}
                <Button variant="outline" aria-pressed={fav} onClick={onFav}><Heart className={cn(fav && "fill-current text-accent")} /> {fav ? "Favorited" : "Favorite"}</Button>
                <Button className="flex-1" disabled={busy} onClick={onToggle}>{on ? <><Check /> In this week's plan</> : <><Plus /> Add to this week</>}</Button>
                {r.source && <Button variant="outline" asChild><a href={r.source} target="_blank" rel="noreferrer"><ExternalLink /> Original recipe</a></Button>}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FavButton({ fav, name, onClick, className }: { fav: boolean; name: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={fav} aria-label={fav ? `Remove ${name} from favorites` : `Favorite ${name}`}
      className={cn("grid size-9 place-items-center rounded-full bg-background/90 shadow-sm backdrop-blur-sm transition-colors hover:bg-background", className)}>
      <Heart className={cn("size-4", fav ? "fill-accent text-accent" : "text-foreground")} />
    </button>
  );
}
