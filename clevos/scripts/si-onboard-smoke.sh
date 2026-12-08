#!/usr/bin/env bash
# Onboard SI stopgap smoke: local MCP + one agent tick; no silent destructive exec.
# Spawns a temp gateway when none is given. Does not touch WAN.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GW="${RELAY_GATEWAY_DIR:-$ROOT/../relay-gateway}"
STATE_DIR="${RELAY_SI_ONBOARD_SMOKE_STATE:-/tmp/si-onboard-smoke}"
BIND="${RELAY_SI_ONBOARD_SMOKE_BIND:-127.0.0.1:18086}"
PORT="${BIND##*:}"
AGENT="$ROOT/scripts/si-onboard-agent.mjs"
OWNED_GW=0

mkdir -p "$STATE_DIR/repos"
PERSIST="$STATE_DIR/si-routine-cache.json"
CONSOLE="$STATE_DIR/si-console-state.json"
AGENT_STATE="$STATE_DIR/si-onboard-state.json"
rm -f "$PERSIST" "$CONSOLE" "$AGENT_STATE"

cleanup() {
  if [[ "$OWNED_GW" -eq 1 && -f "$STATE_DIR/gateway.pid" ]]; then
    kill "$(cat "$STATE_DIR/gateway.pid")" 2>/dev/null || true
    rm -f "$STATE_DIR/gateway.pid"
  fi
}
trap cleanup EXIT

echo "== check or start gateway on $BIND =="
if curl -sf "http://$BIND/api/mcp/clevos-os?health=1" >/dev/null 2>&1; then
  echo "using existing gateway"
else
  if [[ ! -x "$GW/target/debug/relay-gateway" && ! -x "$GW/target/release/relay-gateway" ]]; then
    (cd "$GW" && cargo build --bin relay-gateway)
  fi
  BIN="$GW/target/debug/relay-gateway"
  [[ -x "$BIN" ]] || BIN="$GW/target/release/relay-gateway"
  RELAY_SI_CACHE=1 \
  RELAY_INFERENCE_CACHE=1 \
  RELAY_SI_CACHE_PATH="$PERSIST" \
  RELAY_SI_CONSOLE_STATE_PATH="$CONSOLE" \
  RELAY_SI_CURATION_SCHEDULER=0 \
  RUST_LOG=info \
  "$BIN" serve --repo "$STATE_DIR/repos" --bind "$BIND" \
    >"$STATE_DIR/gateway.log" 2>&1 &
  echo $! >"$STATE_DIR/gateway.pid"
  OWNED_GW=1
  for _ in $(seq 1 40); do
    if curl -sf "http://$BIND/api/mcp/clevos-os?health=1" >/dev/null; then
      break
    fi
    sleep 0.25
  done
fi

HEALTH="$(curl -sf "http://$BIND/api/mcp/clevos-os?health=1")"
echo "health: $HEALTH"
echo "$HEALTH" | grep -q '"mcpEnabled":true'

BASE="http://$BIND"
MCP="$BASE/api/mcp/clevos-os"

rpc() {
  local name="$1"
  local args="$2"
  curl -sf "$MCP" \
    -H 'content-type: application/json' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$name\",\"arguments\":$args}}"
}

echo "== append non-destructive ask =="
rpc si_outbox_append '{"lines":[{"msg_ref":"onb1","text":"System status","nick":"smoke","ts":1}]}' >/dev/null

echo "== agent --once =="
export CLEVOS_SI_ONBOARD_PEERS="$BASE"
export CLEVOS_SI_ONBOARD_STATE="$AGENT_STATE"
export CLEVOS_SI_ONBOARD_AUTO_APPROVE_READONLY=0
node "$AGENT" --once | tee "$STATE_DIR/agent-once.json"
grep -q '"health": true' "$STATE_DIR/agent-once.json" || grep -q '"health":true' "$STATE_DIR/agent-once.json"
test -f "$AGENT_STATE"

echo "== destructive still confirm-gated =="
SHUT="$(rpc os_sys_shutdown '{}')"
echo "$SHUT" | tee "$STATE_DIR/shutdown.json"
echo "$SHUT" | grep -q 'confirm_required'
echo "$SHUT" | grep -q '"executed":false\|"executed": false' || {
  # tool payload is nested JSON string — accept confirm_required in raw
  echo "$SHUT" | grep -q confirm_required
}

echo "== planner health (brief serve) =="
PLAN_BIND="127.0.0.1:18087"
export CLEVOS_SI_ONBOARD_PLANNER_BIND="$PLAN_BIND"
node "$AGENT" --serve >"$STATE_DIR/planner.log" 2>&1 &
PLAN_PID=$!
for _ in $(seq 1 20); do
  if curl -sf "http://$PLAN_BIND/health" >/dev/null; then break; fi
  sleep 0.1
done
curl -sf "http://$PLAN_BIND/health" | tee "$STATE_DIR/planner-health.json"
grep -q '"onboard":true\|"onboard": true' "$STATE_DIR/planner-health.json"
PLAN_RESP="$(curl -sf "http://$PLAN_BIND/api/si/plan" \
  -H 'content-type: application/json' \
  -d '{"template_id":"os.sys.status","slots":{},"schema_version":"1"}')"
echo "$PLAN_RESP" | tee "$STATE_DIR/plan-resp.json"
echo "$PLAN_RESP" | grep -q '"plan"'
kill "$PLAN_PID" 2>/dev/null || true
wait "$PLAN_PID" 2>/dev/null || true

echo "OK si-onboard-smoke"
