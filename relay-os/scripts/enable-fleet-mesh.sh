#!/usr/bin/env bash
# Phase 10 — enable IRC / fleet mesh defaults for local Relay server profile.
# Writes env names the gateway actually reads (see relay-gateway irc_mesh + inference_cache).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${RELAY_ENV_FILE:-$HOME/.config/clevos/relay.env}"
mkdir -p "$(dirname "$ENV_FILE")"

upsert() {
  local key="$1" val="$2"
  if grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$val" >>"$ENV_FILE"
  fi
}

touch "$ENV_FILE"
{
  echo
  echo "# clevos Phase 10 — SI fleet mesh ($(date -Iseconds))"
} >>"$ENV_FILE"

upsert RELAY_IRC_MESH 1
upsert RELAY_IRC_ENABLED 1
upsert RELAY_IRC_MESH_CHANNEL '#relay'
upsert RELAY_FLEET_CHANNEL '#relay'
upsert RELAY_INFERENCE_CACHE 1
upsert RELAY_SI_CACHE 1
# Local Ergo default when not using pub1 TLS mesh
if ! grep -q '^RELAY_IRC_MESH_ADDR=' "$ENV_FILE" 2>/dev/null; then
  echo 'RELAY_IRC_MESH_ADDR=127.0.0.1:6667' >>"$ENV_FILE"
fi
if ! grep -q '^RELAY_IRC_TLS=' "$ENV_FILE" 2>/dev/null; then
  echo 'RELAY_IRC_TLS=0' >>"$ENV_FILE"
fi

cat <<EOF
Updated mesh defaults → $ENV_FILE

Gateway reads:
  RELAY_IRC_MESH / RELAY_IRC_ENABLED
  RELAY_IRC_MESH_CHANNEL / RELAY_FLEET_CHANNEL
  RELAY_IRC_MESH_ADDR, RELAY_IRC_TLS
  RELAY_IRC_ACCOUNT + RELAY_IRC_PASSWORD (set separately / irc-mesh.env)
  RELAY_INFERENCE_CACHE / RELAY_SI_CACHE (fleet arm + LAN SI store)
  RELAY_SI_CACHE_PEERS (optional comma HTTP bases for peer HIT)

Source before gateway:
  set -a; source $ENV_FILE; set +a

Docs: $ROOT/docs/FLEET_MESH.md · $ROOT/docs/SI_ROUTINE_CACHE.md
EOF
