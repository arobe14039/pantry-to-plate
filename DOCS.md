# Pantry & Plate — Home Assistant add-on

## Install
1. Get this project's files (GitHub → Download ZIP) and unzip.
2. Install the **Samba share** (or **Advanced SSH & Web Terminal**) add-on in Home Assistant.
3. Copy the whole folder to `\\homeassistant\addons\meal_planner` (so `addons/meal_planner/config.yaml` exists).
4. Settings → Add-ons → Add-on Store → ⋮ → **Check for updates**. "Pantry & Plate" appears under *Local add-ons*. Install it (the first build takes several minutes).
5. Start it, then **Open Web UI** (port 8099: `http://homeassistant.local:8099`).
   To put it in the sidebar, add a *Webpage* dashboard pointing at that address.

## Connect DoorDash
The add-on needs `dd-cli` (Linux amd64, private beta) and an access token.
1. Download `dd-cli-*-linux-amd64.tar.gz` from the doordash-cli GitHub releases page and copy it into `\\homeassistant\share\dd-cli\`.
2. On your computer, with dd-cli installed, run `dd-cli export-token` and copy the token it prints.
3. Add-on → Configuration: paste it into `dd_cli_access_token`, save, restart.
   The log shows `Using dd-cli at ...`. Without the CLI, the app runs in test mode and simulates orders.
4. Tokens expire; repeat step 2–3 when orders fail with an authentication error.

If your dd-cli version uses different flags, set `DD_ARGS_BUILD`, `DD_ARGS_PREVIEW` or `DD_ARGS_SUBMIT`
(JSON arrays; `{items}` and `{store_id}` are filled in) — see `src/lib/doordash.server.ts`.

## Reminders
In the app's Settings, enter your notify service (e.g. `mobile_app_pixel_8`). You get a phone
notification on your chosen day/time if no meals are picked, and when a cart is ready to approve.
