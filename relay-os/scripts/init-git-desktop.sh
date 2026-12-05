#!/usr/bin/env bash
# Ensure user desktop (or given path) is a git repo with clevos tip/repo rules.
# Usage: ./init-git-desktop.sh [DIR]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RULES="$ROOT/templates/repo-rules"
TARGET="${1:-${CLEVOS_DESKTOP:-$HOME/Desktop}}"

mkdir -p "$TARGET"
cd "$TARGET"

if [[ ! -d .git ]]; then
  git init -b main
  echo "==> git init $TARGET"
else
  echo "==> already a git repo: $TARGET"
fi

cp "$RULES/.gitignore" "$TARGET/.gitignore"
mkdir -p "$TARGET/.git/hooks"
cp "$RULES/pre-commit" "$TARGET/.git/hooks/pre-commit"
chmod +x "$TARGET/.git/hooks/pre-commit"
cp "$RULES/README.rules.md" "$TARGET/REPO_RULES.md"
mkdir -p "$TARGET/assets"

if [[ -z "$(git status --porcelain 2>/dev/null || true)" ]] || ! git rev-parse HEAD >/dev/null 2>&1; then
  git add .gitignore REPO_RULES.md assets 2>/dev/null || true
  git commit -m "chore: clevos desktop repo rules" --allow-empty || true
fi

echo "Desktop git ready: $TARGET"
echo "Docs: $ROOT/docs/GIT_DESKTOP.md"
