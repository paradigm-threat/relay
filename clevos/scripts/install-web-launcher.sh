#!/usr/bin/env bash
# Install Profile-C clevos desktop launcher + host bridge (no Ubuntu reinstall).
# GNOME stays underneath — Exit to Ubuntu / Super / Alt+F4 returns to desktop.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
SHARE="${XDG_DATA_HOME:-$HOME/.local/share}/clevos"
BIN="${XDG_BIN_HOME:-$HOME/.local/bin}"
SYSTEMD_USER="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
AUTOSTART="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"

mkdir -p "$DEST" "$SHARE" "$BIN" "$SYSTEMD_USER"

install -m 755 "$ROOT/scripts/clevos-ubuntu-open.sh" "$SHARE/clevos-ubuntu-open.sh"
install -m 755 "$ROOT/scripts/clevos-host-bridge.py" "$SHARE/clevos-host-bridge.py"
ln -sfn "$SHARE/clevos-ubuntu-open.sh" "$BIN/clevos-ubuntu-open"
ln -sfn "$SHARE/clevos-host-bridge.py" "$BIN/clevos-host-bridge"

# OS integration: the launcher opens clevos in app mode (host bridge + Exit).
# A plain browser tab on clevos.app never gets this; CLEVOS_HOST_MODE=0 opts out.
printf 'CLEVOS_HOST_MODE=%s\n' "${CLEVOS_HOST_MODE:-1}" >"$SHARE/clevos.env"

# Desktop entry with resolved Exec (some DEs dislike env in TryExec path)
cat >"$DEST/clevos-web-fullscreen.desktop" <<EOF
[Desktop Entry]
Name=clevos
Comment=CleverTree OS — fullscreen shell on Ubuntu (GNOME stays underneath)
Exec=$SHARE/clevos-ubuntu-open.sh
Terminal=false
Type=Application
Categories=Network;System;Utility;
Keywords=clevos;relay;cleverscript;shell;
StartupNotify=true
EOF
# Alias name for dock search
cp "$DEST/clevos-web-fullscreen.desktop" "$DEST/clevos.desktop"
rm -f "$DEST/relay-web-fullscreen.desktop"
update-desktop-database "$DEST" 2>/dev/null || true

# User systemd unit for bridge
sed "s|%h|$HOME|g" "$ROOT/scripts/clevos-host-bridge.service" >"$SYSTEMD_USER/clevos-host-bridge.service"
# Fix ExecStart to absolute path (sed %h already done; ensure py path)
cat >"$SYSTEMD_USER/clevos-host-bridge.service" <<EOF
[Unit]
Description=clevos host bridge (list/launch Ubuntu apps for Profile C)
After=graphical-session.target

[Service]
Type=simple
ExecStart=$SHARE/clevos-host-bridge.py --port 8765
Restart=on-failure
RestartSec=2
Environment=CLEVOS_BRIDGE_PORT=8765

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload 2>/dev/null || true
systemctl --user enable --now clevos-host-bridge.service 2>/dev/null || {
  echo "warn: systemctl --user unavailable; bridge starts with clevos-ubuntu-open.sh" >&2
  # Fallback: start once
  if ! curl -fsS --max-time 1 "http://127.0.0.1:8765/health" >/dev/null 2>&1; then
    nohup "$SHARE/clevos-host-bridge.py" --port 8765 >>"$SHARE/bridge.log" 2>&1 &
    echo $! >"$SHARE/bridge.pid"
  fi
}

if [[ "${CLEVOS_AUTOSTART:-0}" == "1" ]]; then
  mkdir -p "$AUTOSTART"
  cp "$DEST/clevos.desktop" "$AUTOSTART/clevos.desktop"
  echo "Autostart installed: $AUTOSTART/clevos.desktop (CLEVOS_AUTOSTART=1)"
fi

echo "Installed:"
echo "  Launcher: $DEST/clevos.desktop (also clevos-web-fullscreen.desktop)"
echo "  Open:     $BIN/clevos-ubuntu-open → $SHARE/clevos-ubuntu-open.sh"
echo "  Bridge:   http://127.0.0.1:8765 (Device apps list/launch)"
echo "Default URL: https://clevos.app/"
echo "Local:       RELAY_WEB_URL=http://127.0.0.1:8090/ clevos-ubuntu-open"
echo "Windowed:    CLEVOS_FULLSCREEN=0 clevos-ubuntu-open"
echo "Exit:        Settings → Exit to Ubuntu · Super · Alt+F4 · close window"
echo
echo "Launch: gtk-launch clevos   or   clevos-ubuntu-open"
echo "Local serve: $ROOT/scripts/run-clevos-local.sh"
echo "Optional GNOME session wrapper: $ROOT/scripts/install-clevos-session.sh"

# Portable user home tip (hooks/desktop/folders)
if [[ -x "$ROOT/scripts/ensure-user-home-repo.sh" ]]; then
  "$ROOT/scripts/ensure-user-home-repo.sh" || true
fi
