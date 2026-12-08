#!/usr/bin/env bash
# Boot the built clevos appliance in QEMU/KVM for smoke tests (no sudo). Copy-on-write overlay,
# so the published image stays pristine. A tiny NoCloud seed adds your ssh key for user clevos.
# Usage: scripts/image/run-appliance.sh [--image QCOW2] [--gui] [--fresh] [--sudo] [--name NAME] [--ssh-port 2222]
#   --sudo  smoke debugging only: passwordless sudo for clevos inside the throwaway overlay
#        scripts/image/run-appliance.sh stop
# Then:  ssh -p 2222 clevos@127.0.0.1
#        CLEVOS_VM_DIR=~/VMs/<name> scripts/vm/qmp.py shot /tmp/kiosk.png
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
IMAGE="$ROOT/dist/clevos-appliance.qcow2"
NAME=clevos-appliance
GUI=0
FRESH=0
SUDO=0
SSH_PORT=2222
RAM_MB="${CLEVOS_VM_RAM_MB:-4096}"
CMD=run
while (($#)); do
  case "$1" in
    --image) IMAGE="$2"; shift ;;
    --gui) GUI=1 ;;
    --fresh) FRESH=1 ;;
    --sudo) SUDO=1 ;;
    --name) NAME="$2"; shift ;;
    --ssh-port) SSH_PORT="$2"; shift ;;
    stop) CMD=stop ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done
DIR="$HOME/VMs/$NAME"
mkdir -p "$DIR"

if [[ $CMD == stop ]]; then
  [[ -S $DIR/qmp.sock ]] && CLEVOS_VM_DIR="$DIR" python3 "$ROOT/scripts/vm/qmp.py" cmd system_powerdown
  exit 0
fi

IMAGE="$(realpath "$IMAGE")"
[[ -f $IMAGE ]] || { echo "no image: $IMAGE (scripts/image/build-appliance.sh)" >&2; exit 1; }
if [[ -f $DIR/qemu.pid ]] && kill -0 "$(cat "$DIR/qemu.pid")" 2>/dev/null; then
  echo "$NAME already running (pid $(cat "$DIR/qemu.pid")); stop: $0 stop --name $NAME" >&2
  exit 1
fi
if (( FRESH )) || [[ ! -f $DIR/disk.qcow2 ]]; then
  rm -f "$DIR/disk.qcow2"
  qemu-img create -q -f qcow2 -F qcow2 -b "$IMAGE" "$DIR/disk.qcow2"
fi

KEYS=""
for k in "$HOME"/.ssh/id_ed25519.pub "$HOME"/.ssh/id_rsa.pub; do
  [[ -f $k ]] && KEYS+="      echo '$(cat "$k")' >> /home/clevos/.ssh/authorized_keys"$'\n'
done
mkdir -p "$DIR/seed"
cat > "$DIR/seed/user-data" <<EOF
#cloud-config
preserve_hostname: true
users: []
runcmd:
  - - bash
    - -c
    - |
      install -d -m 700 -o clevos -g clevos /home/clevos/.ssh
$KEYS      chown clevos:clevos /home/clevos/.ssh/authorized_keys; chmod 600 /home/clevos/.ssh/authorized_keys
EOF
(( SUDO )) && cat >> "$DIR/seed/user-data" <<'EOF'
      echo 'clevos ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/90-clevos-smoke; chmod 440 /etc/sudoers.d/90-clevos-smoke
EOF
printf 'instance-id: %s-smoke-%s\n' "$NAME" "$(date +%s)" > "$DIR/seed/meta-data"
xorriso -as mkisofs -quiet -V CIDATA -J -r -o "$DIR/seed.iso" "$DIR/seed/user-data" "$DIR/seed/meta-data"

DISPLAY_ARGS=(-display none)
(( GUI )) && DISPLAY_ARGS=(-display gtk)
qemu-system-x86_64 -name "$NAME" -machine q35,accel=kvm -cpu host -m "$RAM_MB" -smp 2 \
  -drive file="$DIR/disk.qcow2",if=virtio,format=qcow2,discard=unmap \
  -drive file="$DIR/seed.iso",if=virtio,format=raw,readonly=on \
  -netdev user,id=n0,hostfwd=tcp:127.0.0.1:"$SSH_PORT"-:22 -device virtio-net-pci,netdev=n0 \
  -device virtio-vga -device qemu-xhci -device usb-tablet \
  "${DISPLAY_ARGS[@]}" -serial file:"$DIR/serial.log" \
  -qmp unix:"$DIR/qmp.sock",server,nowait -pidfile "$DIR/qemu.pid" -daemonize

echo "$NAME up (pid $(cat "$DIR/qemu.pid")) — first boot ~30-60 s"
echo "  ssh -p $SSH_PORT clevos@127.0.0.1        (your ssh key; console login clevos/clevos)"
echo "  CLEVOS_VM_DIR=$DIR $ROOT/scripts/vm/qmp.py shot /tmp/$NAME.png"
echo "  stop: $0 stop --name $NAME"
