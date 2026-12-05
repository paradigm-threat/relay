#!/usr/bin/env bash
# Create and boot the Profile C smoke VM from an Ubuntu desktop ISO (8 GiB / 4 vCPU / 32 GiB).
# Usage: scripts/vm/create-smoke-vm.sh [--vbox] [--name NAME] [--iso PATH]
set -euo pipefail

NAME="${CLEVOS_VM_NAME:-clevos-smoke}"
ISO="${CLEVOS_VM_ISO:-$HOME/VMs/iso/ubuntu-24.04.5.1-desktop-amd64.iso}"
RAM_MB="${CLEVOS_VM_RAM_MB:-8192}"
CPUS="${CLEVOS_VM_CPUS:-4}"
DISK_GB="${CLEVOS_VM_DISK_GB:-32}"
BACKEND=kvm

while (($#)); do
  case "$1" in
    --vbox) BACKEND=vbox ;;
    --name) NAME="$2"; shift ;;
    --iso) ISO="$2"; shift ;;
    -h|--help) sed -n '2,3p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done

ISO="$(realpath "$ISO")"
[[ -f "$ISO" ]] || { echo "ISO not found: $ISO (see docs/VIRTUALBOX.md)" >&2; exit 1; }

if [[ $BACKEND == kvm ]]; then
  CONN=qemu:///system
  if virsh -c "$CONN" dominfo "$NAME" >/dev/null 2>&1; then
    echo "VM already exists: $NAME (virt-manager to open, or delete per docs/VIRTUALBOX.md)" >&2
    exit 1
  fi

  # $HOME is 0750 on Ubuntu; libvirt-qemu needs traverse + read to open the ISO.
  if [[ $ISO == "$HOME"/* ]]; then
    p="$(dirname "$ISO")"
    while [[ $p == "$HOME" || $p == "$HOME"/* ]]; do
      setfacl -m u:libvirt-qemu:x "$p"
      p="$(dirname "$p")"
    done
    setfacl -m u:libvirt-qemu:r "$ISO"
  fi

  virt-install --connect "$CONN" \
    --name "$NAME" --osinfo ubuntu24.04 \
    --memory "$RAM_MB" --vcpus "$CPUS" --cpu host-passthrough \
    --disk size="$DISK_GB",format=qcow2,bus=virtio \
    --cdrom "$ISO" --boot uefi \
    --network network=default,model=virtio \
    --graphics spice --video virtio \
    --noautoconsole

  echo
  echo "Console:  virt-manager --connect $CONN --show-domain-console $NAME"
  echo "     or:  virt-viewer --connect $CONN --attach $NAME"
  echo "Host is reachable from the guest at 192.168.122.1 (libvirt default NAT)."
else
  if VBoxManage showvminfo "$NAME" >/dev/null 2>&1; then
    echo "VM already exists: $NAME" >&2
    exit 1
  fi
  VM_ROOT="$(VBoxManage list systemproperties | sed -n 's/^Default machine folder: *//p')"
  DISK="$VM_ROOT/$NAME/$NAME.vdi"

  VBoxManage createvm --name "$NAME" --ostype Ubuntu_64 --register
  VBoxManage modifyvm "$NAME" --memory "$RAM_MB" --cpus "$CPUS" --firmware efi \
    --graphicscontroller vmsvga --vram 128 --nic1 nat --clipboard-mode bidirectional
  VBoxManage createmedium disk --filename "$DISK" --size $((DISK_GB * 1024)) --format VDI
  VBoxManage storagectl "$NAME" --name SATA --add sata --controller IntelAhci --portcount 2
  VBoxManage storageattach "$NAME" --storagectl SATA --port 0 --device 0 --type hdd --medium "$DISK"
  VBoxManage storageattach "$NAME" --storagectl SATA --port 1 --device 0 --type dvddrive --medium "$ISO"
  VBoxManage startvm "$NAME" --type gui
  echo "Host is reachable from the guest at 10.0.2.2 (VirtualBox NAT)."
fi
