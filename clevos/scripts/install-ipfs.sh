#!/usr/bin/env bash
# Ensure Kubo (ipfs) is available for clevos default IPFS file service.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if command -v ipfs >/dev/null 2>&1; then
  echo "ipfs already on PATH: $(command -v ipfs)"
  ipfs version || true
  exit 0
fi

if [[ -n "${IPFS_BIN:-}" && -x "${IPFS_BIN}" ]]; then
  echo "IPFS_BIN=$IPFS_BIN"
  exit 0
fi

cat <<EOF
Kubo not found.

Install options:
  # Official tarball (see https://docs.ipfs.tech/install/command-line/)
  # or distro package if available:
  sudo apt-get install -y kubo   # when packaged
  # then:
  ipfs init
  # clevos desktop starts daemon by default (RELAY_DESKTOP_IPFS=0 to disable)

Docs: $ROOT/docs/IPFS.md
EOF
exit 1
