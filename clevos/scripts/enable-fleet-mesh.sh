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
# Appliance: LAN SI/MCP peer HTTP (systemd unit also sets RELAY_BIND=0.0.0.0:8088).
# Host-only / trusted LAN only — exposes SI cache + OS MCP on every NIC.
if [[ -d /opt/clevos ]] && ! grep -q '^RELAY_BIND=' "$ENV_FILE" 2>/dev/null; then
  echo 'RELAY_BIND=0.0.0.0:8088' >>"$ENV_FILE"
fi
# M5 distro seed path (appliance payload or local checkout)
if [[ -f /opt/clevos/si-cache/si_routine_seed.json ]]; then
  upsert RELAY_INSTALL_ROOT /opt/clevos
  upsert RELAY_SI_SEED_PATH /opt/clevos/si-cache/si_routine_seed.json
elif [[ -f "$ROOT/si-cache/si_routine_seed.json" ]]; then
  upsert RELAY_SI_SEED_PATH "$ROOT/si-cache/si_routine_seed.json"
fi
if [[ -d /var/lib/clevos ]] && ! grep -q '^RELAY_SI_CACHE_PATH=' "$ENV_FILE" 2>/dev/null; then
  echo 'RELAY_SI_CACHE_PATH=/var/lib/clevos/si-routine-cache.json' >>"$ENV_FILE"
fi
# C3 file-history: shell overlay only (safest default)
OVERLAY_DEFAULT="${CLEVOS_SHELL_OVERLAY:-$HOME/.clevos/shell}"
if ! grep -q '^CLEVOS_SHELL_OVERLAY=' "$ENV_FILE" 2>/dev/null; then
  echo "CLEVOS_SHELL_OVERLAY=$OVERLAY_DEFAULT" >>"$ENV_FILE"
fi
if ! grep -q '^RELAY_SI_CURATION_REPO=' "$ENV_FILE" 2>/dev/null; then
  echo "RELAY_SI_CURATION_REPO=$OVERLAY_DEFAULT" >>"$ENV_FILE"
fi
if [[ -d /var/lib/clevos ]] && ! grep -q '^RELAY_SI_CONSOLE_STATE_PATH=' "$ENV_FILE" 2>/dev/null; then
  echo 'RELAY_SI_CONSOLE_STATE_PATH=/var/lib/clevos/si-console-state.json' >>"$ENV_FILE"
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
  RELAY_SI_SEED_PATH (M5 distro seed; else embed /opt/clevos/si-cache/…)
  RELAY_SI_CURATION_REPO / CLEVOS_SHELL_OVERLAY (C3 file-history root; default ~/.clevos/shell)
  RELAY_SI_CONSOLE_STATE_PATH (twofold outbox/overlay/jobs/curation rules)
  RELAY_SI_CURATION_REAL_GIT (default on; set 0 to stub os_git_* even for overlay)
  RELAY_BIND (appliance: 0.0.0.0:8088 for host-only SI/MCP; else loopback)

Merge SI peers (keeps static; optional mDNS):
  $ROOT/scripts/enable-si-cache-peers.sh [http://peer:8088 …]
  $ROOT/scripts/si-cache-peer-smoke.sh http://peer:8088

Source before gateway:
  set -a; source $ENV_FILE; set +a

Docs: $ROOT/docs/FLEET_MESH.md · $ROOT/docs/SI_ROUTINE_CACHE.md · $ROOT/si-cache/README.md
EOF
