#!/usr/bin/env bash
# Phase 10 — local Ergo IRCd for the fleet mesh (no sudo). Loopback plaintext :6667 by default.
# Usage: scripts/ergo-local.sh {install|fetch|conf|start|stop|status|register|unit}
#   install   download + verify Ergo release into ~/.local/opt/ergo, write config, initdb
#   fetch     download only; conf = write config + initdb (appliance: fetch at build, conf at first boot)
#   start     run in background (pidfile); `run` = foreground
#   register  create this node's SASL account; writes ~/.config/clevos/irc-mesh.env (0600)
#   unit      install + enable a systemd --user unit (clevos-ergo.service)
# Env: ERGO_VERSION (default latest), CLEVOS_ERGO_LAN=1 adds TLS :6697 on all interfaces (self-signed).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OPT="${ERGO_HOME:-$HOME/.local/opt/ergo}"
STATE="${CLEVOS_ERGO_STATE:-$HOME/.local/state/clevos/ergo}"
CONF="$STATE/ircd.yaml"
PIDFILE="$STATE/ergo.pid"
MESH_ENV="${RELAY_IRC_ENV_FILE:-$HOME/.config/clevos/irc-mesh.env}"
ACCOUNT="${RELAY_IRC_ACCOUNT:-$(hostname -s | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9-\n' '-')}"

ergo_asset() {
  # Map host arch → Ergo release artifact name (NobiServ TS-X41 = armv7l → linux-armv6).
  local m
  m="$(uname -m)"
  case "$m" in
    x86_64|amd64) echo "linux-x86_64" ;;
    aarch64|arm64) echo "linux-arm64" ;;
    armv7l|armv6l|arm) echo "linux-armv6" ;;
    *)
      echo "unsupported arch for Ergo: $m (set ERGO_ASSET=linux-armv6|linux-x86_64|linux-arm64)" >&2
      return 1
      ;;
  esac
}

fetch() {
  [[ -x $OPT/ergo ]] && return
  local tag="${ERGO_VERSION:-}"
  [[ -n $tag ]] || tag="$(curl -fsSL https://api.github.com/repos/ergochat/ergo/releases/latest |
    python3 -c 'import sys,json;print(json.load(sys.stdin)["tag_name"])')"
  local v="${tag#v}" base="https://github.com/ergochat/ergo/releases/download/$tag"
  local asset="${ERGO_ASSET:-$(ergo_asset)}"
  local dir; dir="$(dirname "$OPT")"
  mkdir -p "$dir" && cd "$dir"
  curl -fsSLO "$base/ergo-$v-$asset.tar.gz"
  curl -fsSL "$base/ergo-$v-checksums.txt" | grep "$asset.tar.gz" | sha256sum -c
  tar xzf "ergo-$v-$asset.tar.gz"
  ln -sfn "ergo-$v-$asset" "$OPT"
}

write_conf() {
  mkdir -p "$STATE"
  OPT="$OPT" STATE="$STATE" LAN="${CLEVOS_ERGO_LAN:-0}" NODE="$(hostname -s)" python3 - <<'PY'
import os, yaml
opt, state = os.environ["OPT"], os.environ["STATE"]
c = yaml.safe_load(open(os.path.join(opt, "default.yaml")))
s = c["server"]
s["name"] = f'{os.environ["NODE"].lower()}.clevos.lan'
s["network"] = {"name": "clevos-mesh"} if isinstance(s.get("network"), dict) else s.get("network")
listeners = {"127.0.0.1:6667": None, "[::1]:6667": None}
if os.environ["LAN"] == "1":
    listeners[":6697"] = {"tls": {"cert": f"{state}/fullchain.pem", "key": f"{state}/privkey.pem"},
                          "min-tls-version": 1.2}
s["listeners"] = listeners
s["motd"] = os.path.join(opt, "ergo.motd")
c["languages"]["path"] = os.path.join(opt, "languages")
c["datastore"]["path"] = os.path.join(state, "ircd.db")
c["lock-file"] = os.path.join(state, "ircd.lock")
yaml.safe_dump(c, open(os.path.join(state, "ircd.yaml"), "w"), sort_keys=False)
PY
  if [[ ${CLEVOS_ERGO_LAN:-0} == 1 && ! -f $STATE/fullchain.pem ]]; then
    (cd "$STATE" && openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$(hostname -s).clevos.lan" \
      -keyout privkey.pem -out fullchain.pem 2>/dev/null)
  fi
  [[ -f $STATE/ircd.db ]] || "$OPT/ergo" initdb --conf "$CONF" --quiet
}

running() { [[ -f $PIDFILE ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }
listening() { (exec 3<>/dev/tcp/127.0.0.1/6667) 2>/dev/null; }

start() {
  running && { echo "ergo already running (pid $(cat "$PIDFILE"))"; return; }
  nohup "$OPT/ergo" run --conf "$CONF" >"$STATE/ergo.log" 2>&1 &
  echo $! >"$PIDFILE"
  for _ in $(seq 20); do
    (exec 3<>/dev/tcp/127.0.0.1/6667) 2>/dev/null && { echo "ergo up on 127.0.0.1:6667 (pid $(cat "$PIDFILE"))"; return; }
    sleep 0.25
  done
  echo "ergo failed to listen; see $STATE/ergo.log" >&2
  return 1
}

register() {
  listening || running || start
  if [[ -f $MESH_ENV ]] && grep -q '^RELAY_IRC_PASSWORD=' "$MESH_ENV"; then
    echo "already registered: $MESH_ENV"
    return
  fi
  local pass; pass="$(openssl rand -hex 24)"
  ACCOUNT="$ACCOUNT" PASS="$pass" python3 - <<'PY'
import os, socket, sys
acct, pw = os.environ["ACCOUNT"], os.environ["PASS"]
s = socket.create_connection(("127.0.0.1", 6667), timeout=10)
f = s.makefile("rw", newline="\r\n")
def send(line): f.write(line + "\r\n"); f.flush()
send(f"NICK {acct}"); send(f"USER {acct} 0 * :clevos mesh node")
for line in f:
    line = line.rstrip("\r\n")
    if line.startswith("PING"):
        send("PONG" + line[4:])
    parts = line.split(" ")
    if len(parts) > 1 and parts[1] == "001":
        send(f"PRIVMSG NickServ :REGISTER {pw}")
    if "NickServ" in line and "NOTICE" in line:
        print(line.split(" :", 1)[-1])
        if "account created" in line.lower() or "registered" in line.lower():
            send("QUIT :registered"); sys.exit(0)
        if "already" in line.lower() or "fail" in line.lower() or "error" in line.lower():
            sys.exit(1)
sys.exit(1)
PY
  mkdir -p "$(dirname "$MESH_ENV")"
  umask 077
  { echo "# local Ergo mesh account ($(date -Iseconds)) — do not commit"
    echo "RELAY_IRC_ACCOUNT=$ACCOUNT"
    echo "RELAY_IRC_PASSWORD=$pass"; } >"$MESH_ENV"
  echo "wrote $MESH_ENV (account $ACCOUNT)"
}

unit() {
  local dir="$HOME/.config/systemd/user"
  mkdir -p "$dir"
  cat >"$dir/clevos-ergo.service" <<EOF
[Unit]
Description=clevos local Ergo IRCd (fleet mesh)

[Service]
ExecStart=$OPT/ergo run --conf $CONF
Restart=on-failure

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now clevos-ergo.service
  systemctl --user --no-pager status clevos-ergo.service | head -3
}

case "${1:-}" in
  install) fetch; write_conf; "$OPT/ergo" --version ;;
  fetch) fetch; "$OPT/ergo" --version ;;
  conf) write_conf ;;
  run) exec "$OPT/ergo" run --conf "$CONF" ;;
  start) start ;;
  stop) running && kill "$(cat "$PIDFILE")" && rm -f "$PIDFILE" && echo stopped || echo "not running" ;;
  status) running && echo "running (pid $(cat "$PIDFILE"))" || echo "not running" ;;
  register) register ;;
  unit) unit ;;
  *) sed -n '2,8p' "$0"; echo "Docs: $ROOT/docs/FLEET_MESH.md"; exit 2 ;;
esac
