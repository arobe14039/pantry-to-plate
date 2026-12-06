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
DoorDash CLI is waitlist-only; your DoorDash account must be approved for it.
1. Download `dd-cli-v<version>-linux-amd64.tar.gz` from
   https://github.com/doordash-oss/doordash-cli/releases and copy the **.tar.gz as is** into
   the `share/dd-cli/` folder (Samba share or File editor add-on). The add-on unpacks it.
   To upgrade, drop in a newer .tar.gz and restart.
2. On your computer, install dd-cli and run `dd-cli export-token`; copy the token it prints.
3. Add-on → Configuration: paste it into `dd_cli_access_token`, save, restart.
   The log shows `Using dd-cli at ... (version ...)`. Without the CLI the app runs in test mode.
4. Tokens last about 72 hours. When an order says your sign-in expired, repeat steps 2–3.

Orders go to your DoorDash **default address** and are charged to the card the price preview names
(or your default payment method). Change those in the DoorDash app.

How an order runs: the app sends your list to `build-grocery-list`, puts the matched items in a cart
(`cart add-items`), prices it (`order preview`), and waits for you. Only when you press Approve does it run
`order submit` with the tip you chose, then follows `order status` until DoorDash confirms. Items DoorDash
couldn't find are listed on the order. If DoorDash needs you to finish something (verification,
age-restricted items), the order shows an **Open in DoorDash** button.

## Reminders
In the app's Settings, enter your notify service (e.g. `mobile_app_pixel_8`). You get a phone notification
on your chosen day/time if no meals are picked, and when a cart is ready to approve.
