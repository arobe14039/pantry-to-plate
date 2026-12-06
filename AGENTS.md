<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Runs self-hosted as a Home Assistant add-on installed from this GitHub repo (repository.yaml at root, add-on in meal_planner/). The image is prebuilt by .github/workflows/addon-image.yml from the root Dockerfile and pulled from GHCR, because HA builds only from the add-on folder and the app source lives at the root. Bump version in meal_planner/config.yaml to release. Not for Lovable/Cloudflare hosting (needs node:fs and child_process).
- Storage is a JSON file in DATA_DIR (/data on HA) via src/lib/store.server.ts; all writes go through updateData() to serialize read-modify-write.
- DoorDash access only through src/lib/doordash.server.ts, following dd-cli v0.2.6 `--help` (build-grocery-list -> cart add-items -> order preview -> order submit --cart-uuid --tip-cents --yes -> order status). Every tool command needs --intent (auth status does not). Mock mode returns fixtures shaped like the real responses so parsing is exercised in the preview.
- order submit has no idempotency: mark the order "submitting" inside updateData before calling it, and never auto-retry a timed-out submit.
- Pantry is stocked only once DoorDash reports the order placed (Order.stocked guards it).
- dd-cli install: dd-update.sh puts each release in /data/dd-cli/<tag>/ (with its _internal/) and swaps the /data/dd-cli/current symlink, which DD_CLI_PATH points at, so daily updates apply without restarting. A tarball in /share/dd-cli pins that version and turns auto-update off.
- Orders need two user approvals (list, then price preview) before `order submit`; never auto-submit.
- Notifications go through the HA Supervisor API (src/lib/ha.server.ts); the reminder loop in run.sh calls /api/public/tick with a per-boot TICK_SECRET.
- Add-on Docker build sets ADDON_BUILD=1 so vite.config.ts targets the nitro node-server preset.
- Preview choices (scheduled slot, Priority, card, credits) live in Order.choices and go to submit unchanged via orderFlags(); --card-id and --priority are ASAP-only, per dd-cli help.
- Tracking: order status timing fields are stored in Order.tracking and stage changes in Order.history; the UI polls every 15s while processing and every 60s while delivering, the add-on tick covers the rest.
- HA ingress: add-on builds use vite base /__ib__/; ingress-proxy.mjs (port 3000, app on 3001) rewrites that placeholder to X-Ingress-Path in text responses, because the ingress path is only known per request. Keep asset/head URLs based on import.meta.env.BASE_URL.
- DoorDash sign-in runs in the app (export-token --start/--finish, address passed on stdin); the token is saved to DATA_DIR/dd-token.json and overrides the add-on option, and dd-cli gets HOME=DATA_DIR/dd-home for its pending sign-in.
- Store choice: Settings picks from find-nearby-stores and saves settings.storeId; buildCart passes --store-id (name only as fallback) and notes when DoorDash used another store.
- Weeks start on Sunday (weekStartOf) so a weekend reminder plans the coming week.
- Cart: an Order in status "preview" is the open cart (Cart tab, /cart); /checkout holds delivery/payment/tip and approval; Orders shows only checked-out orders. Cart edits use cart show / add-items --cart-uuid / remove-item / delete / find-items; quantity changes follow qtyPlan() (add the difference, or remove then re-add) because dd-cli has no set-quantity, and every edit re-runs order preview with the saved choices.
- Recipes: src/lib/recipes.json is generated from TheMealDB (photos, steps, source links) with hand-set meal type, minutes and methods; ingredients are parsed to US units and salt/pepper/water are marked staple (never ordered). getState omits steps; getRecipe loads them.
- Prices: startPriceCheck runs in the background (data.prices, status polled by the Meals page): build-grocery-list in batches gives price/original_price (sales), find-items finds cheaper same-kind products (swappedFrom); recipeCost() estimates per recipe, and buildCart buys the cheaper pick when the store matches. Coupons use promo list/apply/remove on the open cart.
- Recipes favor American dishes; /tmp gen step converts UK wording and °C/gas marks to US terms and °F, and labels UK/US/Canadian areas "American".
- Store search (find-items, item-details) reads product fields defensively in parseItem(); with no cart open, adding an item starts one at settings.storeId via startCart().
- Own recipes live in data.customRecipes (ids "my-…", custom: true), edited at /my-recipe via saveRecipe/deleteRecipe; StoreSearch (src/components/store-search.tsx) is shared by Cart, Meals search and the recipe editor (onPick).
