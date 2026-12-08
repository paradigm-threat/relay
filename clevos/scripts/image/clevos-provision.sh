#!/usr/bin/env bash
# Phase 9 — turn a stock Ubuntu 26.04 install into the lean clevos appliance (Profile A).
# Same script for every path: image build (cloud image + cloud-init), netinst / server ISO,
# or an existing Ubuntu box. Run as root.
#
#   clevos-provision.sh --payload DIR|FILE.tar.gz|URL [--url KIOSK_URL] [--no-kiosk] [--no-ipfs]
#                       [--firmware] [--seal]
#
#   --payload   clevos payload from scripts/image/build-payload.sh (binaries + scripts + web/)
#   --url       kiosk start page (default: local tip host http://127.0.0.1:8090/)
#   --no-kiosk  server/gateway only: no cage + Firefox session
#   --no-ipfs   skip Kubo (IPFS default-on otherwise)
#   --firmware  install linux-firmware (real laptops; not needed for VMs)
#   --seal      image build only: wipe machine identity so every clone gets its own on first boot
#
# Result: user `clevos` (password `clevos`, change it), tty1 autologin → cage → Firefox kiosk,
# and Relay server services on by default: clevos-web (:8090), clevos-ergo (IRC :6667 loopback +
# TLS :6697 LAN), relay-gateway (0.0.0.0:8088 for SI/MCP LAN peers + IRC mesh), clevos-ipfs
# (Kubo, lowpower). Gateway bind is all-interfaces for host-only/mesh; drop-in to loopback if needed.
set -euo pipefail

PAYLOAD=""
URL="http://127.0.0.1:8090/"
KIOSK=1
IPFS=1
FIRMWARE=0
SEAL=0
while (($#)); do
  case "$1" in
    --payload) PAYLOAD="$2"; shift ;;
    --url) URL="$2"; shift ;;
    --no-kiosk) KIOSK=0 ;;
    --no-ipfs) IPFS=0 ;;
    --firmware) FIRMWARE=1 ;;
    --seal) SEAL=1 ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done

[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
[[ -n $PAYLOAD ]] || { echo "--payload is required" >&2; exit 2; }
. /etc/os-release
[[ $ID == ubuntu ]] || echo "warning: tested on Ubuntu 26.04, this is $PRETTY_NAME" >&2

OPT=/opt/clevos
STATE=/var/lib/clevos
ETC=/etc/clevos
USER_NAME=clevos
export DEBIAN_FRONTEND=noninteractive HOME="${HOME:-/root}"
step() { printf '\n==> %s\n' "$*"; }
trap 'echo "clevos-provision: failed (line $LINENO): $BASH_COMMAND" >&2' ERR

step "payload: $PAYLOAD"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
case "$PAYLOAD" in
  http://*|https://*) curl -fsSL "$PAYLOAD" -o "$WORK/payload.tar.gz"; PAYLOAD="$WORK/payload.tar.gz" ;;
esac
if [[ -f $PAYLOAD ]]; then
  tar xzf "$PAYLOAD" -C "$WORK"
  PAYLOAD="$WORK/clevos-payload"
fi
[[ -x $PAYLOAD/bin/relay-gateway ]] || { echo "not a clevos payload: $PAYLOAD" >&2; exit 1; }

step "apt: lean base"
apt-get update -q
have_pkg() { apt-cache show "$1" >/dev/null 2>&1; }
PKGS=(ca-certificates curl git openssh-server python3 python3-yaml fuse3 openssl)
# linux-image-virtual = generic kernel without the ~1 GiB linux-firmware set (linux-image-extra-virtual
# would pull it back in via linux-image-generic); modules-extra for the running kernel adds the rest of DRM.
if (( FIRMWARE )); then
  PKGS+=(linux-generic)
else
  PKGS+=(linux-image-virtual "linux-modules-extra-$(uname -r)")
fi
(( KIOSK )) && PKGS+=(weston fonts-dejavu-core fonts-noto-color-emoji libgl1-mesa-dri mesa-libgallium)
mapfile -t PKGS < <(for p in "${PKGS[@]}"; do have_pkg "$p" && echo "$p" || echo "skip (not in archive): $p" >&2; done)
apt-get install -y -q --no-install-recommends "${PKGS[@]}"

# Minimal cloud images boot linux-kvm (no DRM for VirtualBox/real GPUs); the appliance runs -generic.
mapfile -t KVM_KERNELS < <(dpkg-query -W -f '${Package}\n' 'linux-image-*kvm*' 'linux-kvm' 2>/dev/null || true)
if ((${#KVM_KERNELS[@]})); then
  echo 'linux-base linux-base/removing-running-kernel boolean false' | debconf-set-selections
  apt-get purge -y -q "${KVM_KERNELS[@]}" || true
fi

# Minimal cloud images ship no initramfs and boot root off built-in virtio-blk; VirtualBox SATA/AHCI
# and real laptops need one. initramfs-tools defaults to MODULES=most (generic, not host-only).
step "boot: always use the initramfs"
apt-get install -y -q --no-install-recommends initramfs-tools
rm -f /etc/default/grub.d/40-force-partuuid.cfg
for k in /boot/vmlinuz-*; do
  v="${k#/boot/vmlinuz-}"
  [[ -f /boot/initrd.img-$v ]] || update-initramfs -c -k "$v"
done
command -v update-grub >/dev/null && update-grub

if (( KIOSK )); then
  step "apt: Firefox (Mozilla deb, not snap)"
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://packages.mozilla.org/apt/repo-signing-key.gpg -o /etc/apt/keyrings/packages.mozilla.org.asc
  echo "deb [signed-by=/etc/apt/keyrings/packages.mozilla.org.asc] https://packages.mozilla.org/apt mozilla main" \
    > /etc/apt/sources.list.d/mozilla.list
  printf 'Package: *\nPin: origin packages.mozilla.org\nPin-Priority: 1000\n' > /etc/apt/preferences.d/mozilla
  apt-get update -q
  apt-get install -y -q --no-install-recommends firefox
fi

step "user $USER_NAME"
if ! id "$USER_NAME" >/dev/null 2>&1; then
  useradd -m -s /bin/bash "$USER_NAME"
  echo "$USER_NAME:clevos" | chpasswd
fi
usermod -aG sudo,adm,video,render,input "$USER_NAME"

step "install payload → $OPT"
rm -rf "$OPT.new"
mkdir -p "$OPT.new"
cp -a "$PAYLOAD/." "$OPT.new/"
[[ -d $OPT/ergo ]] && cp -a "$OPT"/ergo* "$OPT.new/" 2>/dev/null || true
rm -rf "$OPT.old"
[[ -d $OPT ]] && mv "$OPT" "$OPT.old"
mv "$OPT.new" "$OPT"
rm -rf "$OPT.old"
install -m 0755 "$OPT"/bin/* /usr/local/bin/
mkdir -p "$STATE/repos" "$ETC"
chown -R "$USER_NAME:$USER_NAME" "$STATE"

step "Ergo IRCd (fleet mesh hub)"
ERGO_HOME="$OPT/ergo" "$OPT/scripts/ergo-local.sh" fetch

if (( IPFS )); then
  step "Kubo (IPFS)"
  if ! command -v ipfs >/dev/null; then
    KUBO="${KUBO_VERSION:-$(curl -fsSL -m 30 -o /dev/null -w '%{url_effective}' https://github.com/ipfs/kubo/releases/latest)}"
    KUBO="${KUBO##*/}"
    BASE="https://github.com/ipfs/kubo/releases/download/$KUBO/kubo_${KUBO}_linux-amd64.tar.gz"
    curl -fsSL -m 600 "$BASE" -o "$WORK/kubo.tgz"
    curl -fsSL -m 30 "$BASE.sha512" -o "$WORK/kubo.sha512"
    [[ "$(sha512sum "$WORK/kubo.tgz" | cut -d' ' -f1)" == "$(cut -d' ' -f1 "$WORK/kubo.sha512")" ]]
    tar xzf "$WORK/kubo.tgz" -C "$WORK"
    install -m 0755 "$WORK/kubo/ipfs" /usr/local/bin/ipfs
  fi
  ipfs version
fi

step "config $ETC"
RELAY_ENV_FILE="$ETC/relay.env" "$OPT/scripts/enable-fleet-mesh.sh" >/dev/null
cat > "$ETC/kiosk.env" <<EOF
# Kiosk start page; local tip host by default (works offline). Production: https://clevos-five.vercel.app/
CLEVOS_URL=$URL
EOF
cat > "$ETC/appliance.env" <<EOF
CLEVOS_KIOSK=$KIOSK
CLEVOS_IPFS=$IPFS
CLEVOS_ERGO_LAN=1
CLEVOS_VERSION=$(cat "$OPT/VERSION" 2>/dev/null || echo unknown)
EOF
# Cloud-image netplan often matches only the build-time (KVM) MAC as enp0s2 — VirtualBox
# NIC names (enp0s3 NAT, enp0s8 host-only, …) stay DOWN with no address. DHCP all en*.
step "netplan DHCP for all ethernet (VB host-only / multi-NIC)"
install -d -m 0755 /etc/netplan
cat > /etc/netplan/99-clevos-dhcp.yaml <<'EOF'
network:
  version: 2
  ethernets:
    clevos-en:
      match:
        name: "en*"
      dhcp4: true
EOF
chmod 600 /etc/netplan/99-clevos-dhcp.yaml
command -v netplan >/dev/null && netplan generate || true

step "systemd units"
install -m 0644 "$OPT"/image/systemd/*.service /etc/systemd/system/
systemctl daemon-reload
UNITS=(clevos-firstboot clevos-web clevos-ergo clevos-mesh-register relay-gateway)
(( IPFS )) && UNITS+=(clevos-ipfs)
systemctl enable "${UNITS[@]/%/.service}"

if (( KIOSK )); then
  step "kiosk session (tty1 autologin → Weston kiosk-shell → Firefox)"
  mkdir -p /etc/systemd/system/getty@tty1.service.d /etc/firefox/policies
  cat > /etc/systemd/system/getty@tty1.service.d/clevos-autologin.conf <<EOF
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin $USER_NAME --noclear %I \$TERM
EOF
  install -m 0644 "$OPT/image/firefox-policies.json" /etc/firefox/policies/policies.json
  install -m 0755 "$OPT/image/clevos-kiosk" /usr/local/bin/clevos-kiosk
  PROFILE_D="/home/$USER_NAME/.bash_profile"
  cat > "$PROFILE_D" <<'EOF'
# clevos (written by clevos-provision.sh): tty1 autologin starts the kiosk,
# falling back to this shell when it is disabled or crash-loops.
[ -f ~/.profile ] && . ~/.profile
if [ "$(tty)" = /dev/tty1 ] && [ -z "${WAYLAND_DISPLAY:-}" ]; then /usr/local/bin/clevos-kiosk; fi
EOF
  chown "$USER_NAME:$USER_NAME" "$PROFILE_D"
  systemctl set-default multi-user.target
fi

if (( SEAL )); then
  step "seal (per-clone identity on first boot)"
  systemctl stop clevos-ipfs relay-gateway clevos-mesh-register clevos-ergo clevos-web 2>/dev/null || true
  rm -rf "$STATE/.firstboot-done" "$STATE/ergo" "$STATE/ipfs" "$STATE/irc-mesh.env"
  rm -f /etc/ssh/ssh_host_*
  echo clevos > /etc/hostname
  sed -i '/^127\.0\.1\.1/d' /etc/hosts
  echo '127.0.1.1 clevos' >> /etc/hosts
  apt-get clean
  rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*
  journalctl --rotate >/dev/null 2>&1 && journalctl --vacuum-time=1s >/dev/null 2>&1 || true
  command -v cloud-init >/dev/null && cloud-init clean --logs || true
  truncate -s 0 /etc/machine-id
  rm -f /var/lib/dbus/machine-id
  fstrim -av || true
else
  step "first boot now"
  systemctl start clevos-firstboot clevos-web clevos-ergo clevos-mesh-register relay-gateway
  (( IPFS )) && systemctl start clevos-ipfs
fi

step "done — clevos $(cat "$OPT/VERSION" 2>/dev/null || true)"
echo "Reboot to enter the kiosk. Services: systemctl status 'clevos-*' relay-gateway"
