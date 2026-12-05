#!/usr/bin/env bash
# clevos bootstrap stub. Real packaging lands later.
# Usage: ./install.sh --profile=web|ide|os|gateway|android-desktop

set -euo pipefail

PROFILE="web"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SIBLING="$(cd "$ROOT/.." && pwd)"

usage() {
  cat <<EOF
clevos (CleverScript OS) install stub

Usage: $0 --profile=web|ide|os|gateway|android-desktop

  web             (C) Web fullscreen — preferred; clevos.app / local home tip
  ide             (B) Native tip-host IDE window
  os              (A) Whole OS session + services
  gateway         Local gateway service only
  android-desktop (D) Android desktop/TV shell — documented intent only

EOF
}

for arg in "$@"; do
  case "$arg" in
    --profile=*) PROFILE="${arg#*=}" ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown arg: $arg" >&2; usage; exit 1 ;;
  esac
done

case "$PROFILE" in
  c|C) PROFILE=web ;;
  b|B) PROFILE=ide ;;
  a|A) PROFILE=os ;;
  d|D) PROFILE=android-desktop ;;
esac

echo "==> clevos bootstrap stub  profile=$PROFILE"
echo "    root: $ROOT"
echo

case "$PROFILE" in
  web)
    cat <<EOF
Profile C — clevos web fullscreen

1. Start unified local server (home + /notepad/):
     $ROOT/scripts/run-clevos-local.sh

2. Install launcher (local override):
     RELAY_WEB_URL=http://127.0.0.1:8090/ $ROOT/scripts/install-web-launcher.sh
     RELAY_WEB_URL=http://127.0.0.1:8090/ gtk-launch clevos-web-fullscreen

3. Production: https://clevos.app/ (after Vercel + DNS)
   Deploy root: $ROOT/web/
   Tips: $ROOT/tips/clevos-home  |  $ROOT/tips/clevos-notepad
   Movies: fan-edits → https://flashbackrepository.org/

Docs: $ROOT/docs/INSTALL_EXISTING_UBUNTU.md
EOF
    ;;
  ide)
    cat <<EOF
Profile B — IDE only

  cd $SIBLING
  cargo build -p relay-client-desktop
  # relay-client-desktop --repo $ROOT/tips/clevos-home
EOF
    ;;
  gateway)
    cat <<EOF
Profile gateway

  cd $SIBLING/relay-gateway
  # follow README — e.g. RELAY_HTTP_PORT=8080

Pair with Profile C for fullscreen UI.
EOF
    ;;
  os)
    cat <<EOF
Profile A — Whole OS

1. Ubuntu netinst (see docs/VIRTUALBOX.md).
2. Lean session (COSMIC or niri/labwc+waybar).
3. Run --profile=web for clevos home on top.
EOF
    ;;
  android-desktop)
    cat <<EOF
Profile D — Android desktop / TV (intent only)

Mimic Android launcher, app loading, typical Settings, TV leanback —
still under clevos; same tip apps. Not built yet — see VISION.md / PHASES.md.
EOF
    ;;
  *)
    echo "Unknown profile: $PROFILE" >&2
    usage
    exit 1
    ;;
esac
