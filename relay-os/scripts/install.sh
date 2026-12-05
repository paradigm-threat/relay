#!/usr/bin/env bash
# clevos bootstrap stub. Real packaging lands later.
# Usage: ./install.sh --profile=web|ide|os|gateway|android-desktop|windows-shell

set -euo pipefail

PROFILE="web"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SIBLING="$(cd "$ROOT/.." && pwd)"

usage() {
  cat <<EOF
clevos (CleverTree OS) install stub

Usage: $0 --profile=web|ide|os|gateway|android-desktop|windows-shell

  web             (C) Web fullscreen — preferred; clevos.app / local home tip
  ide             (B) Native tip-host IDE window
  os              (A) Whole OS session + services
  gateway         Relay server — IRC + LAN fleet mesh on by default (Phase 10)
  android-desktop (D) Android desktop/TV shell — documented intent only
  windows-shell   (W) Windows W3 — Edge/Chrome --app= + clevos-tray (forge/SMB)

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
  w|W) PROFILE=windows-shell ;;
esac

echo "==> clevos bootstrap stub  profile=$PROFILE"
echo "    root: $ROOT"
echo

case "$PROFILE" in
  web)
    cat <<EOF
Profile C — clevos web fullscreen (default client-hook shell)

1. Sync + start unified local server:
     $ROOT/scripts/sync-web.sh
     $ROOT/scripts/run-clevos-local.sh

2. Optional: git desktop + shell overlay
     $ROOT/scripts/init-git-desktop.sh
     $ROOT/scripts/ensure-shell-overlay.sh

3. IPFS (default on for desktop host; Profile C Settings toggles localStorage):
     Install Kubo (\`ipfs\`) or set IPFS_BIN — docs/IPFS.md
     Settings → IPFS file service (master / local / remote)

4. Preset remote hook (client-web / kiosk):
     set -a; source $ROOT/templates/clevos-preset-hook.env; set +a
     # RELAY_PUBLIC_PRESET_REMOTE_HOOK → …/hooks/client/get.jsx

5. Install launcher (local override):
     RELAY_WEB_URL=http://127.0.0.1:8090/ $ROOT/scripts/install-web-launcher.sh
     RELAY_WEB_URL=http://127.0.0.1:8090/ gtk-launch clevos-web-fullscreen

6. Production: https://clevos-five.vercel.app/ (clevos.app DNS pending)
   Deploy root: $ROOT/web/
   Shell tip: $ROOT/tips/clevos-home (hooks/client/get.jsx)
   Movies: fan-edits → https://flashbackrepository.org/

Docs: SHELL_HOOK.md · GIT_DESKTOP.md · IPFS.md · INSTALL_EXISTING_UBUNTU.md
EOF
    ;;
  ide)
    cat <<EOF
Profile B — IDE only

  cd $SIBLING
  cargo build -p relay-client-desktop
  # IPFS starts by default; disable with RELAY_DESKTOP_IPFS=0 or --no-ipfs
  relay-client-desktop --repo $ROOT/tips/clevos-home
  # Live CS: $ROOT/scripts/clevos-desktop-watch.sh --repo $ROOT/tips/clevos-home
  # preset hook: hooks/client/get.jsx (clevos-shell)
  set -a; source $ROOT/templates/clevos-preset-hook.env; set +a
EOF
    ;;
  gateway)
    cat <<EOF
Profile gateway — Relay server (SI fleet mesh)

  cd $SIBLING/relay-gateway
  # follow README — e.g. RELAY_HTTP_PORT=8080

Defaults (Phase 10 — see docs/FLEET_MESH.md):
  - IRC on as a first-class server feature
  - LAN auto-mesh: channel mirrors + history
  - AI inference cache shared with peers
  - Extensible mesh services as we add them

IPFS: install Kubo for CID asset serve (docs/IPFS.md); remote share default on in Settings.

Enable local env stub:
  $ROOT/scripts/enable-fleet-mesh.sh

Pair with Profile C for fullscreen UI. Chat: docs/CHAT.md
EOF
    ;;
  os)
    cat <<EOF
Profile A — Whole OS (appliance — docs/IMAGE.md)

Prebuilt: KVM qcow2 / VirtualBox OVA from $ROOT/scripts/image/build-appliance.sh + export-ova.sh.
Netinst / existing Ubuntu 26.04 server (one script, same result as the image):
  sudo $ROOT/scripts/image/clevos-provision.sh --payload <clevos-payload.tar.gz|URL> [--firmware]
  (payload: $ROOT/scripts/image/build-payload.sh; serve: scripts/image/publish.sh --serve)

It installs:
1. Lean session: tty1 autologin → Weston kiosk-shell → Firefox on the local tip host (:8090).
2. Relay server stack: relay-gateway + Ergo IRC mesh on by default (as --profile=gateway).
3. Kubo IPFS (lowpower) + clevos-gitfs; per-clone identity minted on first boot.

Manual steps if you are not using the appliance:
4. Git desktop + GitFS:
     $ROOT/scripts/init-git-desktop.sh
     $ROOT/scripts/ensure-shell-overlay.sh
     $ROOT/scripts/gitfs-mount.sh
5. IPFS/Kubo on PATH (default file service) — docs/IPFS.md
6. Run --profile=web for clevos shell on top.
EOF
    ;;
  android-desktop)
    cat <<EOF
Profile D — Android desktop / TV (intent only)

Mimic Android launcher, app loading, typical Settings, TV leanback —
still under clevos; same tip apps. Not built yet — see VISION.md / PHASES.md.
EOF
    ;;
  windows-shell)
    cat <<EOF
Profile W — Windows W3 (shipped package)

LAN:  \\\\nobiserv.local\\Public\\Relay\\clevos-windows\\latest\\Install-Clevos.ps1
Forge: https://github.com/paradigm-threat/clevos
  irm https://github.com/paradigm-threat/clevos/releases/latest/download/install.ps1 | iex

See: $ROOT/docs/PROFILE_W_WINDOWS_SHELL.md
     $ROOT/docs/DESKTOP_DISTRIBUTION.md
EOF
    ;;
  *)
    echo "Unknown profile: $PROFILE" >&2
    usage
    exit 1
    ;;
esac
