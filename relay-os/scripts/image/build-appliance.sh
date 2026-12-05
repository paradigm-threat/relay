#!/usr/bin/env bash
# Build the clevos appliance disk image (no sudo, no libvirt): Ubuntu 26.04 minimal cloud image
# + cloud-init seed carrying the payload → QEMU/KVM runs clevos-provision.sh --seal → compressed qcow2.
# Usage: scripts/image/build-appliance.sh [--disk-gb 12] [--firmware] [--no-kiosk] [--url URL]
# Output: relay-os/dist/clevos-appliance-<version>.qcow2 (+ build-serial.log). Needs /dev/kvm rw.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
DIST="$ROOT/dist"
CACHE="${CLEVOS_IMAGE_CACHE:-$HOME/VMs/images}"
WORK="${CLEVOS_IMAGE_WORK:-$HOME/VMs/clevos-appliance-build}"
BASE_URL="https://cloud-images.ubuntu.com/minimal/releases/resolute/release"
BASE_IMG="ubuntu-26.04-minimal-cloudimg-amd64.img"
DISK_GB=12
ARGS=()
while (($#)); do
  case "$1" in
    --disk-gb) DISK_GB="$2"; shift ;;
    --firmware|--no-kiosk|--no-ipfs) ARGS+=("$1") ;;
    --url) ARGS+=(--url "$2"); shift ;;
    -h|--help) sed -n '2,5p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done
[[ -r /dev/kvm && -w /dev/kvm ]] || { echo "/dev/kvm not accessible (scripts/vm/setup-host.sh)" >&2; exit 1; }

mkdir -p "$CACHE" "$WORK" "$DIST"
if [[ ! -f $CACHE/$BASE_IMG ]]; then
  echo "==> fetching $BASE_IMG"
  curl -fsSL -o "$CACHE/SHA256SUMS" "$BASE_URL/SHA256SUMS"
  curl -fL --progress-bar -o "$CACHE/$BASE_IMG.part" "$BASE_URL/$BASE_IMG"
  mv "$CACHE/$BASE_IMG.part" "$CACHE/$BASE_IMG"
fi
(cd "$CACHE" && grep " \*\?$BASE_IMG\$" SHA256SUMS | sha256sum -c --quiet)

[[ -f $DIST/clevos-payload.tar.gz ]] || "$HERE/build-payload.sh"
VERSION="$(cat "$DIST/VERSION")"

echo "==> seed (payload + cloud-init)"
rm -rf "$WORK/seed" && mkdir -p "$WORK/seed"
sed "s|@PROVISION_ARGS@|${ARGS[*]:-}|" "$HERE/cloud-init/user-data" > "$WORK/seed/user-data"
printf 'instance-id: clevos-build-%s\nlocal-hostname: clevos\n' "$(date +%s)" > "$WORK/seed/meta-data"
cp "$DIST/clevos-payload.tar.gz" "$WORK/seed/"
xorriso -as mkisofs -quiet -V CIDATA -J -r -o "$WORK/seed.iso" -graft-points \
  user-data="$WORK/seed/user-data" meta-data="$WORK/seed/meta-data" \
  clevos-payload.tar.gz="$WORK/seed/clevos-payload.tar.gz"

echo "==> disk ${DISK_GB}G from $BASE_IMG"
qemu-img convert -O qcow2 "$CACHE/$BASE_IMG" "$WORK/disk.qcow2"
qemu-img resize -q "$WORK/disk.qcow2" "${DISK_GB}G"

echo "==> provisioning in QEMU/KVM (serial → $WORK/build-serial.log; ~5-15 min)"
: > "$WORK/build-serial.log"
timeout "${CLEVOS_BUILD_TIMEOUT:-3600}" qemu-system-x86_64 \
  -name clevos-appliance-build -machine q35,accel=kvm -cpu host -m 4096 -smp 4 \
  -drive file="$WORK/disk.qcow2",if=virtio,format=qcow2,discard=unmap,detect-zeroes=unmap \
  -drive file="$WORK/seed.iso",if=virtio,format=raw,readonly=on \
  -netdev user,id=n0 -device virtio-net-pci,netdev=n0 \
  -display none -serial file:"$WORK/build-serial.log" -no-reboot \
  -qmp unix:"$WORK/qmp.sock",server,nowait

grep -a -q 'CLEVOS_PROVISION_EXIT=0' "$WORK/build-serial.log" || {
  echo "provision failed — see $WORK/build-serial.log" >&2
  grep -a -E 'CLEVOS_PROVISION_EXIT|^==>|E: |error' "$WORK/build-serial.log" | tail -20 >&2
  exit 1
}

OUT="$DIST/clevos-appliance-$VERSION.qcow2"
echo "==> compress → $OUT"
qemu-img convert -p -c -O qcow2 "$WORK/disk.qcow2" "$OUT"
cp "$WORK/build-serial.log" "$DIST/build-serial.log"
ln -sfn "$(basename "$OUT")" "$DIST/clevos-appliance.qcow2"
ls -la "$OUT"
echo "Smoke:  scripts/image/run-appliance.sh   ·   OVA: scripts/image/export-ova.sh"
