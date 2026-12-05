#!/usr/bin/env bash
# Pack the clevos appliance payload: relay-gateway + native bins + relay-os scripts + web/ tip host.
# Usage: scripts/image/build-payload.sh [--out DIR] [--build]
#   --build   cargo build --release the gateway / gitfs / notepad first (default: reuse existing builds)
# Output: DIR/clevos-payload.tar.gz (default DIR = relay-os/dist). Consumed by clevos-provision.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RELAY="$(cd "$ROOT/.." && pwd)"
OUT="$ROOT/dist"
BUILD=0
while (($#)); do
  case "$1" in
    --out) OUT="$2"; shift ;;
    --build) BUILD=1 ;;
    -h|--help) sed -n '2,5p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done

GATEWAY="$RELAY/relay-gateway/target/release/relay-gateway"
GITFS="$ROOT/native/clevos-gitfs/target/release/clevos-gitfs"
NOTEPAD="$ROOT/native/clevos-notepad/target/release/clevos-notepad"
if (( BUILD )); then
  (cd "$RELAY/relay-gateway" && cargo build --release --bin relay-gateway)
  (cd "$ROOT/native/clevos-gitfs" && cargo build --release --bin clevos-gitfs)
  (cd "$ROOT/native/clevos-notepad" && cargo build --release --bin clevos-notepad)
fi
for b in "$GATEWAY" "$GITFS" "$NOTEPAD"; do
  [[ -x $b ]] || { echo "missing $b (re-run with --build)" >&2; exit 1; }
done

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
P="$STAGE/clevos-payload"
mkdir -p "$P/bin" "$P/scripts" "$P/image"
for b in "$GATEWAY" "$GITFS" "$NOTEPAD"; do
  strip -o "$P/bin/$(basename "$b")" "$b"
done
# Bundle Kubo so provisioning works offline; clevos-provision.sh fetches it from GitHub otherwise.
IPFS_BIN="${IPFS_BIN:-$(command -v ipfs || true)}"
[[ -n $IPFS_BIN && -x $IPFS_BIN ]] && cp "$IPFS_BIN" "$P/bin/ipfs"
find "$ROOT/scripts" -maxdepth 1 -type f -exec cp -a {} "$P/scripts/" \;
cp -a "$ROOT/scripts/image/." "$P/image/"
mkdir -p "$P/web"
tar cf - -C "$ROOT/web" --exclude='.env*' --exclude=.vercel --exclude=vercel.json . | tar xf - -C "$P/web"

# SI routine seed (M5) — install-root path for gateway RELAY_SI_SEED_PATH
mkdir -p "$P/si-cache"
if [[ -f "$ROOT/si-cache/si_routine_seed.json" ]]; then
  cp -a "$ROOT/si-cache/si_routine_seed.json" "$P/si-cache/"
  [[ -f $ROOT/si-cache/README.md ]] && cp -a "$ROOT/si-cache/README.md" "$P/si-cache/"
elif [[ -f "$P/web/si-cache/si_routine_seed.json" ]]; then
  cp -a "$P/web/si-cache/si_routine_seed.json" "$P/si-cache/"
fi

GW_REV="$(git -C "$RELAY/relay-gateway" rev-parse --short HEAD 2>/dev/null || echo unknown)"
OS_REV="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
git -C "$ROOT" diff --quiet HEAD -- scripts web 2>/dev/null || OS_REV+="-dirty"
VERSION="$(date -u +%Y.%m.%d)-$OS_REV"
echo "$VERSION" > "$P/VERSION"
printf 'clevos %s\nrelay-os %s\nrelay-gateway %s\nbuilt %s\n' \
  "$VERSION" "$OS_REV" "$GW_REV" "$(date -u -Iseconds)" > "$P/BUILDINFO"

mkdir -p "$OUT"
tar czf "$OUT/clevos-payload.tar.gz" -C "$STAGE" clevos-payload
echo "$VERSION" > "$OUT/VERSION"
cp "$ROOT/scripts/image/clevos-provision.sh" "$OUT/clevos-provision.sh"
ls -la "$OUT/clevos-payload.tar.gz"
echo "payload $VERSION → $OUT/clevos-payload.tar.gz"
