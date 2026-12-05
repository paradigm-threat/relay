#!/usr/bin/env bash
# Copy tip sources into web/ for local serve + Vercel deploy.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WEB="$ROOT/web"
mkdir -p "$WEB/notepad/hooks/client" "$WEB/hooks/client" "$WEB/assets/icons" "$WEB/assets/ux-kit"
cp "$ROOT/tips/clevos-home/index.html" "$WEB/index.html"
cp "$ROOT/tips/clevos-home/apps.json" "$WEB/apps.json"
cp "$ROOT/tips/clevos-home/hooks/client/get.jsx" "$WEB/hooks/client/get.jsx"
cp "$ROOT/tips/clevos-home/.relay.yaml" "$WEB/.relay.yaml"
cp "$ROOT/tips/clevos-home/MOVIES.md" "$WEB/MOVIES.md"
cp "$ROOT/tips/clevos-notepad/index.html" "$WEB/notepad/index.html"
cp "$ROOT/tips/clevos-notepad/hooks/client/get.jsx" "$WEB/notepad/hooks/client/get.jsx"
# Keep vercel.json if present
if [[ ! -f "$WEB/vercel.json" ]]; then
  printf '%s\n' '{' '  "cleanUrls": true,' '  "trailingSlash": true' '}' >"$WEB/vercel.json"
fi
echo "Synced tips → web/"
