// JSON-file storage. On Home Assistant DATA_DIR is /data (kept across restarts and updates).
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_SETTINGS, type AppData } from "./meals";

const file = () => path.join(process.env["DATA_DIR"] ?? path.resolve(".data"), "mealplanner.json");

let queue: Promise<unknown> = Promise.resolve();

export async function readData(): Promise<AppData> {
  try {
    const raw = JSON.parse(await readFile(file(), "utf8")) as Partial<AppData>;
    return {
      settings: { ...DEFAULT_SETTINGS, ...raw.settings },
      pantry: raw.pantry ?? [],
      customRecipes: raw.customRecipes ?? [],
      weeks: raw.weeks ?? {},
      orders: raw.orders ?? [],
      ...(raw.prices ? { prices: raw.prices } : {}),
      ...(raw.favorites ? { favorites: raw.favorites } : {}),
    };
  } catch {
    return { settings: DEFAULT_SETTINGS, pantry: [], customRecipes: [], weeks: {}, orders: [] };
  }
}

/** Serialized read-modify-write so concurrent requests never clobber each other. */
export function updateData<T>(fn: (d: AppData) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const d = await readData();
    const result = await fn(d);
    await mkdir(path.dirname(file()), { recursive: true });
    const tmp = file() + ".tmp";
    await writeFile(tmp, JSON.stringify(d, null, 2));
    await rename(tmp, file());
    return result;
  });
  queue = run.catch(() => undefined);
  return run;
}

export const newId = () => Math.random().toString(36).slice(2, 10);
