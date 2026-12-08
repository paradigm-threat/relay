#!/usr/bin/env bash
# Full local smoke: dual-root curation (shell overlay + Desktop) + MCP validate.
# Does not touch remote servers. Safe: commits under CLEVOS_SHELL_OVERLAY and a
# temp Desktop when RELAY_SI_SMOKE_DESKTOP is unset (never clobber ~/Desktop).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GW="${RELAY_GATEWAY_DIR:-$ROOT/../relay-gateway}"
OVERLAY="${CLEVOS_SHELL_OVERLAY:-$HOME/.clevos/shell}"
# Avoid 18088 — VirtualBox clevos-appliance NAT-forwards host 18088→guest :8088.
BIND="${RELAY_SI_SMOKE_BIND:-127.0.0.1:18089}"
STATE_DIR="${RELAY_SI_SMOKE_STATE:-/tmp/si-curation-smoke}"
PORT="${BIND##*:}"
DESKTOP="${RELAY_SI_SMOKE_DESKTOP:-$STATE_DIR/desktop}"

echo "== ensure shell overlay =="
"$ROOT/scripts/ensure-shell-overlay.sh"
export CLEVOS_SHELL_OVERLAY="$OVERLAY"
export RELAY_SI_CURATION_REPO="$OVERLAY"

echo "== ensure smoke Desktop git =="
CLEVOS_DESKTOP="$DESKTOP" "$ROOT/scripts/init-git-desktop.sh" "$DESKTOP"
export CLEVOS_DESKTOP="$DESKTOP"
git -C "$DESKTOP" config user.email >/dev/null 2>&1 \
  || git -C "$DESKTOP" config user.email "si-smoke@clevos.local"
git -C "$DESKTOP" config user.name >/dev/null 2>&1 \
  || git -C "$DESKTOP" config user.name "SI Curation Smoke"

# Ensure git identity for commits in this overlay (local only).
git -C "$OVERLAY" config user.email >/dev/null 2>&1 \
  || git -C "$OVERLAY" config user.email "si-smoke@clevos.local"
git -C "$OVERLAY" config user.name >/dev/null 2>&1 \
  || git -C "$OVERLAY" config user.name "SI Curation Smoke"

MARKER="$OVERLAY/chrome/si-curation-smoke.marker"
mkdir -p "$OVERLAY/chrome"
echo "si curation smoke $(date -Is)" >"$MARKER"
echo "dirty marker: $MARKER"
DESK_MARKER="$DESKTOP/si-curation-smoke.marker"
echo "si desktop curation smoke $(date -Is)" >"$DESK_MARKER"
echo "dirty desktop marker: $DESK_MARKER"

mkdir -p "$STATE_DIR/repos"
PERSIST="$STATE_DIR/si-routine-cache.json"
CONSOLE="$STATE_DIR/si-console-state.json"
rm -f "$PERSIST" "$CONSOLE"

echo "== unit tests (si_console_state + si_curation_worker) =="
(
  cd "$GW"
  cargo test --lib si_console_state -- --nocapture
  cargo test --lib si_curation_worker -- --nocapture
)

echo "== build + start local gateway on $BIND =="
(
  cd "$GW"
  cargo build --bin relay-gateway
)
# Always restart smoke gateway so binary matches this checkout.
if [[ -f "$STATE_DIR/gateway.pid" ]]; then
  kill "$(cat "$STATE_DIR/gateway.pid")" 2>/dev/null || true
  rm -f "$STATE_DIR/gateway.pid"
fi
pkill -f "relay-gateway serve --repo $STATE_DIR/repos" 2>/dev/null || true
sleep 0.3
RELAY_SI_CACHE=1 \
RELAY_INFERENCE_CACHE=1 \
RELAY_SI_CACHE_PATH="$PERSIST" \
RELAY_SI_CONSOLE_STATE_PATH="$CONSOLE" \
RELAY_SI_CURATION_REPO="$OVERLAY" \
CLEVOS_SHELL_OVERLAY="$OVERLAY" \
CLEVOS_DESKTOP="$DESKTOP" \
RELAY_SI_CURATION_SCHEDULER=0 \
RUST_LOG=info \
"$GW/target/debug/relay-gateway" serve --repo "$STATE_DIR/repos" --bind "$BIND" \
  >"$STATE_DIR/gateway.log" 2>&1 &
echo $! >"$STATE_DIR/gateway.pid"
for i in $(seq 1 40); do
  if curl -sf "http://$BIND/api/mcp/clevos-os?health=1" >/dev/null; then
    break
  fi
  sleep 0.25
done

echo "== MCP validate =="
node "$GW/scripts/validate-clevos-os-mcp.mjs" "http://$BIND"

# Validate's curation_run_once may have already committed markers.
echo "si curation smoke $(date -Is) round2" >"$MARKER"
echo "si desktop curation smoke $(date -Is) round2" >"$DESK_MARKER"
echo "re-dirtied markers for dedicated C3 assert"

echo "== curation run_once (host git on overlay + Desktop) =="
python3 - <<PY
import json, urllib.request
base = "http://$BIND/api/mcp/clevos-os"

def rpc(method, params, id=1):
    req = urllib.request.Request(
        base,
        data=json.dumps({"jsonrpc": "2.0", "id": id, "method": method, "params": params}).encode(),
        headers={"content-type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)

def tool(name, arguments, id=1):
    body = rpc("tools/call", {"name": name, "arguments": arguments}, id)
    text = body["result"]["content"][0]["text"]
    return json.loads(text)

rules = tool("si_curation_get_rules", {}, 1)
assert rules["rules"]["cadence"] == "daily", rules
assert rules["rules"]["path_allow"] == ["~/.clevos/shell/**", "~/Desktop/**"], rules
print("rules ok", rules["rules"]["cadence"], rules["rules"]["path_allow"])

status = tool("os_git_status", {}, 2)
print("git status", status.get("mode"), "clean=", status.get("clean"), "dirty=", status.get("dirty"))
assert status.get("mode") == "host" or status.get("stub") is False
assert status.get("clean") is False, status

run = tool("si_curation_run_once", {"message": "curation: local smoke batch", "confirm": True}, 3)
print("run_once", json.dumps({k: run.get(k) for k in ("ok","executed","mode","committed","skipped","sha","paths","repos","error","message")}, default=str))
assert run.get("ok") is True and run.get("executed") is True, run
assert run.get("mode") == "host", run
assert run.get("committed") is True, run
repos = run.get("repos") or []
committed = [r for r in repos if r.get("committed") is True]
assert len(committed) >= 2, run

status2 = tool("os_git_status", {}, 4)
print("git status after", "clean=", status2.get("clean"), "dirty=", status2.get("dirty"))
assert status2.get("clean") is True, status2

log = tool("os_git_log", {"limit": 5}, 5)
print("git log", log.get("commits"))
assert log.get("mode") == "host" or log.get("stub") is False
assert any("curation: local smoke batch" in (c.get("subject") or "") for c in log.get("commits") or []), log
print("OK — dual-root curation smoke")
PY

echo "== overlay log -1 =="
git -C "$OVERLAY" log -1 --oneline
echo "== desktop log -1 =="
git -C "$DESKTOP" log -1 --oneline

if [[ -f "$STATE_DIR/gateway.pid" ]]; then
  kill "$(cat "$STATE_DIR/gateway.pid")" 2>/dev/null || true
  rm -f "$STATE_DIR/gateway.pid"
fi

echo "PASS — local SI curation smoke complete"
echo "  overlay:  $OVERLAY"
echo "  desktop:  $DESKTOP"
echo "  state:    $STATE_DIR"
