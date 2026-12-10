#!/usr/bin/env bash
# Build clevos-dms for host + linux-armv7 musl-static.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="${DMS_DIST:-$ROOT/dist}"
cd "$ROOT/dms"

echo "==> host release"
cargo build --release
mkdir -p "$DIST/$(uname -m)-linux"
cp -f target/release/clevos-dms "$DIST/$(uname -m)-linux/clevos-dms"
chmod +x "$DIST/$(uname -m)-linux/clevos-dms"

mkdir -p "$DIST/linux-armv7"
if rustup target list --installed | grep -qx armv7-unknown-linux-musleabihf; then
  echo "==> armv7 musl-static"
  MUSL_GCC="${CARGO_TARGET_ARMV7_UNKNOWN_LINUX_MUSLEABIHF_LINKER:-}"
  if [[ -z $MUSL_GCC ]]; then
    for c in armv7l-linux-musleabihf-gcc armv7-linux-musleabihf-gcc; do
      command -v "$c" >/dev/null 2>&1 && MUSL_GCC=$c && break
    done
  fi
  if [[ -n $MUSL_GCC ]]; then
    export CARGO_TARGET_ARMV7_UNKNOWN_LINUX_MUSLEABIHF_LINKER="$MUSL_GCC"
    RUSTFLAGS='-C target-feature=+crt-static -C link-arg=-static' \
      cargo build --release --target armv7-unknown-linux-musleabihf
  else
    # No musl gcc: rustup's target ships self-contained crt + libc, rust-lld links it.
    CARGO_TARGET_ARMV7_UNKNOWN_LINUX_MUSLEABIHF_LINKER=rust-lld \
    RUSTFLAGS='-C linker-flavor=ld.lld -C link-self-contained=yes -C target-feature=+crt-static' \
      cargo build --release --target armv7-unknown-linux-musleabihf
  fi
  if [[ -x target/armv7-unknown-linux-musleabihf/release/clevos-dms ]]; then
    cp -f target/armv7-unknown-linux-musleabihf/release/clevos-dms "$DIST/linux-armv7/clevos-dms"
    chmod +x "$DIST/linux-armv7/clevos-dms"
    (cd "$DIST" && tar -czf clevos-dms-linux-armv7.tar.gz linux-armv7/clevos-dms)
    echo "dist: $DIST/linux-armv7/clevos-dms"
  fi
fi
ls -la "$DIST"/*/clevos-dms 2>/dev/null || true
