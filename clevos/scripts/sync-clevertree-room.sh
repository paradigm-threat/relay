#!/usr/bin/env bash
# Vendor Clevertree Chat room UI into the clevos tip (MyProblem / extension pattern).
# Source of truth: sibling clevertree-chat fronts/room — do not iframe clevertree.chat.
# Except the music player (ct-builtins.js, music-library.js): clevos owns those, on ct-music-core
# (assets/components/music); copying them from clevertree-chat would bring back the old JS logic.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${CLEVERTREE_ROOM_SRC:-$ROOT/../clevertree-chat/fronts/room}"
if [[ ! -d "$SRC" ]]; then
  SRC="${CLEVERTREE_CHAT_ROOT:-$HOME/dev/clevertree-chat}/fronts/room"
fi
if [[ ! -d "$SRC" ]]; then
  echo "error: clevertree-chat fronts/room not found (set CLEVERTREE_ROOM_SRC)" >&2
  exit 1
fi
DST="$ROOT/tips/clevos-home/assets/clevertree-room"
mkdir -p "$DST/themes" "$DST/i18n" "$DST/si"

cp "$SRC/tokens.css" "$SRC/clevertree-room.css" "$SRC/clevertree-room.js" \
  "$SRC/context-tags.js" "$SRC/channel-route.js" "$SRC/chat-launcher.js" \
  "$SRC/clevertree-ces.js" "$SRC/channel-policy.json" \
  "$SRC/media-controller.js" "$SRC/watch-together.js" \
  "$SRC/network-library.js" "$SRC/known-servers.js" "$SRC/soulseek-adapter.js" "$SRC/external-networks.json" \
  "$SRC/ct-geo.js" \
  "$SRC/guest-nicks.js" "$SRC/guest-nicks.json" \
  "$SRC/tracked-problems.demo.json" "$SRC/stream-playback.js" \
  "$SRC/i18n.js" \
  "$DST/"
# url-chips is optional on some trees
if [[ -f "$SRC/url-chips.js" ]]; then
  cp "$SRC/url-chips.js" "$DST/"
fi
cp -a "$SRC/themes/." "$DST/themes/"
cp -a "$SRC/i18n/." "$DST/i18n/"
if [[ -d "$SRC/si" ]]; then
  cp -a "$SRC/si/." "$DST/si/"
fi

# Mirror into web/ for local serve
WEB_DST="$ROOT/web/assets/clevertree-room"
mkdir -p "$WEB_DST"
cp -a "$DST/." "$WEB_DST/"
echo "Synced $SRC → $DST (+ web mirror)"
