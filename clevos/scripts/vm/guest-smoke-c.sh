#!/usr/bin/env bash
# Run INSIDE the Ubuntu guest: open clevos fullscreen (Profile C) in Chromium, else Firefox kiosk.
# Usage: guest-smoke-c.sh [--wait] [URL]   (default https://clevos-five.vercel.app/)
#   --wait  poll up to 3 min for a browser (first-boot snap seeding); used by the autoinstall autostart
set -euo pipefail
WAIT=0
[[ ${1:-} == --wait ]] && { WAIT=1; shift; }
URL="${1:-${RELAY_WEB_URL:-https://clevos-five.vercel.app/}}"
export PATH="$PATH:/snap/bin"

browser() { command -v chromium || command -v chromium-browser || command -v firefox; }
if (( WAIT )); then
  for _ in $(seq 90); do browser >/dev/null && break; sleep 2; done
fi
BROWSER="$(browser)" || { sudo snap install chromium; BROWSER="$(command -v chromium)"; }

echo "Opening $URL — exit with Alt+F4."
case "$BROWSER" in
  *firefox) exec "$BROWSER" --kiosk "$URL" ;;
  *) exec "$BROWSER" --app="$URL" --start-fullscreen ;;
esac
