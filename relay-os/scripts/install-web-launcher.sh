#!/usr/bin/env bash
# Install Profile-C ClevOS desktop launcher (no Ubuntu reinstall).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$DEST"
install -m 644 "$ROOT/scripts/clevos-web-fullscreen.desktop" "$DEST/clevos-web-fullscreen.desktop"
# Remove old Relay-branded launcher if present
rm -f "$DEST/relay-web-fullscreen.desktop"
update-desktop-database "$DEST" 2>/dev/null || true
echo "Installed: $DEST/clevos-web-fullscreen.desktop"
echo "Default URL: https://clevos-five.vercel.app/ (clevos.app when DNS attached)"
echo "Local: RELAY_WEB_URL=http://127.0.0.1:8090/ gtk-launch clevos-web-fullscreen"
echo
echo "Local serve: $ROOT/scripts/run-clevos-local.sh"
