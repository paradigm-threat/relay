#!/usr/bin/env bash
# Deploy hub bits to NobiServ (ari@10.0.0.109 by default).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
CLEVOS="$(cd "$ROOT/../.." && pwd)"
HOST="${NOBISERV_SSH:-ari@10.0.0.109}"
REMOTE_SRC="${NOBISERV_HUB_SRC:-~/clevos-hub-src}"
REMOTE_HUB="${NOBISERV_HUB_ROOT:-~/clevos-hub}"

echo "==> rsync hub sources → $HOST:$REMOTE_SRC"
rsync -az --delete \
  --exclude blobd/target \
  --exclude 'dist/*.tar.gz' \
  "$ROOT/" "$HOST:$REMOTE_SRC/"

echo "==> rsync armv7 blobd + dms"
mkdir -p "$ROOT/dist/linux-armv7"
rsync -az "$ROOT/dist/linux-armv7/clevos-blobd" "$HOST:$REMOTE_SRC/dist/linux-armv7/clevos-blobd"
if [[ -f "$ROOT/dist/linux-armv7/clevos-dms" ]]; then
  rsync -az "$ROOT/dist/linux-armv7/clevos-dms" "$HOST:$REMOTE_SRC/dist/linux-armv7/clevos-dms"
fi

echo "==> rsync ergo-local + fleet seed"
rsync -az "$CLEVOS/scripts/ergo-local.sh" "$HOST:$REMOTE_SRC/ergo-local.sh"
rsync -az "$CLEVOS/tips/clevos-home/hooks/client/fleet/" "$HOST:$REMOTE_SRC/seed-fleet/"
rsync -az "$CLEVOS/tips/clevos-home/hooks/client/schedules/" "$HOST:$REMOTE_SRC/seed-schedules/"

echo "==> remote install"
ssh "$HOST" "bash -s" <<EOF
set -e
export PATH="/usr/local/Python3/bin:/usr/local/bin:\$PATH"
cd $REMOTE_SRC
chmod +x *.sh *.py 2>/dev/null || true
chmod +x dist/linux-armv7/clevos-blobd 2>/dev/null || true
CLEVOS_HUB_ROOT=$REMOTE_HUB CLEVOS_SERVER_ID=nobiserv ./install-hub.sh
# Seed fleet/day if missing
mkdir -p $REMOTE_HUB/home/hooks/client/fleet $REMOTE_HUB/home/hooks/client/schedules
cp -n seed-fleet/* $REMOTE_HUB/home/hooks/client/fleet/ 2>/dev/null || cp seed-fleet/* $REMOTE_HUB/home/hooks/client/fleet/
cp -n seed-schedules/* $REMOTE_HUB/home/hooks/client/schedules/ 2>/dev/null || cp seed-schedules/* $REMOTE_HUB/home/hooks/client/schedules/
cp -f schedule_apply.sh house_radio.sh write-ergo-conf.sh $REMOTE_HUB/bin/ 2>/dev/null || true
chmod +x $REMOTE_HUB/bin/* 2>/dev/null || true
# QTS: python2.7 has ssl; python3.7 often does not
grep -q '/usr/local/bin' $REMOTE_HUB/hub.env 2>/dev/null || \
  echo 'export PATH="/usr/local/bin:/usr/local/Python3/bin:\$PATH"' >> $REMOTE_HUB/hub.env
if ! grep -q '^export PYTHON=' $REMOTE_HUB/hub.env 2>/dev/null; then
  echo 'export PYTHON=/usr/local/bin/python2.7' >> $REMOTE_HUB/hub.env
else
  sed -i 's|^export PYTHON=.*|export PYTHON=/usr/local/bin/python2.7|' $REMOTE_HUB/hub.env
fi
# User process cannot bind :80 without caps — default 8088; root keep_services may raise to :80
grep -q '^export CLEVOS_BLOBD_BIND=' $REMOTE_HUB/hub.env 2>/dev/null || \
  echo 'export CLEVOS_BLOBD_BIND=0.0.0.0:8088' >> $REMOTE_HUB/hub.env
echo "hub at $REMOTE_HUB"
EOF

echo "==> Ergo armv6 (fetch if missing)"
ssh "$HOST" "bash -s" <<EOF
set -e
export PATH="/usr/local/Python3/bin:/usr/local/bin:\$PATH"
HUB=$REMOTE_HUB
# PyYAML may be missing — ergo conf writer needs it; fall back to prewritten conf
if [ ! -x "\$HUB/bin/ergo" ]; then
  export ERGO_HOME=\$HUB/bin/ergo-opt
  export CLEVOS_ERGO_STATE=\$HUB/state/ergo
  export CLEVOS_ERGO_LAN=1
  export ERGO_ASSET=linux-armv6
  mkdir -p \$ERGO_HOME \$CLEVOS_ERGO_STATE
  # fetch only via ergo-local if python+yaml available; else manual curl
  if $REMOTE_SRC/ergo-local.sh fetch 2>/dev/null; then
    cp -f \$ERGO_HOME/ergo \$HUB/bin/ergo
  else
    tag=\$(curl -fsSL https://api.github.com/repos/ergochat/ergo/releases/latest | /usr/local/Python3/bin/python3 -c 'import sys,json;print(json.load(sys.stdin)["tag_name"])')
    v=\${tag#v}
    cd /tmp
    curl -fsSLO "https://github.com/ergochat/ergo/releases/download/\$tag/ergo-\$v-linux-armv6.tar.gz"
    tar xzf "ergo-\$v-linux-armv6.tar.gz"
    mkdir -p \$HUB/bin/ergo-opt
    cp -a ergo-\$v-linux-armv6/* \$HUB/bin/ergo-opt/
    ln -sfn ergo-\$v-linux-armv6 \$HUB/bin/ergo-opt-link 2>/dev/null || true
    cp -f \$HUB/bin/ergo-opt/ergo \$HUB/bin/ergo
    chmod +x \$HUB/bin/ergo
  fi
fi
\$HUB/bin/ergo --version || true
EOF

echo "==> init ergo db + start hub"
ssh "$HOST" "bash -s" <<EOF
set -e
export PATH="/usr/local/bin:/usr/local/Python3/bin:\$PATH"
HUB=$REMOTE_HUB
. "\$HUB/hub.env"
\$HUB/bin/stop-hub.sh 2>/dev/null || true
# Ergo conf from package default.yaml
chmod +x \$HUB/bin/write-ergo-conf.sh
ERGO_HOME=\$HUB/bin/ergo-opt CLEVOS_HUB_ROOT=\$HUB PYTHON=/usr/local/bin/python2.7 \
  \$HUB/bin/write-ergo-conf.sh
\$HUB/bin/start-hub.sh
sleep 2
for name in ergo blobd house-radio sync-fetch; do
  pidf=\$HUB/state/\$name.pid
  if [ -f \$pidf ] && kill -0 \$(cat \$pidf) 2>/dev/null; then echo OK \$name pid=\$(cat \$pidf); else echo DOWN \$name; tail -5 \$HUB/logs/\$name.log 2>/dev/null; fi
done
BIND=\${CLEVOS_BLOBD_BIND:-0.0.0.0:8088}
PORT=\$(echo "\$BIND" | sed 's/.*://')
curl -fsS -o /tmp/day.md -w "blobd day.md HTTP %{http_code}\n" \
  "http://127.0.0.1:\${PORT}/hooks/client/schedules/day.md" || echo "blobd not answering"
grep -c somafm /tmp/day.md 2>/dev/null || true
netstat -tln 2>/dev/null | grep -E ":6697 |:8088 |:80 |:6667 " || true
cat /proc/meminfo | grep MemAvailable
ps w | grep -E 'ergo|blobd|house_radio|sync_fetch|ffmpeg' | grep -v grep || true
EOF

echo "Done. Root: sudo cp qts-web-off.sh /etc/config/ && refresh keep_services.sh"
