#!/usr/bin/env bash
# Export the built clevos appliance qcow2 as a VirtualBox-importable OVA (OVF 1.0 + streamOptimized VMDK).
# Usage: scripts/image/export-ova.sh [--image QCOW2] [--graphics vmsvga|vboxvga] [--keep NAME]
#   --graphics  vmsvga (default, normal hosts) · vboxvga (hosts with KVM loaded; vmwgfx refuses VMSVGA there)
#   --keep      also leave the VM registered in VirtualBox under NAME (local test); default: temp VM removed
# Output: relay-os/dist/clevos-appliance-<version>.ova
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
DIST="$ROOT/dist"
IMAGE="$DIST/clevos-appliance.qcow2"
GRAPHICS=vmsvga
KEEP=""
while (($#)); do
  case "$1" in
    --image) IMAGE="$2"; shift ;;
    --graphics) GRAPHICS="$2"; shift ;;
    --keep) KEEP="$2"; shift ;;
    -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done
IMAGE="$(realpath "$IMAGE")"
[[ -f $IMAGE ]] || { echo "no image: $IMAGE (scripts/image/build-appliance.sh)" >&2; exit 1; }
VERSION="$(basename "$IMAGE" .qcow2)"
VERSION="${VERSION#clevos-appliance-}"
VM="${KEEP:-clevos-export-$$}"
OUT="$DIST/clevos-appliance-$VERSION.ova"

if VBoxManage showvminfo "$VM" >/dev/null 2>&1; then
  echo "VirtualBox VM $VM already exists (VBoxManage unregistervm $VM --delete)" >&2
  exit 1
fi
FOLDER="$(VBoxManage list systemproperties | sed -n 's/^Default machine folder: *//p')"
FOLDER="${FOLDER:-$HOME/VirtualBox VMs}"
mkdir -p "$FOLDER/$VM"
VDI="$FOLDER/$VM/$VM.vdi"
cleanup() { [[ -n $KEEP ]] || VBoxManage unregistervm "$VM" --delete >/dev/null 2>&1 || rm -rf "${FOLDER:?}/$VM"; }
trap cleanup EXIT

echo "==> qcow2 → VDI"
qemu-img convert -p -O vdi "$IMAGE" "$VDI"
echo "==> VirtualBox VM $VM ($GRAPHICS)"
VBoxManage createvm --name "$VM" --ostype Ubuntu_64 --basefolder "$FOLDER" --register >/dev/null
VBoxManage modifyvm "$VM" --memory 4096 --cpus 2 --firmware bios --graphicscontroller "$GRAPHICS" \
  --vram 64 --nic1 nat --audio-enabled off --mouse usbtablet --usb-xhci on
VBoxManage storagectl "$VM" --name SATA --add sata --controller IntelAhci --portcount 1
VBoxManage storageattach "$VM" --storagectl SATA --port 0 --device 0 --type hdd --medium "$VDI"

echo "==> export $OUT"
rm -f "$OUT"
VBoxManage export "$VM" --output "$OUT" --manifest \
  --vsys 0 --product clevos --vendor clevertree --version "$VERSION" \
  --producturl https://clevos-five.vercel.app/ \
  --description "clevos lean appliance: tty1 kiosk (cage + Firefox) on the local tip host; relay-gateway + Ergo IRC mesh + IPFS on by default. Login clevos/clevos."
chmod 644 "$OUT"
ln -sfn "$(basename "$OUT")" "$DIST/clevos-appliance.ova"
ls -la "$OUT"
echo "Import on another PC: VirtualBox → File → Import Appliance → $(basename "$OUT")"
