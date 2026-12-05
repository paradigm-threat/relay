#!/usr/bin/env bash
# Wire SI cache LAN peers into clevos/relay.env without wiping static peers.
#
# Merges (deduped, order preserved):
#   1. Existing RELAY_SI_CACHE_PEERS from the env file (static / prior)
#   2. Optional CLI args (http://host:port …)
#   3. Optional mDNS browse via si-cache-mdns-discover.sh (when Avahi is up)
#
# Usage:
#   ./scripts/enable-si-cache-peers.sh
#   ./scripts/enable-si-cache-peers.sh http://192.168.56.103:8088
#   ./scripts/enable-si-cache-peers.sh --no-mdns http://192.168.56.103:8088
#   RELAY_ENV_FILE=/etc/clevos/relay.env ./scripts/enable-si-cache-peers.sh
#
# Does not restart the gateway — source the env (or restart relay-gateway) after.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${RELAY_ENV_FILE:-$HOME/.config/clevos/relay.env}"
DISCOVER="$ROOT/scripts/si-cache-mdns-discover.sh"
USE_MDNS=1
EXTRA=()

usage() {
  sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help|help) usage; exit 0 ;;
    --no-mdns) USE_MDNS=0; shift ;;
    --mdns) USE_MDNS=1; shift ;;
    --env) ENV_FILE="$2"; shift 2 ;;
    http://*|https://*) EXTRA+=("$1"); shift ;;
    *)
      echo "Unknown arg: $1 (expect http(s)://peer or --no-mdns)" >&2
      exit 1
      ;;
  esac
done

mkdir -p "$(dirname "$ENV_FILE")"
touch "$ENV_FILE"

existing=""
if grep -q '^RELAY_SI_CACHE_PEERS=' "$ENV_FILE" 2>/dev/null; then
  existing="$(grep '^RELAY_SI_CACHE_PEERS=' "$ENV_FILE" | tail -1 | cut -d= -f2-)"
fi

mdns_peers=""
if [[ "$USE_MDNS" == 1 && -x "$DISCOVER" ]]; then
  # browse may exit non-zero when nothing found — still OK
  line="$("$DISCOVER" browse 2>/dev/null || true)"
  if [[ "$line" == RELAY_SI_CACHE_PEERS=* ]]; then
    mdns_peers="${line#RELAY_SI_CACHE_PEERS=}"
  fi
fi

declare -a out=()
declare -A seen=()

add_token() {
  local tok="$1"
  tok="${tok#"${tok%%[![:space:]]*}"}"
  tok="${tok%"${tok##*[![:space:]]}"}"
  tok="${tok%/}"
  [[ -z "$tok" ]] && return 0
  if [[ -z "${seen[$tok]:-}" ]]; then
    seen[$tok]=1
    out+=("$tok")
  fi
}

add_list() {
  local raw="${1:-}"
  local part
  raw="${raw//;/ }"
  raw="${raw//,/ }"
  for part in $raw; do
    add_token "$part"
  done
}

add_list "$existing"
for e in "${EXTRA[@]:-}"; do add_list "$e"; done
add_list "$mdns_peers"

joined=""
for b in "${out[@]:-}"; do
  if [[ -n "$joined" ]]; then
    joined+=",$b"
  else
    joined="$b"
  fi
done

if grep -q '^RELAY_SI_CACHE_PEERS=' "$ENV_FILE" 2>/dev/null; then
  sed -i "s|^RELAY_SI_CACHE_PEERS=.*|RELAY_SI_CACHE_PEERS=${joined}|" "$ENV_FILE"
else
  {
    echo
    echo "# SI LAN peers (static + optional mDNS) — $(date -Iseconds)"
    echo "RELAY_SI_CACHE_PEERS=${joined}"
  } >>"$ENV_FILE"
fi

upsert_flag() {
  local key="$1" val="$2"
  if ! grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    echo "${key}=${val}" >>"$ENV_FILE"
  fi
}
upsert_flag RELAY_INFERENCE_CACHE 1
upsert_flag RELAY_SI_CACHE 1

cat <<EOF
Updated SI peers → $ENV_FILE
  RELAY_SI_CACHE_PEERS=${joined:-"(empty — add http://peer:8088 or enable Avahi mDNS)"}
  static kept: yes
  mDNS browse: $([[ "$USE_MDNS" == 1 ]] && echo on || echo off)

Apply:
  set -a; source $ENV_FILE; set +a
  # or: sudo systemctl restart relay-gateway

Discover-only (no write): $DISCOVER
Publish this node: $DISCOVER --publish 8088
Docs: $ROOT/docs/FLEET_MESH.md
EOF
