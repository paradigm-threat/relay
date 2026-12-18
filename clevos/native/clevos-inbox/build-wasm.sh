#!/usr/bin/env bash
# Build WASM package into tips/clevos-home/assets/components/inbox/wasm for <clevos-inbox> (sync-web.sh copies it into web/).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="$ROOT/../../tips/clevos-home/assets/components/inbox/wasm"
cd "$ROOT"

if ! command -v wasm-pack >/dev/null 2>&1; then
  echo "wasm-pack not found — installing via cargo..." >&2
  cargo install wasm-pack --locked 2>/dev/null || cargo install wasm-pack
fi

# Library-only build for wasm (no native-ui)
wasm-pack build --target web --release --out-dir "$OUT" -- --no-default-features

# Drop .gitignore that wasm-pack may add inside assets
rm -f "$OUT/.gitignore"
echo "WASM → $OUT"
