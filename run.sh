#!/usr/bin/env bash
# Add-on entrypoint: reads add-on options, locates dd-cli, starts the app and the reminder loop.
set -euo pipefail
OPTS=/data/options.json
opt() { [ -f "$OPTS" ] && jq -r ".$1 // empty" "$OPTS" || true; }

TOKEN="$(opt dd_cli_access_token)"
DD_DIR="$(opt dd_cli_path)"; DD_DIR="${DD_DIR:-/share/dd-cli}"
[ "$(opt test_mode)" = "true" ] && export DD_CLI_MOCK=true
[ -n "$TOKEN" ] && export DD_CLI_ACCESS_TOKEN="$TOKEN"

# dd-cli: a release .tar.gz dropped in DD_DIR wins (pins that version); otherwise the latest
# GitHub release is installed and re-checked daily (auto_update_dd_cli). See dd-update.sh.
AUTO="$(opt auto_update_dd_cli)"
TGZ="$(ls "$DD_DIR"/dd-cli-*linux-amd64.tar.gz 2>/dev/null | sort | tail -1 || true)"
if [ -n "$TGZ" ]; then /dd-update.sh "$TGZ"
elif [ "$AUTO" != "false" ]; then /dd-update.sh; fi
BIN=/data/dd-cli/current
if [ -x "$BIN" ]; then export DD_CLI_PATH="$BIN"; echo "Using dd-cli $("$BIN" --version 2>/dev/null || echo unknown version)"
else export DD_CLI_MOCK=true; echo "dd-cli not available (no download and nothing in $DD_DIR) - running in test mode"; fi
[ -z "$TOKEN" ] && [ -n "$BIN" ] && echo "DoorDash: sign in from the app under Settings -> DoorDash (no token needed here)."

export TICK_SECRET="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
# The app listens on 3001; ingress-proxy.mjs on $PORT (3000) fronts it for HA ingress.
PORT=3001 node /app/.output/server/index.mjs &
APP=$!
APP_PORT=3001 node /app/ingress-proxy.mjs &
( sleep 20; while kill -0 $APP 2>/dev/null; do
    curl -fsS -X POST -H "x-tick-secret: $TICK_SECRET" "http://127.0.0.1:${PORT:-3000}/api/public/tick" >/dev/null || true
    sleep 300
  done ) &
if [ -z "$TGZ" ] && [ "$AUTO" != "false" ]; then
  ( while kill -0 $APP 2>/dev/null; do sleep 86400; /dd-update.sh || true; done ) &
fi
wait $APP
