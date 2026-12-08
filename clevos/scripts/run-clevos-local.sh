#!/usr/bin/env bash
# Serve unified clevos web/ (home + /notepad/) on one port for Profile C.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WEB="$ROOT/web"
PORT="${CLEVOS_HOME_PORT:-8090}"
PIDDIR="${XDG_RUNTIME_DIR:-/tmp}/clevos-local"
mkdir -p "$PIDDIR"

stop_one() {
  local name="$1"
  local pidfile="$PIDDIR/$name.pid"
  if [[ -f "$pidfile" ]]; then
    local pid
    pid="$(cat "$pidfile")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
    rm -f "$pidfile"
  fi
}

if [[ "${1:-}" == "stop" ]]; then
  stop_one web
  stop_one home
  stop_one notepad
  echo "Stopped clevos local servers."
  exit 0
fi

# Sync tips → web/
"$ROOT/scripts/sync-web.sh"

stop_one web
stop_one home
stop_one notepad

python3 -m http.server "$PORT" --directory "$WEB" >/dev/null 2>&1 &
echo $! >"$PIDDIR/web.pid"

# Wait until ready
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -sf -o /dev/null "http://127.0.0.1:${PORT}/"; then
    break
  fi
  sleep 0.2
done

cat <<EOF
clevos local server running

  Home (icons):  http://127.0.0.1:${PORT}/
  Notepad:       http://127.0.0.1:${PORT}/notepad/
  Movies:        https://flashbackrepository.org/  (fan-edits)
  Production:    https://clevos-five.vercel.app/  (clevos.app DNS pending)

Open fullscreen:
  export RELAY_WEB_URL=http://127.0.0.1:${PORT}/
  $ROOT/scripts/install-web-launcher.sh
  gtk-launch clevos-web-fullscreen

Preset hook (WASM):
  RELAY_PUBLIC_PRESET_REMOTE_HOOK=http://127.0.0.1:${PORT}

Stop: $0 stop
EOF
