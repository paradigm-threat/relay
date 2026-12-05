#!/usr/bin/env bash
# Sudo-free QEMU: download Ubuntu qemu debs + runtime libs and unpack under ~/VMs/qemu-local/root.
# Needs only rw on /dev/kvm (ACL or kvm group). Usage: scripts/vm/fetch-qemu-user.sh
set -euo pipefail

DEST="${CLEVOS_QEMU_LOCAL:-$HOME/VMs/qemu-local}"
mkdir -p "$DEST"/{debs,root,apt/lists/partial,apt/cache/archives/partial}
cd "$DEST"

# Private apt state so a stale system index (which needs root to refresh) doesn't 404.
APT=(-o "Dir::State::Lists=$DEST/apt/lists" -o "Dir::Cache=$DEST/apt/cache"
     -o Debug::NoLocking=1 -o "APT::Sandbox::User=$USER")
apt-get "${APT[@]}" update >/dev/null

PKGS=(qemu-system-x86 qemu-system-common qemu-system-data qemu-system-gui qemu-utils
      seabios ipxe-qemu libpmem1 libfdt1 librdmacm1t64 libslirp0 libaio1t64
      libibverbs1 libndctl6 libdaxctl1)
(cd debs && apt-get "${APT[@]}" download "${PKGS[@]}")

for d in debs/*.deb; do dpkg-deb -x "$d" root; done

export LD_LIBRARY_PATH="$DEST/root/usr/lib/x86_64-linux-gnu"
if ldd root/usr/bin/qemu-system-x86_64 | grep 'not found'; then
  echo "missing libs above — add their packages to PKGS" >&2
  exit 1
fi
root/usr/bin/qemu-system-x86_64 --version | head -1
[[ -r /dev/kvm && -w /dev/kvm ]] && echo "/dev/kvm: rw OK" || echo "/dev/kvm: NO ACCESS (will fall back to TCG, very slow)" >&2
echo "Next: scripts/vm/run-smoke-vm.sh"
