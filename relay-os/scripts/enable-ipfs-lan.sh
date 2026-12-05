#!/usr/bin/env bash
# Stub: announce/serve pinned CIDs on LAN (Phase 13). Kubo swarm dials peers when online.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${RELAY_ENV_FILE:-$HOME/.config/clevos/relay.env}"
mkdir -p "$(dirname "$ENV_FILE")"
touch "$ENV_FILE"

upsert() {
  local key="$1" val="$2"
  if grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$val" >>"$ENV_FILE"
  fi
}

upsert CLEVOS_IPFS_REMOTE 1
upsert RELAY_DESKTOP_IPFS 1
# Optional: multiaddr peers later
# CLEVOS_IPFS_SWARM_PEERS=

echo "LAN/remote IPFS share flagged on → $ENV_FILE"
echo "Ensure Kubo is running (desktop default-on or: ipfs daemon)."
echo "Docs: $ROOT/docs/IPFS.md"
