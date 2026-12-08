#!/usr/bin/env bash
# Build WASM package into web/assets/inbox-wasm for <clevos-inbox>.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="$ROOT/../../web/assets/inbox-wasm"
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
