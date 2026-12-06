# Pantry & Plate

Weekly meal planner with pantry tracking and DoorDash grocery ordering.

## Install from GitHub
1. In Home Assistant: Settings → Add-ons → Add-on Store → ⋮ → **Repositories**, add
   `https://github.com/arobe14039/pantry-to-plate`.
2. Find **Pantry & Plate** in the store, install, start, then turn on **Show in sidebar**.
   Open **Meal Planner** from the sidebar. It runs through Home Assistant ingress, so it works
   anywhere you can reach Home Assistant (local network, Nabu Casa, or a Cloudflare tunnel)
   behind your Home Assistant sign-in. Direct port access is off by default; set a port under
   **Network** only if you want it, and know that it skips Home Assistant sign-in.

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
   Restart the add-on; the log shows `Using dd-cli at ... (version ...)`. Without the CLI the app
   runs in test mode.
2. In the app, open **Settings → DoorDash → Sign in to DoorDash**. Sign in on the DoorDash page that
   opens, then copy the address of the "localhost refused to connect" page it lands on and paste it
   back into the app. Nothing needs to go in the add-on's Configuration.
3. Sign-ins last about 72 hours. When the app says your sign-in expired, click **Sign in again**.
   (Advanced: a token from `dd-cli export-token` pasted into `dd_cli_access_token` also works.)

Orders go to your DoorDash **default address** and are charged to the card the price preview names
(or your default payment method). You can change the default address and card in the app's Settings.

How an order runs: the app sends your list to `build-grocery-list`, puts the matched items in a cart
(`cart add-items`), prices it (`order preview`), and waits for you. Only when you press Approve does it run
`order submit` with the tip you chose, then follows `order status` until DoorDash confirms. Items DoorDash
couldn't find are listed on the order. If DoorDash needs you to finish something (verification,
age-restricted items), the order shows an **Open in DoorDash** button.

On the preview you choose the delivery time (ASAP, Priority when offered, or a scheduled window), the card,
whether to use DoorDash credits, and the Dasher tip; the same choices go to `order submit`. Once placed, the
order shows its delivery window, a progress bar and a timeline, and you get phone notifications when it's
placed, picked up, nearby, delivered or cancelled. After delivery the app reads `order receipt` and flags
anything delivered short.

## Reminders
In the app's Settings, enter your notify service (e.g. `mobile_app_pixel_8`). You get a phone notification
on your chosen day/time if no meals are picked, and when a cart is ready to approve.
