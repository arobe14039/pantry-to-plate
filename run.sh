#!/usr/bin/env bash
# Add-on entrypoint: reads add-on options, locates dd-cli, starts the app and the reminder loop.
set -euo pipefail
OPTS=/data/options.json
opt() { [ -f "$OPTS" ] && jq -r ".$1 // empty" "$OPTS" || true; }

TOKEN="$(opt dd_cli_access_token)"
DD_DIR="$(opt dd_cli_path)"; DD_DIR="${DD_DIR:-/share/dd-cli}"
[ "$(opt test_mode)" = "true" ] && export DD_CLI_MOCK=true
[ -n "$TOKEN" ] && export DD_CLI_ACCESS_TOKEN="$TOKEN"

# Find dd-cli. Releases ship as dd-cli-v<ver>-linux-amd64/ holding a binary of the same
# name next to an _internal/ folder, so the folder must be kept together.
# Accepts in DD_DIR: that extracted folder, a binary named dd-cli*, or the release .tar.gz.
find_bin() { find "$1" -maxdepth 3 -type f -name 'dd-cli*' ! -name '*.tar.gz' ! -name '*.sha256' ! -name '*.txt' ! -name '*.sh' -perm -u+x 2>/dev/null | sort | tail -1; }
BIN=""
TGZ="$(ls "$DD_DIR"/dd-cli-*linux-amd64.tar.gz 2>/dev/null | sort | tail -1 || true)"
if [ -n "$TGZ" ]; then
  STAMP="/data/dd-cli/.from-$(basename "$TGZ")"
  if [ ! -f "$STAMP" ]; then rm -rf /data/dd-cli && mkdir -p /data/dd-cli && tar -xzf "$TGZ" -C /data/dd-cli && touch "$STAMP"; fi
  BIN="$(find_bin /data/dd-cli)"
fi
[ -z "$BIN" ] && [ -d "$DD_DIR" ] && BIN="$(find_bin "$DD_DIR")"
if [ -n "$BIN" ]; then export DD_CLI_PATH="$BIN"; echo "Using dd-cli at $BIN ($("$BIN" --version 2>/dev/null || echo unknown version))"
else export DD_CLI_MOCK=true; echo "dd-cli not found in $DD_DIR - running in test mode"; fi
[ -z "$TOKEN" ] && [ -n "$BIN" ] && echo "WARNING: dd_cli_access_token is empty; DoorDash calls will fail until you add one."

export TICK_SECRET="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
# The app listens on 3001; ingress-proxy.mjs on $PORT (3000) fronts it for HA ingress.
PORT=3001 node /app/.output/server/index.mjs &
APP=$!
APP_PORT=3001 node /app/ingress-proxy.mjs &
( sleep 20; while kill -0 $APP 2>/dev/null; do
    curl -fsS -X POST -H "x-tick-secret: $TICK_SECRET" "http://127.0.0.1:${PORT:-3000}/api/public/tick" >/dev/null || true
    sleep 300
  done ) &
wait $APP
