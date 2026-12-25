#!/usr/bin/env bash
# Copy tip sources into web/ for local serve (production is the tip on the pub1 park).
# UX kit assets live under web/assets/ux-kit/ (do not wipe).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WEB="$ROOT/web"
mkdir -p \
  "$WEB/notepad/hooks/client" \
  "$WEB/inbox/hooks/client" \
  "$WEB/hooks/client" \
  "$WEB/assets" \
  "$WEB/si-chat" \
  "$WEB/si-cache" \
  "$WEB/finder" \
  "$WEB/settings" \
  "$WEB/apps"

cp "$ROOT/tips/clevos-home/index.html" "$WEB/index.html"
cp "$ROOT/tips/clevos-home/apps.json" "$WEB/apps.json"
cp "$ROOT/tips/clevos-home/hooks/client/get.jsx" "$WEB/hooks/client/get.jsx"
cp "$ROOT/tips/clevos-home/hooks/client/theme.yaml" "$WEB/hooks/client/theme.yaml"
cp "$ROOT/tips/clevos-home/hooks/client/tray-menu.mjs" "$WEB/hooks/client/tray-menu.mjs"
cp "$ROOT/tips/clevos-home/.relay.yaml" "$WEB/.relay.yaml"
# Do not overwrite web/.gitignore with tip repo-rules (those block *.wasm needed for notepad CE)
mkdir -p "$WEB/hooks/client/chrome" "$WEB/hooks/client/templates" "$WEB/apps" "$WEB/assets/tip-assets" "$WEB/fallback"
cp "$ROOT/tips/clevos-home/hooks/client/chrome/"*.jsx "$WEB/hooks/client/chrome/" 2>/dev/null || true
# Surface templates: android-tv / android-device / web-default + profile resolver
if [[ -d "$ROOT/tips/clevos-home/hooks/client/templates" ]]; then
  cp -a "$ROOT/tips/clevos-home/hooks/client/templates/." "$WEB/hooks/client/templates/"
fi
cp "$ROOT/tips/clevos-home/apps/README.md" "$WEB/apps/README.shell.md" 2>/dev/null || true
cp "$ROOT/tips/clevos-home/fallback/README.md" "$WEB/fallback/README.md" 2>/dev/null || true
if [[ -f "$ROOT/tips/clevos-home/favicon.ico" ]]; then
  cp "$ROOT/tips/clevos-home/favicon.ico" "$WEB/favicon.ico"
fi
for seo in robots.txt sitemap.xml; do
  if [[ -f "$ROOT/tips/clevos-home/$seo" ]]; then
    cp "$ROOT/tips/clevos-home/$seo" "$WEB/$seo"
  fi
done
if [[ -d "$ROOT/tips/clevos-home/assets" ]]; then
  find "$ROOT/tips/clevos-home/assets" -maxdepth 1 -type f \( -name '*.ipfs.json' -o -name 'README.md' -o -name '.gitkeep' \) \
    -exec cp {} "$WEB/assets/tip-assets/" \;
  # Shell chrome (WM / theme / fallback) — tip is park source of truth
  find "$ROOT/tips/clevos-home/assets" -maxdepth 1 -type f \( -name 'clevos-*.js' -o -name 'clevos-*.css' \) \
    -exec cp {} "$WEB/assets/" \;
  # Topic indexes (one IRC channel → many [[t:N]] chats) — see docs/CHAT.md
  find "$ROOT/tips/clevos-home/assets" -maxdepth 1 -type f -name 'clevos-topics*.json' \
    -exec cp {} "$WEB/assets/" \;
  # Vendored Clevertree room UI (CleverTreeRoom.mount — not an iframe)
  if [[ -d "$ROOT/tips/clevos-home/assets/clevertree-room" ]]; then
    mkdir -p "$WEB/assets/clevertree-room"
    cp -a "$ROOT/tips/clevos-home/assets/clevertree-room/." "$WEB/assets/clevertree-room/"
  fi
  # Clevertree theme packs, styles and fonts (published by clevertree-components build_themes.py)
  if [[ -d "$ROOT/tips/clevos-home/assets/themes" ]]; then
    mkdir -p "$WEB/assets/themes"
    cp -a "$ROOT/tips/clevos-home/assets/themes/." "$WEB/assets/themes/"
  fi
  # Web components by name (music, ...): see assets/components/README.md
  if [[ -d "$ROOT/tips/clevos-home/assets/components" ]]; then
    mkdir -p "$WEB/assets/components"
    cp -a "$ROOT/tips/clevos-home/assets/components/." "$WEB/assets/components/"
  fi
  # Old wasm URLs (now under assets/components/{inbox,notepad}/wasm/) kept as re-export shims
  for legacy in inbox-wasm notepad-wasm; do
    if [[ -d "$ROOT/tips/clevos-home/assets/$legacy" ]]; then
      mkdir -p "$WEB/assets/$legacy"
      cp -a "$ROOT/tips/clevos-home/assets/$legacy/." "$WEB/assets/$legacy/"
    fi
  done
  # UX kit Console panel + specs (topics deep links in panel.md)
  if [[ -d "$ROOT/tips/clevos-home/assets/ux-kit" ]]; then
    mkdir -p "$WEB/assets/ux-kit"
    cp -a "$ROOT/tips/clevos-home/assets/ux-kit/." "$WEB/assets/ux-kit/"
  fi
fi
# App hosts: prefer tip copies (SPA iframe targets on park), else stubs / notepad tip
for app in si-chat music finder settings apps fleet; do
  if [[ -f "$ROOT/tips/clevos-home/$app/index.html" ]]; then
    mkdir -p "$WEB/$app"
    cp "$ROOT/tips/clevos-home/$app/index.html" "$WEB/$app/index.html"
  elif [[ -f "$ROOT/tips/clevos-stubs/$app/index.html" ]]; then
    mkdir -p "$WEB/$app"
    cp "$ROOT/tips/clevos-stubs/$app/index.html" "$WEB/$app/index.html"
  fi
done
# Fleet hook extras (panel assets next to index when present)
if [[ -d "$ROOT/tips/clevos-home/fleet" ]]; then
  mkdir -p "$WEB/fleet"
  find "$ROOT/tips/clevos-home/fleet" -maxdepth 1 -type f ! -name 'index.html' -exec cp {} "$WEB/fleet/" \;
fi
if [[ -f "$ROOT/tips/clevos-home/notepad/index.html" ]]; then
  mkdir -p "$WEB/notepad/hooks/client"
  cp "$ROOT/tips/clevos-home/notepad/index.html" "$WEB/notepad/index.html"
  cp "$ROOT/tips/clevos-home/notepad/hooks/client/get.jsx" "$WEB/notepad/hooks/client/get.jsx"
else
  cp "$ROOT/tips/clevos-notepad/index.html" "$WEB/notepad/index.html"
  cp "$ROOT/tips/clevos-notepad/hooks/client/get.jsx" "$WEB/notepad/hooks/client/get.jsx"
fi
if [[ -f "$ROOT/tips/clevos-home/inbox/index.html" ]]; then
  mkdir -p "$WEB/inbox/hooks/client"
  cp "$ROOT/tips/clevos-home/inbox/index.html" "$WEB/inbox/index.html"
  cp "$ROOT/tips/clevos-home/inbox/hooks/client/get.jsx" "$WEB/inbox/hooks/client/get.jsx"
fi
# Notepad / inbox CE + WASM live in assets/components/ (build: scripts/build-notepad-wasm.sh, native/clevos-inbox/build-wasm.sh)

# SI routine seed (M5) — tip copy preferred; fall back to repo-canonical si-cache/
if [[ -f "$ROOT/tips/clevos-home/si-cache/si_routine_seed.json" ]]; then
  cp "$ROOT/tips/clevos-home/si-cache/si_routine_seed.json" "$WEB/si-cache/si_routine_seed.json"
elif [[ -f "$ROOT/si-cache/si_routine_seed.json" ]]; then
  cp "$ROOT/si-cache/si_routine_seed.json" "$WEB/si-cache/si_routine_seed.json"
fi
if [[ -f "$ROOT/si-cache/README.md" ]]; then
  cp "$ROOT/si-cache/README.md" "$WEB/si-cache/README.md"
fi
if [[ -d "$ROOT/tips/clevos-home/si-cache/fixtures" ]]; then
  mkdir -p "$WEB/si-cache/fixtures"
  cp -a "$ROOT/tips/clevos-home/si-cache/fixtures/." "$WEB/si-cache/fixtures/"
elif [[ -d "$ROOT/si-cache/fixtures" ]]; then
  mkdir -p "$WEB/si-cache/fixtures"
  cp -a "$ROOT/si-cache/fixtures/." "$WEB/si-cache/fixtures/"
fi
if [[ -d "$ROOT/tips/clevos-home/si-cache/topics" ]]; then
  mkdir -p "$WEB/si-cache/topics"
  cp -a "$ROOT/tips/clevos-home/si-cache/topics/." "$WEB/si-cache/topics/"
elif [[ -d "$ROOT/si-cache/topics" ]]; then
  mkdir -p "$WEB/si-cache/topics"
  cp -a "$ROOT/si-cache/topics/." "$WEB/si-cache/topics/"
fi

# Desktop notepad files (Install-OS.md etc.)
if [[ -d "$ROOT/tips/clevos-home/Desktop" ]]; then
  mkdir -p "$WEB/Desktop"
  cp -a "$ROOT/tips/clevos-home/Desktop/." "$WEB/Desktop/"
fi
# Console (local IRC + SI panel)
if [[ -f "$ROOT/tips/clevos-home/console/index.html" ]]; then
  mkdir -p "$WEB/console"
  cp "$ROOT/tips/clevos-home/console/index.html" "$WEB/console/index.html"
  if [[ -d "$ROOT/tips/clevos-home/console" ]]; then
    find "$ROOT/tips/clevos-home/console" -maxdepth 1 -type f ! -name 'index.html' -exec cp {} "$WEB/console/" \;
  fi
fi

if [[ ! -f "$WEB/assets/clevos-shell.css" ]]; then
  echo "warn: missing web/assets/clevos-shell.css" >&2
fi
if [[ ! -d "$WEB/assets/ux-kit/tokens" ]]; then
  echo "warn: missing web/assets/ux-kit (unpack clevos-ux-kit.zip)" >&2
fi

echo "Synced tips + stubs → web/"
