import { RECIPES, reminderDue, weekStartOf, type AppData, type Recipe } from "./meals";
import { notify } from "./ha.server";
import { readData, updateData } from "./store.server";

export const allRecipes = (d: AppData): Recipe[] => [...RECIPES, ...d.customRecipes];

/** Called every few minutes by the add-on: sends the weekly "pick your meals" reminder. */
export async function reminderTick(now = new Date()): Promise<string> {
  const d = await readData();
  const wk = weekStartOf(now);
  if (!reminderDue(now, d.settings, d.weeks[wk])) return "not due";
  await notify(d.settings.notifyService, "Pick this week's meals", "You haven't chosen meals yet. Open Meal Planner to pick and order.");
  await updateData((x) => {
    x.weeks[wk] = { selected: x.weeks[wk]?.selected ?? [], remindedAt: now.toISOString() };
  });
  return "sent";
}
