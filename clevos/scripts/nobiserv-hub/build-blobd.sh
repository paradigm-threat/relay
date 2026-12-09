#!/usr/bin/env bash
# Build clevos-blobd (gateway-slim stand-in) for host + linux-armv7.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="${BLOBD_DIST:-$ROOT/dist}"
cd "$ROOT/blobd"

echo "==> host release"
cargo build --release
mkdir -p "$DIST/$(uname -m)-linux"
cp -f target/release/clevos-blobd "$DIST/$(uname -m)-linux/clevos-blobd"
chmod +x "$DIST/$(uname -m)-linux/clevos-blobd"

# Prefer musl-static for QTS (old glibc). Fallback: gnueabihf.
mkdir -p "$DIST/linux-armv7"
if rustup target list --installed | grep -qx armv7-unknown-linux-musleabihf; then
  echo "==> armv7-unknown-linux-musleabihf (static)"
  MUSL_GCC="${CARGO_TARGET_ARMV7_UNKNOWN_LINUX_MUSLEABIHF_LINKER:-}"
  if [[ -z $MUSL_GCC ]]; then
    for c in armv7l-linux-musleabihf-gcc armv7-linux-musleabihf-gcc; do
      if command -v "$c" >/dev/null 2>&1; then MUSL_GCC=$c; break; fi
    done
  fi
  if [[ -n $MUSL_GCC ]]; then
    export CARGO_TARGET_ARMV7_UNKNOWN_LINUX_MUSLEABIHF_LINKER="$MUSL_GCC"
    RUSTFLAGS='-C target-feature=+crt-static -C link-arg=-static' \
      cargo build --release --target armv7-unknown-linux-musleabihf
    cp -f target/armv7-unknown-linux-musleabihf/release/clevos-blobd "$DIST/linux-armv7/clevos-blobd"
  else
    echo "musl linker missing — try gnueabihf" >&2
  fi
fi
if [[ ! -x $DIST/linux-armv7/clevos-blobd ]] && rustup target list --installed | grep -qx armv7-unknown-linux-gnueabihf; then
  echo "==> armv7-unknown-linux-gnueabihf"
  export CARGO_TARGET_ARMV7_UNKNOWN_LINUX_GNUEABIHF_LINKER="${CARGO_TARGET_ARMV7_UNKNOWN_LINUX_GNUEABIHF_LINKER:-arm-linux-gnueabihf-gcc}"
  cargo build --release --target armv7-unknown-linux-gnueabihf
  cp -f target/armv7-unknown-linux-gnueabihf/release/clevos-blobd "$DIST/linux-armv7/clevos-blobd"
fi
if [[ -x $DIST/linux-armv7/clevos-blobd ]]; then
  chmod +x "$DIST/linux-armv7/clevos-blobd"
  (cd "$DIST" && tar -czf clevos-blobd-linux-armv7.tar.gz linux-armv7/clevos-blobd)
  echo "dist: $DIST/linux-armv7/clevos-blobd"
else
  echo "skip armv7 (no target/linker)" >&2
fi

ls -la "$DIST"/*/clevos-blobd 2>/dev/null || true
