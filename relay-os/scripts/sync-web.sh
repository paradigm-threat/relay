#!/usr/bin/env bash
# Copy tip sources into web/ for local serve + Vercel deploy.
# UX kit assets live under web/assets/ux-kit/ (do not wipe).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WEB="$ROOT/web"
mkdir -p \
  "$WEB/notepad/hooks/client" \
  "$WEB/hooks/client" \
  "$WEB/assets" \
  "$WEB/chat" \
  "$WEB/finder" \
  "$WEB/settings" \
  "$WEB/apps"

cp "$ROOT/tips/clevos-home/index.html" "$WEB/index.html"
cp "$ROOT/tips/clevos-home/apps.json" "$WEB/apps.json"
cp "$ROOT/tips/clevos-home/hooks/client/get.jsx" "$WEB/hooks/client/get.jsx"
cp "$ROOT/tips/clevos-home/hooks/client/theme.yaml" "$WEB/hooks/client/theme.yaml"
cp "$ROOT/tips/clevos-home/.relay.yaml" "$WEB/.relay.yaml"
cp "$ROOT/tips/clevos-home/MOVIES.md" "$WEB/MOVIES.md"
# Do not overwrite web/.gitignore with tip repo-rules (those block *.wasm needed for notepad CE)
mkdir -p "$WEB/hooks/client/chrome" "$WEB/apps" "$WEB/assets/tip-assets" "$WEB/fallback"
cp "$ROOT/tips/clevos-home/hooks/client/chrome/"*.jsx "$WEB/hooks/client/chrome/" 2>/dev/null || true
cp "$ROOT/tips/clevos-home/apps/README.md" "$WEB/apps/README.shell.md" 2>/dev/null || true
cp "$ROOT/tips/clevos-home/fallback/README.md" "$WEB/fallback/README.md" 2>/dev/null || true
if [[ -d "$ROOT/tips/clevos-home/assets" ]]; then
  find "$ROOT/tips/clevos-home/assets" -maxdepth 1 -type f \( -name '*.ipfs.json' -o -name 'README.md' -o -name '.gitkeep' \) \
    -exec cp {} "$WEB/assets/tip-assets/" \;
fi
cp "$ROOT/tips/clevos-notepad/index.html" "$WEB/notepad/index.html"
cp "$ROOT/tips/clevos-notepad/hooks/client/get.jsx" "$WEB/notepad/hooks/client/get.jsx"
# Keep WASM + CE in web/assets (build: native/clevos-notepad/build-wasm.sh)

cp "$ROOT/tips/clevos-stubs/chat/index.html" "$WEB/chat/index.html"
cp "$ROOT/tips/clevos-stubs/finder/index.html" "$WEB/finder/index.html"
cp "$ROOT/tips/clevos-stubs/settings/index.html" "$WEB/settings/index.html"
cp "$ROOT/tips/clevos-stubs/apps/index.html" "$WEB/apps/index.html"

if [[ ! -f "$WEB/assets/clevos-shell.css" ]]; then
  echo "warn: missing web/assets/clevos-shell.css" >&2
fi
if [[ ! -d "$WEB/assets/ux-kit/tokens" ]]; then
  echo "warn: missing web/assets/ux-kit (unpack clevos-ux-kit.zip)" >&2
fi

if [[ ! -f "$WEB/vercel.json" ]]; then
  printf '%s\n' '{' '  "cleanUrls": true,' '  "trailingSlash": true' '}' >"$WEB/vercel.json"
fi
echo "Synced tips + stubs → web/"
