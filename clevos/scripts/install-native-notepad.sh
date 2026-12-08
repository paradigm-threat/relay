#!/usr/bin/env bash
# Build and install clevos-notepad OS binary + desktop entry.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CRATE="$ROOT/native/clevos-notepad"
PREFIX="${PREFIX:-$HOME/.local}"

cd "$CRATE"
cargo build --release --bin clevos-notepad
install -Dm755 "$CRATE/target/release/clevos-notepad" "$PREFIX/bin/clevos-notepad"
install -Dm644 "$ROOT/scripts/clevos-notepad.desktop" \
  "${XDG_DATA_HOME:-$HOME/.local/share}/applications/clevos-notepad.desktop"

# Rewrite Exec to absolute path if not on PATH yet
sed -i "s|^Exec=clevos-notepad|Exec=$PREFIX/bin/clevos-notepad|" \
  "${XDG_DATA_HOME:-$HOME/.local/share}/applications/clevos-notepad.desktop"

echo "Installed $PREFIX/bin/clevos-notepad"
echo "Launch: clevos-notepad   or   gtk-launch clevos-notepad"
