# Weekly Meal Planner + DoorDash Grocery Ordering

## What I found about DoorDash CLI
- `dd-cli` is a program you install on a Mac (Apple Silicon) or Linux x86_64 machine. It signs in to your own DoorDash account and can search grocery stores, build a grocery list (`build-grocery-list`), add to cart, preview and check out. Every command can return structured output, built for automation.
- It is not a web API, and the app's hosted server cannot run installed programs. It also needs your personal DoorDash sign-in, which stays in your Mac's keychain.

## Recommended path: app + small "order helper" on your computer
```text
 App (phone/web)                     Your Mac (always-on helper)
 ─────────────────                   ───────────────────────────
 Pick meals  ─► shopping list  ─►    helper checks for approved orders
 Pantry check   (missing items)      runs dd-cli: build list → cart → preview
 Approve order ◄──── price preview ◄─┘
 Confirm      ─────────────────────► dd-cli checkout → status back to app
```
- You approve twice: the list, then the real DoorDash price preview. Nothing is bought without your OK.
- Alternative later: run the same helper on a small rented Linux server (dd-cli supports this via `export-token`), so your Mac needn't be on.

## App features
1. **Weekly meal options** – each week the app suggests ~10 meals (AI-generated, based on your tastes and diet); you pick how many you want.
2. **Reminders** – a reminder (email + in-app) on a day/time you choose if you haven't picked meals yet.
3. **Pantry** – list of what you have, with quantities; auto-updated when an order arrives and when meals are cooked; quick "I'm out of this" button.
4. **Shopping list** – combines the chosen meals' ingredients, subtracts the pantry, shows what's missing for you to tweak.
5. **Order** – send to the helper, see price preview, confirm, track status.
6. **Preferences** – diet, dislikes, servings, budget, preferred store.

## Technical details
- Web app (works on phone) with Lovable Cloud: sign-in, tables for preferences, meals, meal_ingredients, weekly_plans, pantry_items, orders, order_items, with row-level security per user.
- AI meal suggestions via Lovable AI Gateway, returning structured meals + ingredients.
- Reminders: scheduled backend job sending email at the chosen time.
- Helper: a small Node script the app lets you download; uses a personal access token you generate in the app, polls an authenticated endpoint for approved orders, runs `dd-cli --json-output` commands, posts back cart preview, order id and status.
- Ingredient matching: normalize names/units so pantry subtraction works; items dd-cli can't match are flagged for you.

## Build order
1. App, sign-in, preferences, pantry.
2. AI meal options + weekly selection + shopping list.
3. Reminders.
4. Orders flow + helper script + setup guide.

## Optional ideas
- Recipe view with cooking steps; mark cooked to deduct pantry.
- Reorder a favorite past week in one tap.
