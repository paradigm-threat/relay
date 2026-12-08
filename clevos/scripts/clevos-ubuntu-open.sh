#!/usr/bin/env bash
# Open clevos fullscreen on Ubuntu (GNOME stays underneath).
# Env: RELAY_WEB_URL (default https://clevos.app/), CLEVOS_BRIDGE_PORT (default 8765),
#      CLEVOS_FULLSCREEN=0 for windowed, CLEVOS_SKIP_BRIDGE=1 to skip bridge start.
set -euo pipefail

SHARE="${XDG_DATA_HOME:-$HOME/.local/share}/clevos"
ROOT="$(cd "$(dirname "$0")/.." && pwd 2>/dev/null || true)"
URL="${RELAY_WEB_URL:-https://clevos.app/}"
PORT="${CLEVOS_BRIDGE_PORT:-8765}"
FULLSCREEN="${CLEVOS_FULLSCREEN:-1}"

bridge_py=""
if [[ -f "$SHARE/clevos-host-bridge.py" ]]; then
  bridge_py="$SHARE/clevos-host-bridge.py"
elif [[ -n "${ROOT:-}" && -f "$ROOT/scripts/clevos-host-bridge.py" ]]; then
  bridge_py="$ROOT/scripts/clevos-host-bridge.py"
fi

start_bridge() {
  if [[ "${CLEVOS_SKIP_BRIDGE:-0}" == "1" ]]; then
    return 0
  fi
  if [[ -z "$bridge_py" ]]; then
    echo "warn: host bridge script not found (Device apps unavailable)" >&2
    return 0
  fi
  if curl -fsS --max-time 1 "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    return 0
  fi
  # Prefer user systemd unit when installed
  if systemctl --user is-enabled clevos-host-bridge.service >/dev/null 2>&1; then
    systemctl --user start clevos-host-bridge.service 2>/dev/null || true
    sleep 0.3
    if curl -fsS --max-time 1 "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
      return 0
    fi
  fi
  mkdir -p "$SHARE"
  nohup python3 "$bridge_py" --port "$PORT" >>"$SHARE/bridge.log" 2>&1 &
  echo $! >"$SHARE/bridge.pid"
  sleep 0.2
}

start_bridge

ARGS=(--app="$URL")
if [[ "$FULLSCREEN" != "0" ]]; then
  ARGS+=(--start-fullscreen)
fi

PID_FILE="${XDG_RUNTIME_DIR:-/tmp}/clevos-browser.pid"
launch() {
  local bin="$1"
  shift
  "$bin" "$@" &
  echo $! >"$PID_FILE"
  wait $! || true
  rm -f "$PID_FILE"
}

if command -v google-chrome >/dev/null 2>&1; then
  launch google-chrome "${ARGS[@]}"
elif command -v google-chrome-stable >/dev/null 2>&1; then
  launch google-chrome-stable "${ARGS[@]}"
elif command -v chromium >/dev/null 2>&1; then
  launch chromium "${ARGS[@]}"
elif command -v chromium-browser >/dev/null 2>&1; then
  launch chromium-browser "${ARGS[@]}"
elif command -v firefox >/dev/null 2>&1; then
  if [[ "$FULLSCREEN" != "0" ]]; then
    launch firefox --kiosk "$URL"
  else
    launch firefox --new-window "$URL"
  fi
else
  exec xdg-open "$URL"
fi
