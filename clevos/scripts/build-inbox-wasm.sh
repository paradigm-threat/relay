#!/usr/bin/env bash
# Build the Inbox WASM (<clevos-inbox>) from the single source of truth:
# clevertree-components/crates/ct-inbox-core. Output lands in
# tips/clevos-home/assets/components/inbox/wasm/ (clevos_inbox.js + .wasm; sync-web.sh copies it into web/).
#
# Override the components checkout with CLEVERTREE_COMPONENTS_REPO.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
COMP="${CLEVERTREE_COMPONENTS_REPO:-$ROOT/../../clevertree-components}"
OUT="$ROOT/tips/clevos-home/assets/components/inbox/wasm"
if [[ ! -d "$COMP/crates/ct-inbox-core" ]]; then
  echo "ct-inbox-core not found under $COMP (set CLEVERTREE_COMPONENTS_REPO)" >&2
  exit 1
fi
bash "$COMP/crates/ct-inbox-core/build-wasm.sh" "$OUT"
echo "WASM → $OUT"
