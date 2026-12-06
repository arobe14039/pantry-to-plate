// Runs the DoorDash CLI (dd-cli) inside the add-on container.
// Auth: DD_CLI_ACCESS_TOKEN env (from `dd-cli export-token`), set via add-on options.
// Without a dd-cli binary (e.g. in the Lovable preview) it runs in mock mode.
import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import type { Ingredient } from "./meals";

const BIN = () => process.env["DD_CLI_PATH"] ?? "dd-cli";

// Argument templates; override any with env DD_ARGS_BUILD / DD_ARGS_PREVIEW / DD_ARGS_SUBMIT
// (JSON array strings) if your dd-cli version uses different flags. Check `dd-cli <cmd> --help`.
const DEFAULT_ARGS = {
  build: ["--json-output", "build-grocery-list", "--items", "{items}", "--intent", "Weekly meal plan groceries"],
  preview: ["--json-output", "order", "preview", "--store-id", "{store_id}", "--intent", "Preview weekly groceries"],
  submit: ["--json-output", "order", "submit", "--store-id", "{store_id}", "--intent", "Place weekly groceries order"],
};
type Step = keyof typeof DEFAULT_ARGS;

function args(step: Step, vars: Record<string, string>): string[] {
  const override = process.env[`DD_ARGS_${step.toUpperCase()}`];
  const tpl = override ? (JSON.parse(override) as string[]) : DEFAULT_ARGS[step];
  return tpl.map((a) => a.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? ""));
}

export async function isMock(): Promise<boolean> {
  if (process.env["DD_CLI_MOCK"] === "true") return true;
  const bin = BIN();
  if (!bin.includes("/")) return !process.env["DD_CLI_PATH"] && !(await onPath(bin));
  try { await access(bin, constants.X_OK); return false; } catch { return true; }
}

async function onPath(bin: string): Promise<boolean> {
  return new Promise((res) => execFile("sh", ["-c", `command -v ${bin}`], (e) => res(!e)));
}

function run(step: Step, vars: Record<string, string>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    execFile(BIN(), args(step, vars), { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).slice(0, 800)));
      try { resolve(JSON.parse(stdout)); } catch { resolve({ content: stdout }); }
    });
  });
}

/** Depth-first search for the first value under any of the given keys. */
function find(obj: unknown, keys: string[]): string | undefined {
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (keys.includes(k) && (typeof v === "string" || typeof v === "number")) return String(v);
    }
    for (const v of Object.values(obj as Record<string, unknown>)) {
      const f = find(v, keys);
      if (f) return f;
    }
  }
  return undefined;
}

export type CartResult = { storeId: string; storeName: string; total: string; raw: string };

export async function buildCart(items: Ingredient[], storeQuery: string): Promise<CartResult> {
  const list = items.map((i) => `${i.qty} ${i.unit} ${i.name}`).join(", ");
  if (await isMock()) {
    await new Promise((r) => setTimeout(r, 800));
    const total = (items.length * 3.79 + 9.99).toFixed(2);
    return { storeId: "mock-store", storeName: `Mock ${storeQuery} market`, total: `$${total}`, raw: "mock mode" };
  }
  const built = await run("build", { items: list, store: storeQuery });
  const storeId = find(built, ["store_id", "storeId"]);
  if (!storeId) throw new Error("dd-cli did not return a store for this list: " + JSON.stringify(built).slice(0, 500));
  const storeName = find(built, ["store_name", "storeName", "name"]) ?? "DoorDash store";
  const preview = await run("preview", { store_id: storeId });
  const total = find(preview, ["total", "grand_total", "display_total", "total_display"]) ?? "see DoorDash";
  return { storeId, storeName, total, raw: JSON.stringify(preview).slice(0, 2000) };
}

export async function submitOrder(storeId: string): Promise<string> {
  if (await isMock()) {
    await new Promise((r) => setTimeout(r, 800));
    return "MOCK-" + Date.now().toString(36).toUpperCase();
  }
  const res = await run("submit", { store_id: storeId });
  return find(res, ["order_id", "orderId", "order_uuid", "id"]) ?? "submitted";
}
