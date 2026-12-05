#!/usr/bin/env bash
# Boot the Profile C smoke VM with user-local QEMU + KVM (no libvirt, no sudo).
# Usage: scripts/vm/run-smoke-vm.sh [--live] [--gtk] [--ram MB]
#   --live  boot the ISO (Try Ubuntu / install); default boots disk if installed, else ISO
#   --gtk   open a GTK window instead of headless VNC on 127.0.0.1:5901
# Control socket (QMP): $VM_DIR/qmp.sock — see scripts/vm/qmp.py
set -euo pipefail

Q="${CLEVOS_QEMU_LOCAL:-$HOME/VMs/qemu-local}/root"
VM_DIR="${CLEVOS_VM_DIR:-$HOME/VMs/clevos-smoke}"
ISO="${CLEVOS_VM_ISO:-$HOME/VMs/iso/ubuntu-24.04.5.1-desktop-amd64.iso}"
RAM_MB="${CLEVOS_VM_RAM_MB:-4096}"
CPUS="${CLEVOS_VM_CPUS:-4}"
DISPLAY_ARGS=(-display none -vnc 127.0.0.1:1)
BOOT=auto

while (($#)); do
  case "$1" in
    --live) BOOT=iso ;;
    --gtk) DISPLAY_ARGS=(-display gtk) ;;
    --ram) RAM_MB="$2"; shift ;;
    -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done

[[ -x $Q/usr/bin/qemu-system-x86_64 ]] || { echo "run scripts/vm/fetch-qemu-user.sh first" >&2; exit 1; }
export LD_LIBRARY_PATH="$Q/usr/lib/x86_64-linux-gnu" QEMU_MODULE_DIR="$Q/usr/lib/x86_64-linux-gnu/qemu"

mkdir -p "$VM_DIR"
[[ -f $VM_DIR/disk.qcow2 ]] || "$Q/usr/bin/qemu-img" create -f qcow2 "$VM_DIR/disk.qcow2" 32G >/dev/null
if [[ $BOOT == auto ]]; then
  [[ -f $VM_DIR/installed ]] && BOOT=disk || BOOT=iso
fi
BOOT_ARGS=()
if [[ $BOOT == iso ]]; then
  [[ -f $ISO ]] || { echo "ISO not found: $ISO" >&2; exit 1; }
  BOOT_ARGS=(-cdrom "$ISO" -boot order=d)
fi

ACCEL=(-accel kvm -cpu host)
[[ -r /dev/kvm && -w /dev/kvm ]] || ACCEL=(-accel tcg)

# User-mode NAT: guest reaches the host at 10.0.2.2; host :2222 -> guest ssh.
exec "$Q/usr/bin/qemu-system-x86_64" \
  -name clevos-smoke -machine q35 "${ACCEL[@]}" -smp "$CPUS" -m "$RAM_MB" \
  -L "$Q/usr/share/qemu" -L "$Q/usr/share/seabios" \
  -drive file="$VM_DIR/disk.qcow2",if=virtio,format=qcow2 \
  "${BOOT_ARGS[@]}" \
  -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:2222-:22 \
  -vga virtio -device qemu-xhci -device usb-tablet \
  -qmp unix:"$VM_DIR/qmp.sock",server=on,wait=off \
  "${DISPLAY_ARGS[@]}"
