#!/usr/bin/env bash
# Copy the (shut off) libvirt smoke VM into a VirtualBox VM so it shows up in the VirtualBox GUI.
# Usage: scripts/vm/import-to-virtualbox.sh [--name clevos-smoke] [--vb-name clevos-smoke-vb]
# No sudo: the disk is streamed through libvirt (`virsh vol-download`), then converted to VDI.
# Never run the KVM and VirtualBox copies at the same time.
set -euo pipefail

NAME=clevos-smoke
VB=""
RAM_MB="${CLEVOS_VM_RAM_MB:-6144}"
CPUS="${CLEVOS_VM_CPUS:-4}"
while (($#)); do
  case "$1" in
    --name) NAME="$2"; shift ;;
    --vb-name) VB="$2"; shift ;;
    -h|--help) sed -n '2,5p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done
VB="${VB:-$NAME-vb}"

lv() {
  if id -nG | grep -qw libvirt; then
    virsh -c qemu:///system "$@"
  else
    sg libvirt -c "virsh -c qemu:///system $(printf '%q ' "$@")"
  fi
}

[[ "$(lv domstate "$NAME")" == "shut off" ]] || {
  echo "$NAME is running — shut it down first: virsh -c qemu:///system shutdown $NAME" >&2
  exit 1
}
if VBoxManage showvminfo "$VB" >/dev/null 2>&1; then
  echo "VirtualBox VM $VB already exists (remove: VBoxManage unregistervm $VB --delete)" >&2
  exit 1
fi

FOLDER="$(VBoxManage list systemproperties | sed -n 's/^Default machine folder: *//p')"
DIR="${FOLDER:-$HOME/VirtualBox VMs}/$VB"
mkdir -p "$DIR"
TMP="$(mktemp -d "$DIR/.import.XXXX")"
trap 'rm -rf "$TMP"' EXIT

echo "==> streaming $NAME.qcow2 from libvirt"
lv vol-download --sparse --pool default "$NAME.qcow2" "$TMP/disk.qcow2"
echo "==> converting to VDI"
qemu-img convert -p -O vdi "$TMP/disk.qcow2" "$DIR/$VB.vdi"

echo "==> registering $VB"
VBoxManage createvm --name "$VB" --ostype Ubuntu_64 --basefolder "${FOLDER:-$HOME/VirtualBox VMs}" --register
# VBoxVGA, not VMSVGA: VirtualBox 7.2 on a KVM-loaded host makes the guest's vmwgfx refuse the
# device ("unsupported hypervisor") and the screen freezes on the boot splash.
VBoxManage modifyvm "$VB" --memory "$RAM_MB" --cpus "$CPUS" --firmware efi \
  --graphicscontroller vboxvga --vram 64 --nic1 nat --audio-enabled off --mouse usbtablet
VBoxManage storagectl "$VB" --name SATA --add sata --controller IntelAhci --portcount 1
VBoxManage storageattach "$VB" --storagectl SATA --port 0 --device 0 --type hdd --medium "$DIR/$VB.vdi"

echo "Done. Open VirtualBox → $VB → Start (or: VBoxManage startvm $VB)."
echo "Guest login: clevos / clevos (autologin → Firefox kiosk on clevos)."
