#!/usr/bin/env bash
# Install clevos hub layout on NobiServ (or a LAN edge).
# Usage: CLEVOS_HUB_ROOT=~/clevos-hub ./install-hub.sh
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CLEVOS_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
HUB="${CLEVOS_HUB_ROOT:-$HOME/clevos-hub}"
SERVER_ID="${CLEVOS_SERVER_ID:-$(hostname -s 2>/dev/null | tr '[:upper:]' '[:lower:]' || echo nobiserv)}"

mkdir -p "$HUB"/{bin,state,repos,tips,logs,home}
cp -f "$SCRIPT_DIR/schedule_apply.py" "$HUB/bin/"
cp -f "$SCRIPT_DIR/house_radio.py" "$HUB/bin/"
cp -f "$SCRIPT_DIR/sync_fetch.py" "$HUB/bin/"
cp -f "$SCRIPT_DIR/hubctl.sh" "$HUB/bin/" 2>/dev/null || true
chmod +x "$HUB/bin/"*.py "$HUB/bin/"*.sh 2>/dev/null || chmod +x "$HUB/bin/"*.py

install_bin() {
  local name=$1
  local src=""
  local arch
  arch="$(uname -m)"
  case "$arch" in
    armv7l|armv6l|arm)
      for c in "$SCRIPT_DIR/dist/linux-armv7/$name" "$HUB/bin/$name"; do
        [[ -x $c ]] && src=$c && break
      done
      ;;
    *)
      for c in "$SCRIPT_DIR/${name#clevos-}/target/release/$name" \
               "$SCRIPT_DIR/blobd/target/release/$name" \
               "$SCRIPT_DIR/dms/target/release/$name" \
               "$SCRIPT_DIR/dist/$(uname -m)-linux/$name" \
               "$HUB/bin/$name"; do
        [[ -x $c ]] && src=$c && break
      done
      ;;
  esac
  if [[ -n $src ]]; then
    if [[ "$(readlink -f "$src" 2>/dev/null || echo "$src")" != "$(readlink -f "$HUB/bin/$name" 2>/dev/null || echo "$HUB/bin/$name")" ]]; then
      cp -f "$src" "$HUB/bin/$name"
    fi
    chmod +x "$HUB/bin/$name"
    echo "$name → $HUB/bin/$name"
  else
    echo "WARN: $name not found — build with build-blobd.sh / build-dms.sh" >&2
  fi
}
install_bin clevos-blobd
install_bin clevos-dms

# Seed clevos-music tip (catalog + optional library-index.jsonl)
MUSIC_TIP="$HUB/tips/clevos-music"
MUSIC_SRC=""
[[ -d /home/ari/dev/relay/clevos-music ]] && MUSIC_SRC=/home/ari/dev/relay/clevos-music
[[ -z $MUSIC_SRC && -d $CLEVOS_ROOT/../clevos-music ]] && MUSIC_SRC="$CLEVOS_ROOT/../clevos-music"
if [[ -n $MUSIC_SRC ]]; then
  mkdir -p "$MUSIC_TIP"
  if [[ ! -f $MUSIC_TIP/mirrors.yaml ]]; then
    rsync -a --exclude .git --exclude '.relay_search.db*' "$MUSIC_SRC/" "$MUSIC_TIP/" || true
    echo "music tip → $MUSIC_TIP"
  fi
  if [[ -f $MUSIC_SRC/library-index.jsonl ]]; then
    cp -f "$MUSIC_SRC/library-index.jsonl" "$MUSIC_TIP/library-index.jsonl"
  elif [[ ! -f $MUSIC_TIP/library-index.jsonl && -f $SCRIPT_DIR/dms/build-library-index.py ]]; then
    python3 "$SCRIPT_DIR/dms/build-library-index.py" "$MUSIC_SRC" || true
    [[ -f $MUSIC_SRC/library-index.jsonl ]] && cp -f "$MUSIC_SRC/library-index.jsonl" "$MUSIC_TIP/"
  fi
fi

# Seed home tip working tree from product tip if empty
if [[ ! -f $HUB/home/hooks/client/schedules/day.md ]]; then
  mkdir -p "$HUB/home/hooks/client"
  if [[ -d $CLEVOS_ROOT/tips/clevos-home/hooks/client ]]; then
    rsync -a --exclude si-cache "$CLEVOS_ROOT/tips/clevos-home/hooks/client/" \
      "$HUB/home/hooks/client/" || cp -a "$CLEVOS_ROOT/tips/clevos-home/hooks/client/." "$HUB/home/hooks/client/"
  fi
  if [[ ! -d $HUB/home/.git ]] && command -v git >/dev/null 2>&1; then
    (cd "$HUB/home" && git init -b main && git add -A && git commit -m "seed home tip" --allow-empty) || true
  fi
fi

# Env file
ENVF="$HUB/hub.env"
if [[ ! -f $ENVF ]]; then
  cat >"$ENVF" <<EOF
# clevos hub — do not commit secrets
export CLEVOS_HUB_ROOT=$HUB
export CLEVOS_HOME_TIP=$HUB/home
export CLEVOS_HUB_STATE=$HUB/state
export CLEVOS_SERVER_ID=$SERVER_ID
export CLEVOS_BLOBD_BIND=\${CLEVOS_BLOBD_BIND:-0.0.0.0:8088}
# After QTS web off, bind :80 (needs root/cap):
# export CLEVOS_BLOBD_BIND=0.0.0.0:80
export CLEVOS_RADIO_RTP=rtp://239.255.77.90:5011
export CLEVOS_IRC_TLS=1
export CLEVOS_SYNC_ORIGIN=pub1
# DLNA (clevos-dms replaces MultimediaConsole/QDMS)
export CLEVOS_DMS_BIND=\${CLEVOS_DMS_BIND:-0.0.0.0:8200}
export CLEVOS_DMS_HOUSE=\${CLEVOS_DMS_HOUSE:-/share/CACHEDEV1_DATA/Public}
export CLEVOS_DMS_MUSIC_TIP=\${CLEVOS_DMS_MUSIC_TIP:-$HUB/tips/clevos-music}
# Optional on-disk music mirror (same layout as mirrors.yaml path:):
# export CLEVOS_DMS_MUSIC_FILES=/share/CACHEDEV1_DATA/Public
# export CLEVOS_IRC_PASSWORD=
# export CLEVOS_GIT_REMOTE=origin
EOF
fi
# Ensure DMS env keys exist on upgrades
grep -q CLEVOS_DMS_BIND "$ENVF" 2>/dev/null || cat >>"$ENVF" <<EOF
export CLEVOS_DMS_BIND=\${CLEVOS_DMS_BIND:-0.0.0.0:8200}
export CLEVOS_DMS_HOUSE=\${CLEVOS_DMS_HOUSE:-/share/CACHEDEV1_DATA/Public}
export CLEVOS_DMS_MUSIC_TIP=\${CLEVOS_DMS_MUSIC_TIP:-$HUB/tips/clevos-music}
EOF

# Wrapper keep script fragment
cat >"$HUB/bin/start-hub.sh" <<'EOF'
#!/bin/sh
HUB="${CLEVOS_HUB_ROOT:-$HOME/clevos-hub}"
# shellcheck disable=SC1090
[ -f "$HUB/hub.env" ] && . "$HUB/hub.env"
export PATH="/usr/local/Python3/bin:/usr/local/bin:${PATH}"
mkdir -p "$HUB/logs" "$HUB/state"

start_one() {
  name=$1; shift
  pidf="$HUB/state/$name.pid"
  if [ -f "$pidf" ] && kill -0 "$(cat "$pidf")" 2>/dev/null; then
    return 0
  fi
  "$@" >>"$HUB/logs/$name.log" 2>&1 &
  echo $! >"$pidf"
  echo "started $name pid $(cat "$pidf")"
}

# Ergo
if [ -x "$HUB/bin/ergo" ] && [ -f "$HUB/state/ergo/ircd.yaml" ]; then
  start_one ergo "$HUB/bin/ergo" run --conf "$HUB/state/ergo/ircd.yaml"
fi

# blob HTTP (gateway-slim)
if [ -x "$HUB/bin/clevos-blobd" ]; then
  ROOT="${CLEVOS_BLOBD_ROOT:-$HUB/home}"
  BIND="${CLEVOS_BLOBD_BIND:-0.0.0.0:8088}"
  start_one blobd "$HUB/bin/clevos-blobd" --root "$ROOT" --bind "$BIND"
fi

# DLNA / UPnP MediaServer (House + Library)
if [ -x "$HUB/bin/clevos-dms" ]; then
  DMS_BIND="${CLEVOS_DMS_BIND:-0.0.0.0:8200}"
  DMS_HOUSE="${CLEVOS_DMS_HOUSE:-/share/CACHEDEV1_DATA/Public}"
  DMS_TIP="${CLEVOS_DMS_MUSIC_TIP:-$HUB/tips/clevos-music}"
  DMS_HOST="${CLEVOS_DMS_HOST:-10.0.0.109}"
  if [ -n "${CLEVOS_DMS_MUSIC_FILES:-}" ]; then
    start_one dms "$HUB/bin/clevos-dms" --bind "$DMS_BIND" --house "$DMS_HOUSE" \
      --music-tip "$DMS_TIP" --host "$DMS_HOST" --music-files "$CLEVOS_DMS_MUSIC_FILES"
  else
    start_one dms "$HUB/bin/clevos-dms" --bind "$DMS_BIND" --house "$DMS_HOUSE" \
      --music-tip "$DMS_TIP" --host "$DMS_HOST"
  fi
fi

# schedule apply — QTS python2.7 has ssl; python3.7 often does not
PY="${PYTHON:-}"
[ -z "$PY" ] && [ -x /usr/local/bin/python2.7 ] && PY=/usr/local/bin/python2.7
[ -z "$PY" ] && [ -x /usr/local/bin/python ] && PY=/usr/local/bin/python
[ -z "$PY" ] && [ -x /usr/local/Python3/bin/python3 ] && PY=/usr/local/Python3/bin/python3
[ -z "$PY" ] && command -v python3 >/dev/null 2>&1 && PY=python3
if [ -n "$PY" ] && [ -f "$HUB/bin/schedule_apply.py" ]; then
  $PY "$HUB/bin/schedule_apply.py" apply >>"$HUB/logs/apply.log" 2>&1 || true
elif [ -x "$HUB/bin/schedule_apply.sh" ]; then
  "$HUB/bin/schedule_apply.sh" apply >>"$HUB/logs/apply.log" 2>&1 || true
fi

if [ -f "$HUB/state/active_plan.json" ]; then
  if [ -x "$HUB/bin/house_radio.sh" ]; then
    start_one house-radio "$HUB/bin/house_radio.sh"
  elif [ -n "$PY" ] && [ -f "$HUB/bin/house_radio.py" ]; then
    start_one house-radio $PY "$HUB/bin/house_radio.py"
  fi
fi
if [ -n "$PY" ] && [ -f "$HUB/bin/sync_fetch.py" ]; then
  start_one sync-fetch $PY "$HUB/bin/sync_fetch.py"
fi
EOF
chmod +x "$HUB/bin/start-hub.sh"

# Ergo conf from template if missing
if [[ ! -f $HUB/state/ergo/ircd.yaml ]] && [[ -f $SCRIPT_DIR/ergo-ircd.yaml.tmpl ]]; then
  mkdir -p "$HUB/state/ergo"
  NAME="$(echo "$SERVER_ID" | tr '[:upper:]' '[:lower:]').clevos.lan"
  sed -e "s|__STATE__|$HUB/state/ergo|g" -e "s|__NAME__|$NAME|g" \
    "$SCRIPT_DIR/ergo-ircd.yaml.tmpl" >"$HUB/state/ergo/ircd.yaml"
  if [[ ! -f $HUB/state/ergo/fullchain.pem ]]; then
    (cd "$HUB/state/ergo" && openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
      -subj "/CN=$NAME" -keyout privkey.pem -out fullchain.pem 2>/dev/null) || true
  fi
fi

cat >"$HUB/bin/stop-hub.sh" <<'EOF'
#!/bin/sh
HUB="${CLEVOS_HUB_ROOT:-$HOME/clevos-hub}"
for name in sync-fetch house-radio dms blobd ergo; do
  pidf="$HUB/state/$name.pid"
  if [ -f "$pidf" ]; then
    kill "$(cat "$pidf")" 2>/dev/null || true
    rm -f "$pidf"
    echo "stopped $name"
  fi
done
EOF
chmod +x "$HUB/bin/stop-hub.sh"
if [[ -f /home/ari/dev/nobiserv/keep_services.sh ]]; then
  cp -f /home/ari/dev/nobiserv/keep_services.sh "$HUB/bin/keep_services.sh"
fi

echo "Hub installed at $HUB"
echo "  source $HUB/hub.env && $HUB/bin/start-hub.sh"
echo "  Ergo: CLEVOS_ERGO_LAN=1 ERGO_HOME=$HUB/bin/ergo-opt $CLEVOS_ROOT/scripts/ergo-local.sh install"
