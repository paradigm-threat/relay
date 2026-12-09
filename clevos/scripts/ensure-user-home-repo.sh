#!/usr/bin/env bash
# Ensure per-user home Git tip — portable ClevOS experience (desktop/hooks/folders).
# Layout: ~/.clevos/home/ (git) with hooks/, desktop/, folders/, assets/*.ipfs.json
# Binaries never committed — IPFS pointers only. See docs/USER_HOME_REPO.md
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RULES="$ROOT/templates/repo-rules"
HOME_REPO="${CLEVOS_HOME_REPO:-$HOME/.clevos/home}"

mkdir -p \
  "$HOME_REPO/hooks/client/schedules" \
  "$HOME_REPO/hooks/client/fleet" \
  "$HOME_REPO/desktop" \
  "$HOME_REPO/folders" \
  "$HOME_REPO/assets"

# Seed shared day desk + fleet automation from product tip when missing
SEED_TIP="$ROOT/tips/clevos-home/hooks/client"
if [[ -d "$SEED_TIP/schedules" ]]; then
  for f in "$SEED_TIP/schedules/"*; do
    [[ -f "$f" ]] || continue
    base="$(basename "$f")"
    if [[ ! -f "$HOME_REPO/hooks/client/schedules/$base" ]]; then
      cp "$f" "$HOME_REPO/hooks/client/schedules/$base"
      echo "==> seeded schedules/$base"
    fi
  done
fi
if [[ -d "$SEED_TIP/fleet" ]]; then
  for f in "$SEED_TIP/fleet/"*; do
    [[ -f "$f" ]] || continue
    base="$(basename "$f")"
    if [[ ! -f "$HOME_REPO/hooks/client/fleet/$base" ]]; then
      cp "$f" "$HOME_REPO/hooks/client/fleet/$base"
      echo "==> seeded fleet/$base"
    fi
  done
fi

cd "$HOME_REPO"

if [[ ! -d .git ]]; then
  git init -b main
  echo "==> git init $HOME_REPO"
fi

cp "$RULES/.gitignore" "$HOME_REPO/.gitignore"
mkdir -p "$HOME_REPO/.git/hooks"
cp "$RULES/pre-commit" "$HOME_REPO/.git/hooks/pre-commit"
chmod +x "$HOME_REPO/.git/hooks/pre-commit"
cp "$RULES/README.rules.md" "$HOME_REPO/REPO_RULES.md"

if [[ ! -f "$HOME_REPO/README.md" ]]; then
  cat >"$HOME_REPO/README.md" <<EOF
# ClevOS user home tip

Portable OS experience for this account. Sync/backup = git push of this tip
(plus IPFS pins for binary pointers). Not a dirty fork of \`tips/clevos-home\`.

| Path | Role |
|------|------|
| \`hooks/client/\` | Overlay client hooks (Fleet wallpaper hook, widgets) |
| \`desktop/\` | Desktop layout / pinned apps JSON |
| \`folders/\` | User folder metadata (no file blobs) |
| \`assets/*.ipfs.json\` | CID pointers for icons/media |

See [USER_HOME_REPO.md](../../docs/USER_HOME_REPO.md) · [GIT_DESKTOP.md](../../docs/GIT_DESKTOP.md) · [IPFS.md](../../docs/IPFS.md).
EOF
fi

if [[ ! -f "$HOME_REPO/hooks/client/.gitkeep" ]]; then
  touch "$HOME_REPO/hooks/client/.gitkeep"
fi
if [[ ! -f "$HOME_REPO/desktop/pins.json" ]]; then
  cat >"$HOME_REPO/desktop/pins.json" <<'EOF'
{
  "schema": "clevos.desktop.pins.v1",
  "pins": [
    { "id": "console", "href": "/console/" },
    { "id": "inbox", "href": "/inbox/" },
    { "id": "chat", "href": "/si-chat/" },
    { "id": "fleet", "href": "/fleet/" },
    { "id": "finder", "href": "/finder/" },
    { "id": "notepad", "href": "/notepad/" },
    { "id": "settings", "href": "/settings/" }
  ]
}
EOF
fi
if [[ ! -f "$HOME_REPO/.relay.yaml" ]]; then
  cat >"$HOME_REPO/.relay.yaml" <<EOF
# User home tip — experience portability (no binaries)
name: clevos-user-home
kind: tip
EOF
fi

# Also ensure shell overlay + Desktop git (companion roots)
"$ROOT/scripts/ensure-shell-overlay.sh"
if [[ -d "${CLEVOS_DESKTOP:-$HOME/Desktop}" ]] || mkdir -p "${CLEVOS_DESKTOP:-$HOME/Desktop}" 2>/dev/null; then
  "$ROOT/scripts/init-git-desktop.sh" "${CLEVOS_DESKTOP:-$HOME/Desktop}" || true
fi

git add -A
git commit -m "chore: ensure user home tip" --allow-empty >/dev/null 2>&1 || true
echo "User home tip: $HOME_REPO"
echo "  Overlay shell: ${CLEVOS_SHELL_OVERLAY:-$HOME/.clevos/shell}"
echo "  Desktop:       ${CLEVOS_DESKTOP:-$HOME/Desktop}"
echo "Docs: $ROOT/docs/USER_HOME_REPO.md"
