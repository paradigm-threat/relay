#!/usr/bin/env bash
# Restart tip-host when shell tip / overlay CS changes (Phase 12 live reload MVP for desktop).
# Usage: ./clevos-desktop-watch.sh [--repo PATH]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SIBLING="$(cd "$ROOT/.." && pwd)"
REPO="${CLEVOS_SHELL_TIP:-$ROOT/tips/clevos-home}"
OVERLAY="${CLEVOS_SHELL_OVERLAY:-$HOME/.clevos/shell}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    *) echo "Unknown: $1" >&2; exit 1 ;;
  esac
done

DESKTOP_BIN="${CLEVOS_DESKTOP_BIN:-}"
if [[ -z "$DESKTOP_BIN" ]]; then
  if [[ -x "$SIBLING/target/debug/relay-client-desktop" ]]; then
    DESKTOP_BIN="$SIBLING/target/debug/relay-client-desktop"
  elif command -v relay-client-desktop >/dev/null 2>&1; then
    DESKTOP_BIN=$(command -v relay-client-desktop)
  else
    echo "Build relay-client-desktop or set CLEVOS_DESKTOP_BIN" >&2
    exit 1
  fi
fi

WATCH_PATHS=("$REPO/hooks" "$REPO/apps.json")
[[ -d "$OVERLAY" ]] && WATCH_PATHS+=("$OVERLAY")

echo "Watching ${WATCH_PATHS[*]} — restarting tip-host on change"
echo "Binary: $DESKTOP_BIN --repo $REPO"

run_once() {
  "$DESKTOP_BIN" --repo "$REPO" &
  pid=$!
  echo "tip-host pid $pid"
}

if command -v inotifywait >/dev/null 2>&1; then
  run_once
  while inotifywait -r -e modify,create,delete,move "${WATCH_PATHS[@]}" 2>/dev/null; do
    echo "==> tip change — restarting"
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    sleep 0.2
    run_once
  done
else
  echo "inotifywait missing — single run (install inotify-tools for watch loop)"
  exec "$DESKTOP_BIN" --repo "$REPO"
fi
