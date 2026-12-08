#!/usr/bin/env bash
# Phase 10 — mDNS peer discovery stub for SI cache HTTP peers.
#
# Discovers _clevos-si._tcp (or Avahi browse of gateway HTTP) and prints a
# RELAY_SI_CACHE_PEERS=… line. Does **not** require a second laptop when used
# with --self / loopback publish for same-host smoke.
#
# Usage:
#   ./scripts/si-cache-mdns-discover.sh              # browse (needs avahi-browse)
#   ./scripts/si-cache-mdns-discover.sh --self 8088  # emit self peer base (no mDNS)
#   ./scripts/si-cache-mdns-discover.sh --publish 8088  # avahi-publish stub (fg)
#
# Service type: _clevos-si._tcp  TXT: path=/api/si-cache
set -euo pipefail

SERVICE="_clevos-si._tcp"
PATH_TXT="path=/api/si-cache"

usage() {
  sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
}

emit_peers() {
  local bases=("$@")
  local joined=""
  local b
  for b in "${bases[@]}"; do
    [[ -z "$b" ]] && continue
    if [[ -n "$joined" ]]; then
      joined+=",${b}"
    else
      joined="$b"
    fi
  done
  if [[ -z "$joined" ]]; then
    echo "# no SI peers discovered" >&2
    echo "RELAY_SI_CACHE_PEERS="
    return 1
  fi
  echo "RELAY_SI_CACHE_PEERS=${joined}"
}

cmd="${1:-browse}"
case "$cmd" in
  -h|--help|help) usage; exit 0 ;;
  --self)
    port="${2:-8088}"
    emit_peers "http://127.0.0.1:${port}"
    ;;
  --publish)
    port="${2:-8088}"
    if ! command -v avahi-publish-service >/dev/null 2>&1; then
      echo "avahi-publish-service not found; install avahi-utils or use --self" >&2
      exit 2
    fi
    echo "Publishing ${SERVICE} on port ${port} (${PATH_TXT}) — Ctrl-C to stop" >&2
    exec avahi-publish-service "clevos-si-$(hostname -s 2>/dev/null || echo local)" \
      "$SERVICE" "$port" "$PATH_TXT"
    ;;
  browse|--browse|"")
    if ! command -v avahi-browse >/dev/null 2>&1; then
      echo "avahi-browse not found; install avahi-utils or use --self PORT" >&2
      echo "# stub: set RELAY_SI_CACHE_PEERS manually, e.g. http://192.168.1.10:8088" >&2
      echo "RELAY_SI_CACHE_PEERS="
      exit 2
    fi
    # Parse resolve lines: "=;eth0;IPv4;name;_clevos-si._tcp;local;host;10.0.0.5;8088;"
    mapfile -t lines < <(avahi-browse -rpt "$SERVICE" 2>/dev/null | awk -F';' '
      $1=="=" && $3 ~ /IPv4/ {
        host=$8; port=$9;
        if (host != "" && port != "") print "http://" host ":" port
      }')
    emit_peers "${lines[@]:-}"
    ;;
  *)
    usage >&2
    exit 1
    ;;
esac
