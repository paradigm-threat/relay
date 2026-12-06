#!/usr/bin/env bash
# Host ↔ guest SI peer smoke: PUT unique fleet entry on PEER, lookup HIT source=lan
# from a short-lived local gateway with RELAY_SI_CACHE_PEERS pointing at PEER.
#
# Usage:
#   ./scripts/si-cache-peer-smoke.sh [peerBaseUrl]
#   ./scripts/si-cache-peer-smoke.sh http://192.168.56.103:8088
#
# Requires: curl, node, relay-gateway release binary (sibling or PATH).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PEER="${1:-http://192.168.56.103:8088}"
PEER="${PEER%/}"
GW_BIN="${RELAY_GATEWAY_BIN:-}"
if [[ -z "$GW_BIN" ]]; then
  for cand in \
    "$(command -v relay-gateway || true)" \
    "$ROOT/../relay-gateway/target/release/relay-gateway" \
    /usr/local/bin/relay-gateway \
    /opt/clevos/bin/relay-gateway; do
    if [[ -n "$cand" && -x "$cand" ]]; then
      GW_BIN="$cand"
      break
    fi
  done
fi
[[ -n "$GW_BIN" && -x "$GW_BIN" ]] || {
  echo "relay-gateway binary not found (set RELAY_GATEWAY_BIN)" >&2
  exit 2
}

HOST_PORT="${SI_SMOKE_PORT:-19088}"
PERSIST="${TMPDIR:-/tmp}/si-peer-smoke-$$.json"
TID="os.demo.hostpeer.$(date +%s)"
LOG="${TMPDIR:-/tmp}/si-peer-smoke-$$.log"

cleanup() {
  if [[ -n "${GW_PID:-}" ]] && kill -0 "$GW_PID" 2>/dev/null; then
    kill "$GW_PID" 2>/dev/null || true
    wait "$GW_PID" 2>/dev/null || true
  fi
  rm -f "$PERSIST"
}
trap cleanup EXIT

echo "== peer health $PEER =="
curl -sf -m5 "$PEER/api/si-cache" >/dev/null
curl -sf -m5 "$PEER/api/mcp/clevos-os?health=1" >/dev/null
echo OK

echo "== PUT $TID on peer =="
PUT_BODY=$(curl -sf -m5 -X PUT "$PEER/api/si-cache/entry" \
  -H 'content-type: application/json' \
  -d "{\"template_id\":\"$TID\",\"slots_schema\":[\"n\"],\"summary\":\"Host-peer smoke {{n}}\",\"privacy\":\"fleet\",\"confirm_required\":false,\"plan\":{\"steps\":[{\"tool\":\"os_sys_status\",\"args\":{},\"confirm_required\":false}]}}")
echo "$PUT_BODY"
echo "$PUT_BODY" | grep -q '"stored":true'

fuser -k "${HOST_PORT}/tcp" 2>/dev/null || true
sleep 0.2
export RELAY_BIND="127.0.0.1:${HOST_PORT}"
export RELAY_INFERENCE_CACHE=1
export RELAY_SI_CACHE=1
export RELAY_SI_CACHE_PATH="$PERSIST"
export RELAY_SI_CACHE_PEERS="$PEER"
export RELAY_SI_BACKEND=0
export RELAY_PUBLIC_HOSTNAME=si-peer-smoke.local
export RUST_LOG=warn

"$GW_BIN" >"$LOG" 2>&1 &
GW_PID=$!
for _ in $(seq 1 40); do
  if curl -sf -m1 "http://127.0.0.1:${HOST_PORT}/api/si-cache" >/dev/null; then
    break
  fi
  sleep 0.25
done
curl -sf -m3 "http://127.0.0.1:${HOST_PORT}/api/si-cache" | grep -q "$PEER"

echo "== MCP lookup on host → expect HIT lan =="
node <<NODE
const base = 'http://127.0.0.1:${HOST_PORT}'
const tid = '${TID}'
;(async () => {
  const res = await fetch(base + '/api/mcp/clevos-os', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'si_cache_lookup', arguments: { template_id: tid, slots: { n: 'lan' } } },
    }),
  })
  const body = await res.json()
  const hit = JSON.parse(body?.result?.content?.[0]?.text || '{}')
  console.log(JSON.stringify({ status: hit.status, source: hit.source, template_id: hit.template_id }))
  if (hit.status !== 'HIT' || hit.source !== 'lan') process.exit(1)
})()
NODE

echo "PASS host↔peer SI HIT source=lan tid=$TID peer=$PEER"
