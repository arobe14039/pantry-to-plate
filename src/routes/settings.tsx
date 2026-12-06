import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/hooks/use-action";
import { DoorDashSignIn } from "@/components/doordash-sign-in";
import { getDoorDashAccount, saveSettings, setDoorDashDefault } from "@/lib/app.functions";
import { stateQuery } from "@/lib/queries";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Pantry & Plate" },
      { name: "description", content: "Diet, servings, reminders and store preferences." },
      { property: "og:title", content: "Settings — Pantry & Plate" },
      { property: "og:description", content: "Diet, servings, reminders and store preferences." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(stateQuery),
  component: SettingsPage,
});

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DIETS = ["vegetarian", "vegan", "pescatarian"];

function SettingsPage() {
  const { data } = useSuspenseQuery(stateQuery);
  const save = useAction(saveSettings, "Settings saved");
  const [s, setS] = useState(data.settings);
  const dd = useQuery({ queryKey: ["dd-account"], queryFn: () => getDoorDashAccount() });
  const qc = useQueryClient();
  const setDefault = useMutation({
    mutationFn: (v: { kind: "card" | "address"; id: string }) => setDoorDashDefault({ data: v }),
    onSuccess: () => { toast.success("DoorDash default updated"); return qc.invalidateQueries({ queryKey: ["dd-account"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't update DoorDash"),
  });
  const auth = dd.data?.auth;
  const [dislikes, setDislikes] = useState(data.settings.dislikes.join(", "));

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ ...s, dislikes: dislikes.split(",").map((x) => x.trim()).filter(Boolean) });
      }}
    >
      <h1 className="font-display text-3xl font-bold">Settings</h1>
      <section className="grid gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="servings">Servings per meal</Label>
          <Input id="servings" type="number" min={1} max={20} value={s.householdServings} onChange={(e) => setS({ ...s, householdServings: Number(e.target.value) || 1 })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="meals">Dinners per week</Label>
          <Input id="meals" type="number" min={0} max={14} value={s.mealsPerWeek} onChange={(e) => setS({ ...s, mealsPerWeek: Math.max(0, Number(e.target.value) || 0) })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lunches">Lunches per week</Label>
          <Input id="lunches" type="number" min={0} max={14} value={s.lunchesPerWeek} onChange={(e) => setS({ ...s, lunchesPerWeek: Math.max(0, Number(e.target.value) || 0) })} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label>Diet</Label>
          <div className="flex flex-wrap gap-2">
            {DIETS.map((d) => {
              const on = s.diet.includes(d);
              return (
                <Button key={d} type="button" size="sm" variant={on ? "default" : "outline"} aria-pressed={on}
                  onClick={() => setS({ ...s, diet: on ? s.diet.filter((x) => x !== d) : [...s.diet, d] })}>
                  {d}
                </Button>
              );
            })}
          </div>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="dislikes">Ingredients to avoid (comma separated)</Label>
          <Input id="dislikes" placeholder="mushrooms, cilantro" value={dislikes} onChange={(e) => setDislikes(e.target.value)} />
        </div>
      </section>

      <section className="grid gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-2">
        <h2 className="font-display text-lg font-semibold sm:col-span-2">Weekly reminder</h2>
        <div className="space-y-1.5">
          <Label htmlFor="day">Day</Label>
          <select id="day" className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={s.reminderDay} onChange={(e) => setS({ ...s, reminderDay: Number(e.target.value) })}>
            {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="time">Time</Label>
          <Input id="time" type="time" value={s.reminderTime} onChange={(e) => setS({ ...s, reminderTime: e.target.value })} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="notify">Home Assistant notify service</Label>
          <Input id="notify" placeholder="mobile_app_your_phone" value={s.notifyService} onChange={(e) => setS({ ...s, notifyService: e.target.value })} />
          <p className="text-xs text-muted-foreground">The part after "notify." — find it in Home Assistant under Developer tools → Actions.</p>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <h2 id="doordash" className="font-display text-lg font-semibold">DoorDash</h2>
        <p className="text-sm" data-testid="dd-status">
          {dd.isPending ? "Checking connection…" : auth?.ok
            ? data.mock ? "Test mode: the DoorDash CLI isn't installed yet, so sign-in and orders are simulated." : `Signed in${auth.expiresAt ? ` until ${new Date(auth.expiresAt).toLocaleString()}` : ""}. Tokens last about 3 days.`
            : auth?.message ?? "Not connected."}
        </p>
        {!dd.isPending && <DoorDashSignIn signedIn={!!auth?.ok && !data.mock} testMode={data.mock} />}
        {dd.data && dd.data.addresses.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="dd-address">Deliver to</Label>
            <select id="dd-address" className="h-9 w-full rounded-md border bg-background px-3 text-sm" disabled={setDefault.isPending}
              value={dd.data.addresses.find((a) => a.isDefault)?.id ?? ""}
              onChange={(e) => setDefault.mutate({ kind: "address", id: e.target.value })}>
              {!dd.data.addresses.some((a) => a.isDefault) && <option value="">Choose an address</option>}
              {dd.data.addresses.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Changes your DoorDash default address for every order.</p>
          </div>
        )}
        {dd.data && auth?.ok && dd.data.cards.length === 0 && (
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Card for orders</p>
            <p className="text-xs text-muted-foreground">
              {"cardsError" in dd.data && dd.data.cardsError ? `Couldn't load your cards: ${dd.data.cardsError}` : "DoorDash didn't return any saved cards for this account."}{" "}
              <a className="underline" href="https://www.doordash.com/consumer/payment/" target="_blank" rel="noreferrer">Add a card in DoorDash</a>, then reload this page.
            </p>
          </div>
        )}
        {dd.data && dd.data.cards.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="dd-card">Card for orders</Label>
            <select id="dd-card" className="h-9 w-full rounded-md border bg-background px-3 text-sm" disabled={setDefault.isPending}
              value={dd.data.cards.find((c) => c.isDefault)?.id ?? ""}
              onChange={(e) => setDefault.mutate({ kind: "card", id: e.target.value })}>
              {!dd.data.cards.some((c) => c.isDefault) && <option value="">Choose a card</option>}
              {dd.data.cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Used for every order (it becomes your DoorDash default). You can still pick a different card at checkout.</p>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="store">Grocery store</Label>
          {dd.isPending || (dd.data?.stores.length ?? 0) > 0 ? (
            <select
              id="store"
              disabled={dd.isPending}
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={s.storeId}
              onChange={(e) => {
                const st = dd.data?.stores.find((x) => x.id === e.target.value);
                setS({ ...s, storeId: st?.id ?? "", storeQuery: st?.name ?? "" });
              }}
            >
              <option value="">Let DoorDash choose a nearby store</option>
              {s.storeId && !dd.data?.stores.some((x) => x.id === s.storeId) && (
                <option value={s.storeId}>{s.storeQuery || "Saved store"}{dd.isPending ? "" : " (not near your address now)"}</option>
              )}
              {(dd.data?.stores ?? []).map((st) => (
                <option key={st.id} value={st.id}>
                  {[st.name, st.miles !== undefined ? `${st.miles} mi` : null, st.eta].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          ) : (
            <Input id="store" placeholder="e.g. Safeway, Whole Foods" value={s.storeQuery === "grocery" ? "" : s.storeQuery} onChange={(e) => setS({ ...s, storeQuery: e.target.value, storeId: "" })} />
          )}
          <p className="text-sm font-medium" data-testid="store-choice">
            {s.storeId
              ? `Orders will come from ${s.storeQuery || "the store you picked"}.`
              : s.storeQuery && s.storeQuery !== "grocery"
                ? `DoorDash will look for a store named “${s.storeQuery}”.`
                : "DoorDash will pick a nearby grocery store."}
          </p>
          <p className="text-xs text-muted-foreground">
            {dd.data && dd.data.stores.length > 0
              ? "Stores near your DoorDash delivery address. Press Save settings to keep your choice. Each cart also shows the store it used."
              : dd.isPending ? "Loading nearby stores…" : "Sign in to DoorDash to pick from stores near you."}
          </p>
        </div>
      </section>

      <Button type="submit" size="lg" className="w-full" disabled={save.isPending}>Save settings</Button>
    </form>
  );
}
