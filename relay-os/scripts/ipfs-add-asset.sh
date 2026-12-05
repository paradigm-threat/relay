#!/usr/bin/env bash
# Add a binary to IPFS and write a git-friendly CID pointer (no blob in git).
# Usage: ./ipfs-add-asset.sh FILE [OUT_DIR]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 FILE [OUT_DIR]" >&2
  exit 1
fi

FILE="$1"
OUT_DIR="${2:-./assets}"
IPFS_BIN="${IPFS_BIN:-ipfs}"

if [[ ! -f "$FILE" ]]; then
  echo "not a file: $FILE" >&2
  exit 1
fi

if ! command -v "$IPFS_BIN" >/dev/null 2>&1 && [[ ! -x "$IPFS_BIN" ]]; then
  echo "ipfs CLI not found; install Kubo or set IPFS_BIN" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
name=$(basename "$FILE")
size=$(wc -c <"$FILE" | tr -d ' ')
mime=$(file -b --mime-type "$FILE" 2>/dev/null || echo application/octet-stream)

cid=$("$IPFS_BIN" add -Q --pin=true "$FILE")
pointer="$OUT_DIR/${name}.ipfs.json"

cat >"$pointer" <<EOF
{
  "cid": "$cid",
  "name": "$name",
  "size": $size,
  "mime": "$mime",
  "ipfs": "ipfs://$cid"
}
EOF

echo "Wrote pointer $pointer"
echo "CID $cid — commit the pointer only (repo rules block the binary)."
echo "Docs: $ROOT/docs/IPFS.md"
