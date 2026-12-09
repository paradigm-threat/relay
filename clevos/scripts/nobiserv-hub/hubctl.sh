#!/usr/bin/env bash
# Hub control: start|stop|status|apply|smoke
set -euo pipefail
HUB="${CLEVOS_HUB_ROOT:-$HOME/clevos-hub}"
# shellcheck disable=SC1090
[[ -f $HUB/hub.env ]] && source "$HUB/hub.env"

cmd="${1:-status}"
case "$cmd" in
  start) exec "$HUB/bin/start-hub.sh" ;;
  stop) exec "$HUB/bin/stop-hub.sh" ;;
  apply)
    PY=python3; command -v python3 >/dev/null || PY=python
    exec "$PY" "$HUB/bin/schedule_apply.py" apply
    ;;
  show)
    PY=python3; command -v python3 >/dev/null || PY=python
    exec "$PY" "$HUB/bin/schedule_apply.py" show
    ;;
  status)
    for name in ergo blobd dms house-radio sync-fetch; do
      pidf="$HUB/state/$name.pid"
      if [[ -f $pidf ]] && kill -0 "$(cat "$pidf")" 2>/dev/null; then
        echo "$name running pid=$(cat "$pidf")"
      else
        echo "$name stopped"
      fi
    done
    ;;
  *)
    echo "usage: hubctl.sh {start|stop|status|apply|show}" >&2
    exit 2
    ;;
esac
