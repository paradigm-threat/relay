#!/usr/bin/env bash
# Build and install the clevos-gitfs read-only FUSE mount (Phase 13).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CRATE="$ROOT/native/clevos-gitfs"
PREFIX="${PREFIX:-$HOME/.local}"

command -v fusermount3 >/dev/null || echo "warning: fusermount3 missing — install fuse3 to mount" >&2

cd "$CRATE"
cargo build --release --bin clevos-gitfs
install -Dm755 "$CRATE/target/release/clevos-gitfs" "$PREFIX/bin/clevos-gitfs"

echo "Installed $PREFIX/bin/clevos-gitfs"
echo "Mount:   $ROOT/scripts/gitfs-mount.sh   (or: clevos-gitfs REPO MOUNTPOINT)"
