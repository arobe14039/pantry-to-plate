# Pantry & Plate

Weekly meal planner with pantry tracking and DoorDash grocery ordering.

## Install from GitHub
1. In Home Assistant: Settings → Add-ons → Add-on Store → ⋮ → **Repositories**, add
   `https://github.com/arobe14039/pantry-to-plate`.
2. Find **Pantry & Plate** in the store, install, start, then **Open Web UI**
   (`http://homeassistant.local:8099`). For the sidebar, add a *Webpage* dashboard at that address.

The image is built by GitHub Actions on every push to `main` and pulled from GitHub's
container registry. After the first build, make the package public: GitHub → your profile →
Packages → pantry-to-plate → Package settings → Change visibility → Public.
To ship an update, raise `version` in `meal_planner/config.yaml`; Home Assistant then offers the update.

## Connect DoorDash
1. Download `dd-cli-*-linux-amd64.tar.gz` from the doordash-cli GitHub releases page and copy it into
   the `share/dd-cli/` folder (Samba share or File editor add-on).
2. On your computer, with dd-cli installed, run `dd-cli export-token` and copy the token.
3. Add-on → Configuration: paste it into `dd_cli_access_token`, save, restart.
   The log shows `Using dd-cli at ...`; without the CLI the app runs in test mode and simulates orders.
4. Tokens expire; repeat steps 2–3 when orders fail with an authentication error.

If your dd-cli version uses different flags, set `DD_ARGS_BUILD`, `DD_ARGS_PREVIEW` or `DD_ARGS_SUBMIT`
(JSON arrays; `{items}` and `{store_id}` are filled in), see `src/lib/doordash.server.ts`.

## Reminders
In the app's Settings, enter your notify service (e.g. `mobile_app_pixel_8`). You get a phone notification
on your chosen day/time if no meals are picked, and when a cart is ready to approve.
