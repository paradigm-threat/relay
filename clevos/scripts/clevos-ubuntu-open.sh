#!/usr/bin/env bash
# Open clevos fullscreen on Ubuntu (GNOME stays underneath).
# Env: RELAY_WEB_URL (default https://clevos.app/), CLEVOS_BRIDGE_PORT (default 8765),
#      CLEVOS_FULLSCREEN=0 for windowed, CLEVOS_SKIP_BRIDGE=1 to skip bridge start,
#      CLEVOS_HOST_MODE=1 (set by the OS session/installer) for app mode: a dedicated
#      browser profile whose user agent carries clevos-host/1, which is the only
#      thing that turns on host bridge / Exit chrome in the page.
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

# Installers write CLEVOS_HOST_MODE=1 to $SHARE/clevos.env; an explicit env var wins.
if [[ -z "${CLEVOS_HOST_MODE:-}" && -f "$SHARE/clevos.env" ]]; then
  CLEVOS_HOST_MODE="$(sed -n 's/^CLEVOS_HOST_MODE=//p' "$SHARE/clevos.env" | tail -1)"
fi
HOST_MODE="${CLEVOS_HOST_MODE:-0}"
HOST_TOKEN="clevos-host/1"
BROWSER_DIR="$SHARE/browser"

# Major version from `<bin> --version` (e.g. "Google Chrome 131.0.6778.85" -> 131).
browser_major() {
  "$1" --version 2>/dev/null | grep -oE '[0-9]+\.[0-9.]+' | head -1 | cut -d. -f1
}

# Profile dir for <bin>; snap browsers cannot read hidden dirs like ~/.local/share.
profile_dir() {
  local name="$1"
  case "$name" in chromium-browser) name=chromium ;; esac
  if [[ -x "/snap/bin/$name" ]]; then
    echo "$HOME/snap/$name/common/clevos-profile"
  else
    echo "$BROWSER_DIR/$name"
  fi
}

# Chromium-family app-mode flags. --user-agent only applies to a fresh browser
# process, hence the dedicated --user-data-dir.
chromium_host_args() {
  local major dir
  major="$(browser_major "$1")"
  [[ -n "$major" ]] || major=131
  dir="$(profile_dir "$1")"
  mkdir -p "$dir"
  printf '%s\n' "--user-data-dir=$dir" \
    "--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 $HOST_TOKEN"
}

# Firefox app mode: dedicated profile with a user-agent override in user.js.
firefox_host_profile() {
  local major dir
  dir="$(profile_dir firefox)"
  major="$(browser_major firefox)"
  [[ -n "$major" ]] || major=133
  mkdir -p "$dir"
  printf 'user_pref("general.useragent.override", "%s");\n' \
    "Mozilla/5.0 (X11; Linux x86_64; rv:${major}.0) Gecko/20100101 Firefox/${major}.0 $HOST_TOKEN" >"$dir/user.js"
  echo "$dir"
}

ARGS=(--app="$URL")
if [[ "$FULLSCREEN" != "0" ]]; then
  ARGS+=(--start-fullscreen)
fi

chromium_launch() {
  local bin="$1"
  local extra=()
  if [[ "$HOST_MODE" == "1" ]]; then
    mapfile -t extra < <(chromium_host_args "$bin")
  fi
  launch "$bin" "${extra[@]}" "${ARGS[@]}"
}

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
  chromium_launch google-chrome
elif command -v google-chrome-stable >/dev/null 2>&1; then
  chromium_launch google-chrome-stable
elif command -v chromium >/dev/null 2>&1; then
  chromium_launch chromium
elif command -v chromium-browser >/dev/null 2>&1; then
  chromium_launch chromium-browser
elif command -v firefox >/dev/null 2>&1; then
  FF=()
  if [[ "$HOST_MODE" == "1" ]]; then
    FF=(--no-remote --profile "$(firefox_host_profile)")
  fi
  if [[ "$FULLSCREEN" != "0" ]]; then
    launch firefox "${FF[@]}" --kiosk "$URL"
  else
    launch firefox "${FF[@]}" --new-window "$URL"
  fi
else
  exec xdg-open "$URL"
fi
