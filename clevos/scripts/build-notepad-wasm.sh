#!/usr/bin/env bash
# Build the Notepad WASM (<clevos-notepad>) from the single source of truth:
# clevertree-components/crates/ct-notepad-core. Output lands in
# tips/clevos-home/assets/components/notepad/wasm/ (ct_notepad_core.js + .wasm; sync-web.sh copies it into web/).
#
# Override the components checkout with CLEVERTREE_COMPONENTS_REPO.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
COMP="${CLEVERTREE_COMPONENTS_REPO:-$ROOT/../../clevertree-components}"
OUT="$ROOT/tips/clevos-home/assets/components/notepad/wasm"
if [[ ! -d "$COMP/crates/ct-notepad-core" ]]; then
  echo "ct-notepad-core not found under $COMP (set CLEVERTREE_COMPONENTS_REPO)" >&2
  exit 1
fi
bash "$COMP/crates/ct-notepad-core/build-wasm.sh" "$OUT"
echo "WASM → $OUT"
