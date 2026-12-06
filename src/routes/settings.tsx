import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/hooks/use-action";
import { getDoorDashStatus, saveSettings } from "@/lib/app.functions";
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
  const dd = useQuery({ queryKey: ["dd-auth"], queryFn: () => getDoorDashStatus() });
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
          <Label htmlFor="meals">Meals per week</Label>
          <Input id="meals" type="number" min={1} max={14} value={s.mealsPerWeek} onChange={(e) => setS({ ...s, mealsPerWeek: Number(e.target.value) || 1 })} />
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
        <h2 className="font-display text-lg font-semibold">DoorDash</h2>
        <p className="text-sm" data-testid="dd-status">
          {dd.isPending ? "Checking connection…" : dd.data?.ok
            ? data.mock ? "Test mode: orders are simulated." : `Sign-in token found${dd.data.expiresAt ? `, expires ${new Date(dd.data.expiresAt).toLocaleString()}` : ""}. Tokens last about 3 days.`
            : dd.data?.message ?? "Not connected."}
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="store">Preferred store (optional)</Label>
          <Input id="store" placeholder="e.g. Safeway, Whole Foods" value={s.storeQuery === "grocery" ? "" : s.storeQuery} onChange={(e) => setS({ ...s, storeQuery: e.target.value })} />
          <p className="text-xs text-muted-foreground">Leave empty to let DoorDash pick a nearby grocery store. Delivery goes to your DoorDash default address.</p>
        </div>
      </section>

      <Button type="submit" size="lg" className="w-full" disabled={save.isPending}>Save settings</Button>
    </form>
  );
}
