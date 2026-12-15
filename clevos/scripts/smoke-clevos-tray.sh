#!/usr/bin/env bash
# Smoke: ClevOS tray hook + ops API retirement gates.
set -euo pipefail
HOOK="${CLEVOS_TRAY_MENU_HOOK:-$(cd "$(dirname "$0")/.." && pwd)/tips/clevos-home/hooks/client/tray-menu.mjs}"
OPS="${RELAY_OPS_URL:-http://127.0.0.1:7780}"
OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT

echo "== hook =="
test -f "$HOOK"
CLEVOS_TRAY_MENU_OUT="$OUT" RELAY_OPS_URL="$OPS" node "$HOOK"
python3 - "$OUT" <<'PY'
import json, sys
d=json.load(open(sys.argv[1]))
assert len(d.get("items") or []) >= 3
assert any(i.get("action")=="quit" for i in d["items"])
assert any("Inbox" in (i.get("label") or "") for i in d["items"])
fleet=any((i.get("label") or "").startswith("Fleet") for i in d["items"])
assert fleet, "expected Fleet lines from ops snapshot"
music=set(i.get("action") for i in d["items"] if (i.get("action") or "").startswith("music_"))
assert music >= {"music_prev","music_toggle","music_next","music_open"}, music
print("hook ok items=%s unread=%s tooltip=%r music=%s" % (len(d["items"]), d.get("inbox_unread"), d.get("tooltip"), sorted(music)))
PY

echo "== ops API =="
code=$(curl -sS -o /dev/null -w '%{http_code}' "$OPS/")
test "$code" = "410"
code=$(curl -sS -o /dev/null -w '%{http_code}' "$OPS/api/snapshot")
test "$code" = "200"
code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$OPS/api/job" -H 'content-type: application/json' -d '{"kind":"sync"}')
test "$code" = "403"

echo "== services (optional) =="
if command -v systemctl >/dev/null; then
  systemctl --user is-active clevos-tray.service >/dev/null
  systemctl --user is-active relay-ops.service >/dev/null
  echo "systemd units active"
fi
echo "smoke-clevos-tray: ok"
