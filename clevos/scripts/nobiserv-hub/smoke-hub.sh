#!/usr/bin/env bash
# Local / LAN smoke: apply schedule, serve tip, optional RTP pick.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
CLEVOS="$(cd "$ROOT/../.." && pwd)"
TMP="${SMOKE_HUB_ROOT:-$(mktemp -d /tmp/clevos-hub-smoke.XXXXXX)}"
cleanup() {
  if [[ -n ${BLOBD_PID:-} ]]; then kill "$BLOBD_PID" 2>/dev/null || true; fi
  if [[ -n ${RADIO_PID:-} ]]; then kill "$RADIO_PID" 2>/dev/null || true; fi
  [[ ${SMOKE_KEEP:-0} == 1 ]] || rm -rf "$TMP"
}
trap cleanup EXIT

mkdir -p "$TMP"/{bin,state,logs} "$TMP/home/hooks/client"
export CLEVOS_HUB_ROOT="$TMP"
export CLEVOS_HOME_TIP="$TMP/home"
export CLEVOS_HUB_STATE="$TMP/state"
export CLEVOS_SERVER_ID=nobiserv

rsync -a "$CLEVOS/tips/clevos-home/hooks/client/" "$TMP/home/hooks/client/"
cp -f "$ROOT/schedule_apply.py" "$ROOT/house_radio.py" "$TMP/bin/"

echo "==> schedule_apply"
python3 "$TMP/bin/schedule_apply.py" apply
python3 "$TMP/bin/schedule_apply.py" show | head -40
test -f "$TMP/state/active_plan.json"
grep -q '"mode": "broadcast"' "$TMP/state/active_plan.json"

BLOBD="$ROOT/blobd/target/release/clevos-blobd"
[[ -x $BLOBD ]] || { (cd "$ROOT/blobd" && cargo build --release); }
echo "==> blobd"
"$BLOBD" --root "$TMP/home" --bind 127.0.0.1:18088 &
BLOBD_PID=$!
sleep 0.3
code=$(curl -s -o /tmp/clevos-smoke-day.md -w '%{http_code}' \
  http://127.0.0.1:18088/hooks/client/schedules/day.md)
test "$code" = 200
grep -q 'somafm.com/deepspaceone' /tmp/clevos-smoke-day.md
code2=$(curl -s -o /dev/null -w '%{http_code}' \
  http://127.0.0.1:18088/hooks/client/fleet/servers.json)
test "$code2" = 200

echo "==> SomaFM pls resolve (house_radio pick path)"
python3 - <<'PY'
import os, sys
sys.path.insert(0, os.environ["CLEVOS_HUB_ROOT"] + "/bin")
# inline resolve like house_radio
try:
    from urllib.request import urlopen
except ImportError:
    from urllib2 import urlopen
raw = urlopen("https://somafm.com/deepspaceone.pls", timeout=20).read().decode("utf-8", "replace")
assert any(l.lower().startswith("file") for l in raw.splitlines()), raw[:200]
print("pls ok")
PY

if command -v ffmpeg >/dev/null && [[ ${SMOKE_RTP:-0} == 1 ]]; then
  echo "==> short RTP smoke (SMOKE_RTP=1)"
  # force a somafm-only plan block
  python3 - <<'PY'
import json, os
p = os.path.join(os.environ["CLEVOS_HUB_STATE"], "active_plan.json")
plan = json.load(open(p))
plan["blocks"] = [{
  "at": "00:00", "pick": "random",
  "playlists": [{"title": "Deep Space One", "src": "https://somafm.com/deepspaceone.pls"}]
}]
json.dump(plan, open(p, "w"), indent=2)
PY
  timeout 12 python3 "$TMP/bin/house_radio.py" || true
fi

echo "SMOKE OK root=$TMP"
