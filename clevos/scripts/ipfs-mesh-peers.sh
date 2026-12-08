#!/usr/bin/env bash
# Phase 13: wire Kubo LAN announce to fleet-mesh peers (mDNS + persistent Peering.Peers).
# Usage: scripts/ipfs-mesh-peers.sh [self|apply|status]
#   self    print this node's LAN multiaddrs — paste into a peer's CLEVOS_IPFS_SWARM_PEERS
#   apply   (default) mDNS on/off per CLEVOS_IPFS_REMOTE; Peering.Peers := CLEVOS_IPFS_SWARM_PEERS; dial if online
#   status  mDNS flag, configured peering, connected LAN peers
# Peers: CLEVOS_IPFS_SWARM_PEERS="/ip4/192.168.1.20/tcp/4001/p2p/12D3Koo… …" (space or comma separated)
set -euo pipefail
ENV_FILE="${RELAY_ENV_FILE:-$HOME/.config/clevos/relay.env}"
# shellcheck disable=SC1090
[[ -f $ENV_FILE ]] && { set -a; source "$ENV_FILE"; set +a; }
REMOTE="${CLEVOS_IPFS_REMOTE:-1}"
PEER_LIST="${CLEVOS_IPFS_SWARM_PEERS:-}"
read -ra PEERS <<<"${PEER_LIST//,/ }"
LAN_RE='^/ip4/(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)'

command -v ipfs >/dev/null || { echo "ipfs not on PATH — scripts/install-ipfs.sh" >&2; exit 1; }
online() { ipfs swarm addrs local >/dev/null 2>&1; }

# Private IPv4s on real NICs; skips docker/libvirt/vbox bridges peers can't reach.
lan_ips() {
  ip -4 -o addr show scope global \
    | awk '$2 !~ /^(docker|virbr|br-|veth|vboxnet|lo)/ {sub(/\/.*/, "", $4); print $4}' \
    | while read -r a; do [[ /ip4/$a/ =~ $LAN_RE ]] && echo "$a"; done || true
}

self_addrs() {
  local id port a
  id="$(ipfs config Identity.PeerID)"
  if online; then
    for a in $(lan_ips); do
      ipfs swarm addrs local | grep -E "^/ip4/${a//./\\.}/(tcp/[0-9]+|udp/[0-9]+/quic-v1)$" || true
    done | sed "s|\$|/p2p/$id|"
    return
  fi
  port="$(ipfs config Addresses.Swarm | grep -oE '/ip4/0\.0\.0\.0/tcp/[0-9]+' | head -1 | grep -oE '[0-9]+$' || echo 4001)"
  for a in $(lan_ips); do echo "/ip4/$a/tcp/$port/p2p/$id"; done
}

peering_json() {
  python3 - "$@" <<'EOF'
import json, sys
by_id = {}
for ma in sys.argv[1:]:
    addr, sep, pid = ma.rpartition("/p2p/")
    if not sep or not pid:
        sys.exit(f"peer multiaddr needs /p2p/<PeerID>: {ma}")
    by_id.setdefault(pid, [])
    if addr:
        by_id[pid].append(addr)
print(json.dumps([{"ID": k, "Addrs": v} for k, v in by_id.items()]))
EOF
}

case "${1:-apply}" in
  self)
    self_addrs
    ;;
  apply)
    if [[ $REMOTE == 0 ]]; then
      ipfs config --json Discovery.MDNS.Enabled false
      echo "CLEVOS_IPFS_REMOTE=0 → mDNS off; Peering.Peers left as-is"
      exit 0
    fi
    json="$(peering_json "${PEERS[@]}")"
    ipfs config --json Discovery.MDNS.Enabled true
    ipfs config --json Peering.Peers "$json"
    echo "mDNS on; Peering.Peers = ${#PEERS[@]} addr(s) (restart daemon to reload config)"
    if online; then
      for ma in "${PEERS[@]}"; do
        ipfs swarm peering add "$ma" >/dev/null && ipfs swarm connect "$ma" >/dev/null 2>&1 \
          && echo "connected $ma" || echo "queued   $ma (peering retries in background)"
      done
    fi
    echo "Share this node with peers:"
    self_addrs | sed 's/^/  /'
    ;;
  status)
    echo "mDNS: $(ipfs config Discovery.MDNS.Enabled)"
    echo "Peering.Peers: $(ipfs config Peering.Peers 2>/dev/null || echo null)"
    if online; then
      echo "LAN peers connected:"
      ipfs swarm peers | grep -E "$LAN_RE" | sed 's/^/  /' || echo "  (none)"
    else
      echo "daemon offline"
    fi
    ;;
  -h|--help) sed -n '2,7p' "$0" ;;
  *) echo "unknown command: $1" >&2; exit 2 ;;
esac
