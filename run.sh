#!/usr/bin/env bash
# Add-on entrypoint: reads add-on options, locates dd-cli, starts the app and the reminder loop.
set -euo pipefail
OPTS=/data/options.json
opt() { [ -f "$OPTS" ] && jq -r ".$1 // empty" "$OPTS" || true; }

TOKEN="$(opt dd_cli_access_token)"
DD_DIR="$(opt dd_cli_path)"; DD_DIR="${DD_DIR:-/share/dd-cli}"
[ "$(opt test_mode)" = "true" ] && export DD_CLI_MOCK=true
[ -n "$TOKEN" ] && export DD_CLI_ACCESS_TOKEN="$TOKEN"

# Find dd-cli: an executable in DD_DIR, or a release .tar.gz there (extracted into /data).
BIN=""
if [ -x "$DD_DIR/dd-cli" ]; then BIN="$DD_DIR/dd-cli"
elif ls "$DD_DIR"/dd-cli-*linux-amd64.tar.gz >/dev/null 2>&1; then
  mkdir -p /data/dd-cli && tar -xzf "$(ls "$DD_DIR"/dd-cli-*linux-amd64.tar.gz | sort | tail -1)" -C /data/dd-cli
  BIN="$(find /data/dd-cli -type f -name dd-cli -perm -u+x | head -1)"
fi
if [ -n "$BIN" ]; then export DD_CLI_PATH="$BIN"; echo "Using dd-cli at $BIN"
else export DD_CLI_MOCK=true; echo "dd-cli not found in $DD_DIR - running in test mode"; fi

export TICK_SECRET="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
node /app/.output/server/index.mjs &
APP=$!
( sleep 20; while kill -0 $APP 2>/dev/null; do
    curl -fsS -X POST -H "x-tick-secret: $TICK_SECRET" "http://127.0.0.1:${PORT:-3000}/api/public/tick" >/dev/null || true
    sleep 300
  done ) &
wait $APP
