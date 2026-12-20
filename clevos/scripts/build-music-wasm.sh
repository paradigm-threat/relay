#!/usr/bin/env bash
# Build the music core WASM (ct_music_core.js + .wasm) from the single source of truth:
# clevertree-components/crates/ct-music-wasm. Output lands in the tip at
# tips/clevos-home/assets/components/music/wasm/ (sync-web.sh copies it into web/).
#
# Override the components checkout with CLEVERTREE_COMPONENTS_REPO.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
COMP="${CLEVERTREE_COMPONENTS_REPO:-$ROOT/../../clevertree-components}"
OUT="$ROOT/tips/clevos-home/assets/components/music/wasm"
if [[ ! -d "$COMP/crates/ct-music-wasm" ]]; then
  echo "ct-music-wasm not found under $COMP (set CLEVERTREE_COMPONENTS_REPO)" >&2
  exit 1
fi
bash "$COMP/crates/ct-music-wasm/build-wasm.sh" "$OUT"
rm -f "$OUT/package.json"
node "$COMP/crates/ct-music-wasm/tests/conformance.mjs" "$OUT"
