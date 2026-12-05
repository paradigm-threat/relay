#!/usr/bin/env bash
# Run INSIDE the Ubuntu guest: install Chromium (snap) if missing, open clevos fullscreen (Profile C).
# Usage: guest-smoke-c.sh [URL]   (default https://clevos-five.vercel.app/)
set -euo pipefail
URL="${1:-${RELAY_WEB_URL:-https://clevos-five.vercel.app/}}"

if ! command -v chromium >/dev/null && ! command -v chromium-browser >/dev/null; then
  sudo snap install chromium
fi
BROWSER="$(command -v chromium || command -v chromium-browser)"

echo "Opening $URL — exit fullscreen with F11, close with Alt+F4."
exec "$BROWSER" --app="$URL" --start-fullscreen
