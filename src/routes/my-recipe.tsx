import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { StoreSearch } from "@/components/store-search";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAction } from "@/hooks/use-action";
import { deleteRecipe, getRecipe, saveRecipe } from "@/lib/app.functions";
import type { CookMethod, Ingredient, MealType, StoreItem } from "@/lib/meals";
import { stateQuery } from "@/lib/queries";

export const Route = createFileRoute("/my-recipe")({
  validateSearch: (s: Record<string, unknown>): { id?: string } => (typeof s["id"] === "string" && s["id"] ? { id: s["id"].slice(0, 80) } : {}),
  head: () => ({ meta: [{ title: "My recipe — Pantry & Plate" }, { name: "description", content: "Create your own recipe from individual grocery items." }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: RecipeEditor,
});

const METHODS: [CookMethod, string][] = [["one-pot", "One pot"], ["slow-cooker", "Crock pot"], ["sheet-pan", "Sheet pan"]];
type Row = Ingredient & { key: number };
let seq = 0;
const row = (i: Partial<Ingredient> = {}): Row => ({ name: "", qty: 1, unit: "each", ...i, key: ++seq });

function RecipeEditor() {
  const { id } = Route.useSearch();
  const { data } = useSuspenseQuery(stateQuery);
  const navigate = useNavigate();
  const existing = useQuery({ queryKey: ["recipe", id], queryFn: () => getRecipe({ data: { id: id! } }), enabled: !!id });
  const [name, setName] = useState("");
  const [meal, setMeal] = useState<MealType>("dinner");
  const [minutes, setMinutes] = useState(30);
  const [servings, setServings] = useState(data.settings.householdServings);
  const [methods, setMethods] = useState<CookMethod[]>([]);
  const [image, setImage] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [steps, setSteps] = useState("");
  const save = useAction(saveRecipe);
  const del = useAction(deleteRecipe);

  useEffect(() => {
    const r = existing.data;
    if (!r) return;
    setName(r.name); setMeal(r.meal); setMinutes(r.minutes); setServings(r.servings); setMethods(r.methods);
    setImage(r.image ?? ""); setRows(r.ingredients.map((i) => row(i))); setSteps((r.steps ?? []).join("\n"));
  }, [existing.data]);

  if (id && existing.isPending) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading recipe…</p>;
  if (id && existing.data && !existing.data.custom) return <p className="text-sm">Built-in recipes can't be edited. <Link to="/my-recipe" className="underline">Start a new one</Link>.</p>;

  const patch = (key: number, p: Partial<Ingredient>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const fromStore = (it: StoreItem) => {
    setRows((rs) => [...rs, row({ name: (it.brand && it.name.toLowerCase().startsWith(it.brand.toLowerCase()) ? it.name.slice(it.brand.length) : it.name).trim().toLowerCase(), qty: 1, unit: it.size?.match(/\b(oz|lb|ct|each)\b/i)?.[1]?.toLowerCase() ?? "each" })]);
    if (!image && it.image) setImage(it.image);
    toast.success(`Added ${it.name} to the recipe`);
  };
  const ings = rows.filter((r) => r.name.trim());
  const valid = name.trim() && ings.length > 0;
  const onSave = () => {
    const img = image.trim();
    save.mutate({
      ...(id ? { id } : {}), name: name.trim(), meal, minutes: Math.max(1, Math.round(minutes)), servings: Math.max(1, Math.round(servings)), methods,
      ...(img.startsWith("https://") ? { image: img } : {}),
      ingredients: ings.map(({ key: _k, ...i }) => ({ ...i, name: i.name.trim(), unit: i.unit.trim() || "each" })),
      steps: steps.split("\n").map((s) => s.trim()).filter(Boolean),
    }, { onSuccess: () => { toast.success("Recipe saved"); void navigate({ to: "/", search: { meal, mine: true } }); } });
  };

  return (
    <div className="space-y-6">
      <Link to="/" search={{ meal }} className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" /> Meals</Link>
      <h1 className="font-display text-3xl font-bold">{id ? "Edit recipe" : "New recipe"}</h1>

      <section className="grid gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="rname">Name</Label><Input id="rname" value={name} onChange={(e) => setName(e.target.value)} placeholder="Grandma's chili" /></div>
        <div className="space-y-1.5"><Label htmlFor="rmeal">Meal</Label>
          <select id="rmeal" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
            <option value="dinner">Dinner</option><option value="lunch">Lunch</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label htmlFor="rmin">Minutes</Label><Input id="rmin" type="number" min={1} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></div>
          <div className="space-y-1.5"><Label htmlFor="rserv">Servings</Label><Input id="rserv" type="number" min={1} value={servings} onChange={(e) => setServings(Number(e.target.value))} /></div>
        </div>
        <fieldset className="space-y-1.5 sm:col-span-2"><legend className="text-sm font-medium">Style</legend>
          <div className="flex flex-wrap gap-3">{METHODS.map(([m, l]) => (
            <label key={m} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={methods.includes(m)} onChange={(e) => setMethods((x) => (e.target.checked ? [...x, m] : x.filter((y) => y !== m)))} /> {l}</label>
          ))}</div>
        </fieldset>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="rimg">Photo link (optional)</Label><Input id="rimg" value={image} onChange={(e) => setImage(e.target.value)} placeholder="https://…" /></div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Ingredients</h2>
        {rows.length === 0 && <p className="text-sm text-muted-foreground">Blank recipe. Add items from the store below, or type your own.</p>}
        <ul className="space-y-2" aria-label="Ingredients">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_4.5rem_5.5rem_auto] items-center gap-2">
              <Input aria-label="Ingredient" value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} placeholder="ground beef" />
              <Input aria-label="Amount" type="number" min={0} step="any" value={r.qty} onChange={(e) => patch(r.key, { qty: Number(e.target.value) })} />
              <Input aria-label="Unit" value={r.unit} onChange={(e) => patch(r.key, { unit: e.target.value })} placeholder="lb" />
              <Button size="icon" variant="ghost" aria-label={`Remove ${r.name || "ingredient"}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 /></Button>
            </li>
          ))}
        </ul>
        <Button variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, row()])}><Plus /> Type an ingredient</Button>
        {data.settings.storeId
          ? <StoreSearch disabled={false} storeName={data.settings.storeQuery} title="Add items from the store" pickLabel="Add to recipe" onPick={fromStore} />
          : <p className="text-sm text-muted-foreground"><Link to="/settings" className="underline">Pick your grocery store in Settings</Link> to add items from the store.</p>}
      </section>

      <section className="space-y-1.5">
        <Label htmlFor="rsteps">Steps (one per line, optional)</Label>
        <Textarea id="rsteps" rows={6} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </section>

      <div className="flex flex-wrap gap-2">
        <Button disabled={!valid || save.isPending} onClick={onSave}>{save.isPending ? <Loader2 className="animate-spin" /> : <Save />} Save recipe</Button>
        {id && <Button variant="outline" className="text-destructive" disabled={del.isPending}
          onClick={() => { if (confirm("Delete this recipe?")) del.mutate({ id }, { onSuccess: () => { toast.success("Recipe deleted"); void navigate({ to: "/", search: { meal } }); } }); }}><Trash2 /> Delete</Button>}
        {!valid && <p className="self-center text-sm text-muted-foreground">Add a name and at least one ingredient to save.</p>}
      </div>
    </div>
  );
}
