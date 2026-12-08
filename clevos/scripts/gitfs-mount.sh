#!/usr/bin/env bash
# Mount desktop / tip git repos via GitFS for full OS profiles (A/B).
# Usage: ./gitfs-mount.sh [--desktop DIR] [--tip DIR] [--mount DIR]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DESKTOP="${CLEVOS_DESKTOP:-$HOME/Desktop}"
TIP="$ROOT/tips/clevos-home"
MOUNT="${CLEVOS_GITFS_MOUNT:-$HOME/clevos-gitfs}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --desktop) DESKTOP="$2"; shift 2 ;;
    --tip) TIP="$2"; shift 2 ;;
    --mount) MOUNT="$2"; shift 2 ;;
    -h|--help)
      echo "Usage: $0 [--desktop DIR] [--tip DIR] [--mount DIR]"
      exit 0
      ;;
    *) echo "Unknown: $1" >&2; exit 1 ;;
  esac
done

GITFS_BIN="${GITFS_BIN:-}"
if [[ -z "$GITFS_BIN" ]]; then
  for cand in "$(command -v clevos-gitfs || true)" "$ROOT/native/clevos-gitfs/target/release/clevos-gitfs" \
    "$(command -v gitfs || true)"; do
    if [[ -n "$cand" && -x "$cand" ]]; then
      GITFS_BIN="$cand"
      break
    fi
  done
fi

mkdir -p "$MOUNT/desktop" "$MOUNT/shell-tip"

if [[ -z "$GITFS_BIN" ]]; then
  cat <<EOF
GitFS binary not found (run scripts/install-native-gitfs.sh / set GITFS_BIN).

Profile C fallback: use working trees directly:
  desktop: $DESKTOP
  tip:     $TIP

Symlinking for Finder scaffolding:
EOF
  ln -sfn "$DESKTOP" "$MOUNT/desktop-worktree"
  ln -sfn "$TIP" "$MOUNT/shell-tip-worktree"
  echo "  $MOUNT/desktop-worktree -> $DESKTOP"
  echo "  $MOUNT/shell-tip-worktree -> $TIP"
  echo "Docs: $ROOT/docs/GIT_DESKTOP.md"
  exit 0
fi

# clevos-gitfs and presslabs gitfs both take: BIN REPO MOUNTPOINT
echo "==> mounting with $GITFS_BIN"
"$GITFS_BIN" "$DESKTOP" "$MOUNT/desktop" &
"$GITFS_BIN" "$TIP" "$MOUNT/shell-tip" &
echo "GitFS mounts under $MOUNT (background). Finder should list these paths."
echo "Docs: $ROOT/docs/GIT_DESKTOP.md"
