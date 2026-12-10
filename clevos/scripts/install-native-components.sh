#!/usr/bin/env bash
# Install the native clevertree-components (Music, Chat) + clevertree:// handler for this user.
# The pin and installer live in the clevos desktop repo (paradigm-threat/clevos):
# use a sibling checkout (../clevos next to relay/) when present, else its latest release.
#   bash scripts/install-native-components.sh [--uninstall]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DESKTOP="${CLEVOS_DESKTOP_REPO:-$ROOT/../../clevos}"
BASE="${CLEVOS_INSTALL_BASE:-https://github.com/paradigm-threat/clevos/releases/latest/download}"

if [[ -f "$DESKTOP/scripts/install-clevertree-components.sh" ]]; then
  exec bash "$DESKTOP/scripts/install-clevertree-components.sh" "$@"
fi
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
curl -fsSL --proto '=https' "$BASE/install-clevertree-components.sh" -o "$tmp"
CLEVOS_INSTALL_BASE="$BASE" bash "$tmp" "$@"
