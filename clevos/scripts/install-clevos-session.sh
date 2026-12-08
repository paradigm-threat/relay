#!/usr/bin/env bash
# Optional: register a GDM session that is still Ubuntu GNOME + clevos fullscreen.
# Does NOT replace mutter/cage — bare minimum needs host apps + Exit to Ubuntu.
# Switch: log out → gear → "ClevOS (GNOME)" vs "Ubuntu".
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Ensure launcher + bridge first
"$ROOT/scripts/install-web-launcher.sh"

SHARE="${XDG_DATA_HOME:-$HOME/.local/share}/clevos"
SESSION_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/wayland-sessions"
XSESSION_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/xsessions"
mkdir -p "$SHARE" "$SESSION_DIR" "$XSESSION_DIR"

# Wrapper: start normal GNOME session components aren't reimplemented —
# instead we document that daily switch is open/close clevos on Ubuntu.
# For GDM gear: a session that runs gnome-session then opens clevos is fragile.
# Locked approach: session desktop that execs gnome-session with autostart marker.

cat >"$SHARE/clevos-gnome-session.sh" <<'EOF'
#!/usr/bin/env bash
# Start Ubuntu GNOME, then open clevos fullscreen (host apps + Super still work).
set -euo pipefail
SHARE="${XDG_DATA_HOME:-$HOME/.local/share}/clevos"
export CLEVOS_SESSION=1
# Ensure bridge
if [[ -x "$SHARE/clevos-host-bridge.py" ]]; then
  if ! curl -fsS --max-time 1 "http://127.0.0.1:8765/health" >/dev/null 2>&1; then
    nohup "$SHARE/clevos-host-bridge.py" --port 8765 >>"$SHARE/bridge.log" 2>&1 &
  fi
fi
# Autostart clevos shortly after GNOME is up
(
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if command -v gnome-shell >/dev/null 2>&1; then
      sleep 2
      break
    fi
    sleep 1
  done
  sleep 2
  if [[ -x "$SHARE/clevos-ubuntu-open.sh" ]]; then
    "$SHARE/clevos-ubuntu-open.sh" || true
  fi
) &
# Prefer ubuntu session binary
if command -v gnome-session >/dev/null 2>&1; then
  if [[ -f /usr/share/wayland-sessions/ubuntu.desktop ]] || [[ -f /usr/share/wayland-sessions/ubuntu-wayland.desktop ]]; then
    exec gnome-session --session=ubuntu "$@"
  fi
  exec gnome-session "$@"
fi
echo "gnome-session not found — install ubuntu-desktop or use gtk-launch clevos on Ubuntu" >&2
exit 1
EOF
chmod 755 "$SHARE/clevos-gnome-session.sh"

for dir in "$SESSION_DIR" "$XSESSION_DIR"; do
  cat >"$dir/clevos.desktop" <<EOF
[Desktop Entry]
Name=ClevOS (GNOME)
Comment=Ubuntu GNOME + clevos fullscreen — Device apps via host bridge; Super / Exit returns to desktop
Exec=$SHARE/clevos-gnome-session.sh
TryExec=$SHARE/clevos-gnome-session.sh
Type=Application
DesktopNames=ubuntu:GNOME
EOF
done

echo "Installed GDM session: ClevOS (GNOME)"
echo "  wayland: $SESSION_DIR/clevos.desktop"
echo "  xorg:    $XSESSION_DIR/clevos.desktop"
echo
echo "Switch shells:"
echo "  Daily:   open/close clevos on Ubuntu (Super / Exit to Ubuntu) — preferred"
echo "  Login:   log out → gear → Ubuntu  or  ClevOS (GNOME)"
echo "Cage/Weston kiosk is NOT installed (would block Cursor/Chrome)."
