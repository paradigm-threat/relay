#!/usr/bin/env bash
# Ensure ~/.clevos/shell is a git overlay repo for live CS edits.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RULES="$ROOT/templates/repo-rules"
OVERLAY="${CLEVOS_SHELL_OVERLAY:-$HOME/.clevos/shell}"

mkdir -p "$OVERLAY/chrome" "$OVERLAY/apps" "$OVERLAY/assets"
cd "$OVERLAY"

if [[ ! -d .git ]]; then
  git init -b main
fi

cp "$RULES/.gitignore" "$OVERLAY/.gitignore"
mkdir -p "$OVERLAY/.git/hooks"
cp "$RULES/pre-commit" "$OVERLAY/.git/hooks/pre-commit"
chmod +x "$OVERLAY/.git/hooks/pre-commit"

if [[ ! -f "$OVERLAY/README.md" ]]; then
  cat >"$OVERLAY/README.md" <<EOF
# clevos shell overlay

User customizations merged over the system tip (\`tips/clevos-home\`).
Live CleverScript edit watches this tree. Auto-commit is off by default.
See docs/SHELL_HOOK.md
EOF
fi

git add -A
git commit -m "chore: ensure shell overlay" --allow-empty >/dev/null 2>&1 || true
echo "Shell overlay: $OVERLAY"
