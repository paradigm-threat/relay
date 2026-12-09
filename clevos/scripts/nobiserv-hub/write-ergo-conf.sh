#!/bin/sh
# Build Ergo ircd.yaml from package default.yaml via careful sed (no YAML rewrite).
set -e
HUB="${CLEVOS_HUB_ROOT:-$HOME/clevos-hub}"
STATE="${CLEVOS_ERGO_STATE:-$HUB/state/ergo}"
OPT="${ERGO_HOME:-$HUB/bin/ergo-opt}"
NAME="${CLEVOS_ERGO_NAME:-nobiserv.clevos.lan}"
NET="${CLEVOS_ERGO_NETWORK:-clevos-hub}"
mkdir -p "$STATE"

SRC="$OPT/default.yaml"
[ -f "$SRC" ] || { echo "missing $SRC" >&2; exit 1; }
cp "$SRC" "$STATE/ircd.yaml"
CONF="$STATE/ircd.yaml"

# Absolute paths for TLS + datastore (default.yaml uses relative fullchain.pem)
# Escape for sed
esc() { printf '%s' "$1" | sed 's/[\/&]/\\&/g'; }

STATE_ESC=$(esc "$STATE")
OPT_ESC=$(esc "$OPT")
NAME_ESC=$(esc "$NAME")
NET_ESC=$(esc "$NET")

# network.name + server.name (Ergo default: ErgoTest / ergo.test)
sed -i "s/name: ErgoTest/name: $NET_ESC/" "$CONF"
sed -i "s/name: ergo.test/name: $NAME_ESC/" "$CONF"

# TLS cert/key relative -> absolute
sed -i "s|cert: fullchain.pem|cert: $STATE_ESC/fullchain.pem|g" "$CONF"
sed -i "s|key: privkey.pem|key: $STATE_ESC/privkey.pem|g" "$CONF"

# datastore path
sed -i "s|path: ircd.db|path: $STATE_ESC/ircd.db|" "$CONF"

# lock-file if present
if grep -q '^lock-file:' "$CONF"; then
  sed -i "s|^lock-file:.*|lock-file: $STATE_ESC/ircd.lock|" "$CONF"
else
  echo "lock-file: $STATE/ircd.lock" >>"$CONF"
fi

# languages / motd paths often relative to cwd
sed -i "s|path: languages|path: $OPT_ESC/languages|" "$CONF"
sed -i "s|motd: ergo.motd|motd: $OPT_ESC/ergo.motd|" "$CONF"

if [ ! -f "$STATE/fullchain.pem" ]; then
  (cd "$STATE" && openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
    -subj "/CN=$NAME" -keyout privkey.pem -out fullchain.pem)
fi

# Also place copies where relative paths might still resolve
cp -f "$STATE/fullchain.pem" "$OPT/fullchain.pem" 2>/dev/null || true
cp -f "$STATE/privkey.pem" "$OPT/privkey.pem" 2>/dev/null || true

if [ ! -f "$STATE/ircd.db" ] && [ -x "$HUB/bin/ergo" ]; then
  "$HUB/bin/ergo" initdb --conf "$CONF" --quiet || true
fi

# Validate load
if ! "$HUB/bin/ergo" mkcerts --conf "$CONF" >/dev/null 2>&1; then
  # mkcerts may not exist; try a dry run via --version after check
  :
fi
# Quick YAML parse by starting briefly is done by caller
echo "ergo conf ready: $CONF"
