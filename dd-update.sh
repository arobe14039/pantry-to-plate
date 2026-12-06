#!/usr/bin/env bash
# Installs or updates dd-cli from the latest GitHub release into /data/dd-cli/<tag>/ and points
# /data/dd-cli/current at its binary. The app runs that link, so updates apply without a restart.
# Usage: dd-update.sh            (latest release from GitHub)
#        dd-update.sh <tarball>  (a release .tar.gz the user dropped in /share/dd-cli)
set -uo pipefail
ROOT="${DD_ROOT:-/data/dd-cli}"; mkdir -p "$ROOT"
log() { echo "[dd-cli update] $*"; }
install_tgz() { # <tgz> <name>
  local dir="$ROOT/$2" tmp="$ROOT/.tmp-$2"
  rm -rf "$tmp" && mkdir -p "$tmp" && tar -xzf "$1" -C "$tmp" || { log "couldn't unpack $1"; rm -rf "$tmp"; return 1; }
  local bin; bin="$(find "$tmp" -maxdepth 3 -type f -name 'dd-cli*' ! -name '*.tar.gz' ! -name '*.sha256' ! -name '*.txt' ! -name '*.sh' -perm -u+x | sort | tail -1)"
  [ -n "$bin" ] && "$bin" --version >/dev/null 2>&1 || { log "unpacked release has no working dd-cli"; rm -rf "$tmp"; return 1; }
  rm -rf "$dir" && mv "$tmp" "$dir"
  ln -sfn "${bin/$tmp/$dir}" "$ROOT/current.new" && mv -Tf "$ROOT/current.new" "$ROOT/current"
  # keep the newest two installs
  ls -1dt "$ROOT"/v* "$ROOT"/manual-* 2>/dev/null | tail -n +3 | xargs -r rm -rf
  log "now using $("$ROOT/current" --version 2>/dev/null)"
}

if [ -n "${1:-}" ]; then
  name="manual-$(basename "$1" .tar.gz)"
  [ -f "$ROOT/$name/.ok" ] && exit 0
  install_tgz "$1" "$name" && touch "$ROOT/$name/.ok"; exit
fi

rel="$(curl -fsS --max-time 30 https://api.github.com/repos/doordash-oss/doordash-cli/releases/latest)" || { log "GitHub unreachable, keeping current version"; exit 0; }
tag="$(jq -r '.tag_name // empty' <<<"$rel")"
[ -z "$tag" ] && { log "no release found"; exit 0; }
[ -x "$ROOT/current" ] && [ -f "$ROOT/$tag/.ok" ] && exit 0
url="$(jq -r '.assets[] | select(.name|endswith("linux-amd64.tar.gz")) | .browser_download_url' <<<"$rel" | head -1)"
[ -z "$url" ] && { log "$tag has no linux-amd64 download"; exit 0; }
log "downloading $tag"
tgz="$ROOT/.dl.tar.gz"
curl -fsSL --max-time 300 "$url" -o "$tgz" || { log "download failed"; rm -f "$tgz"; exit 0; }
want="$(curl -fsSL --max-time 30 "$url.sha256" | awk '{print $1}')"
if [ -n "$want" ] && [ "$(sha256sum "$tgz" | awk '{print $1}')" != "$want" ]; then log "checksum mismatch, skipping $tag"; rm -f "$tgz"; exit 0; fi
install_tgz "$tgz" "$tag" && touch "$ROOT/$tag/.ok"
rm -f "$tgz"
