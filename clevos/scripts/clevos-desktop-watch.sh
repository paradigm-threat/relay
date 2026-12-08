#!/usr/bin/env bash
# Phase 12 live reload for the desktop tip-host.
# Default: one process with --live — tip/overlay edits re-run the hook in the open window (last-good on error).
# --restart: legacy loop that kills and relaunches tip-host on change (needs inotify-tools).
# Usage: ./clevos-desktop-watch.sh [--repo PATH] [--restart]
# The checkout must be its own git repo (tip-host mirrors HEAD for the embedded gateway).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SIBLING="$(cd "$ROOT/.." && pwd)"
REPO="${CLEVOS_SHELL_TIP:-$ROOT/tips/clevos-home}"
OVERLAY="${CLEVOS_SHELL_OVERLAY:-$HOME/.clevos/shell}"
MODE=live

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    --restart) MODE=restart; shift ;;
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

if [[ ! -e $REPO/.git ]]; then
  echo "$REPO is not its own git repo; tip-host needs one (e.g. scripts/ensure-shell-overlay.sh or git init a copy)" >&2
  exit 1
fi

if [[ $MODE == live ]]; then
  [[ -d $OVERLAY ]] && export CLEVOS_SHELL_OVERLAY="$OVERLAY"
  echo "Live reload in-window: $DESKTOP_BIN --repo $REPO --live"
  exec "$DESKTOP_BIN" --repo "$REPO" --live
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
