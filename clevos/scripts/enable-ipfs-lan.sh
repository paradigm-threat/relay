#!/usr/bin/env bash
# Announce/serve pinned CIDs on LAN (Phase 13): flag env, then mDNS + fleet peering via ipfs-mesh-peers.sh.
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
grep -q '^CLEVOS_IPFS_SWARM_PEERS=' "$ENV_FILE" || echo 'CLEVOS_IPFS_SWARM_PEERS=' >>"$ENV_FILE"

echo "LAN/remote IPFS share flagged on → $ENV_FILE"
if command -v ipfs >/dev/null && ipfs config Identity.PeerID >/dev/null 2>&1; then
  RELAY_ENV_FILE="$ENV_FILE" "$ROOT/scripts/ipfs-mesh-peers.sh" apply
else
  echo "Kubo not initialised — run scripts/install-ipfs.sh, then scripts/ipfs-mesh-peers.sh apply."
fi
echo "Docs: $ROOT/docs/IPFS.md"
