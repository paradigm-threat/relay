#!/usr/bin/env bash
# One-time host setup for clevos VM smoke tests: KVM/libvirt (default) + optional VirtualBox.
# Usage: scripts/vm/setup-host.sh [--with-virtualbox]   (re-execs itself with sudo)
set -euo pipefail

WITH_VBOX=0
for a in "$@"; do
  case "$a" in
    --with-virtualbox) WITH_VBOX=1 ;;
    -h|--help) sed -n '2,3p' "$0"; exit 0 ;;
    *) echo "unknown arg: $a" >&2; exit 2 ;;
  esac
done

[[ $EUID -eq 0 ]] || exec sudo -- "$0" "$@"
TARGET_USER="${SUDO_USER:-root}"
export DEBIAN_FRONTEND=noninteractive

# qemu-kvm is a virtual package on 26.04 (no candidate) — name qemu-system-x86 directly.
PKGS=(qemu-system-x86 qemu-utils libvirt-daemon-system libvirt-clients virtinst
      virt-manager virt-viewer ovmf swtpm cpu-checker acl)
if (( WITH_VBOX )); then
  PKGS+=(virtualbox virtualbox-dkms virtualbox-qt "linux-headers-$(uname -r)")
fi

apt-get update
apt-get install -y "${PKGS[@]}"

GROUPS_TO_ADD=libvirt,kvm
(( WITH_VBOX )) && GROUPS_TO_ADD+=,vboxusers
[[ $TARGET_USER != root ]] && usermod -aG "$GROUPS_TO_ADD" "$TARGET_USER"

systemctl enable --now libvirtd.service 2>/dev/null || systemctl enable --now virtqemud.socket
virsh -c qemu:///system net-autostart default >/dev/null
virsh -c qemu:///system net-start default >/dev/null 2>&1 || true

if (( WITH_VBOX )); then
  modprobe vboxdrv
fi

echo
echo "== versions =="
qemu-system-x86_64 --version | head -1
virsh -c qemu:///system version
kvm-ok || true
(( WITH_VBOX )) && echo "VirtualBox $(VBoxManage --version)"
echo
echo "Added $TARGET_USER to: $GROUPS_TO_ADD — log out/in (or: newgrp libvirt) before using virt-manager without sudo."
echo "Next: scripts/vm/create-smoke-vm.sh"
