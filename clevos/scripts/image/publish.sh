#!/usr/bin/env bash
# Publish clevos install artifacts for other PCs over plain HTTP (LAN): appliance qcow2 / OVA,
# payload + clevos-provision.sh for the netinst path, SHA256SUMS, index.html.
# Usage: scripts/image/publish.sh [--serve] [--port 8099] [--bind 0.0.0.0]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIST="$ROOT/dist"
PORT=8099
BIND=0.0.0.0
SERVE=0
while (($#)); do
  case "$1" in
    --serve) SERVE=1 ;;
    --port) PORT="$2"; shift ;;
    --bind) BIND="$2"; shift ;;
    -h|--help) sed -n '2,4p' "$0"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done
[[ -f $DIST/clevos-payload.tar.gz ]] || { echo "nothing to publish — scripts/image/build-payload.sh" >&2; exit 1; }
cd "$DIST"
VERSION="$(cat VERSION)"
mapfile -t FILES < <(find . -maxdepth 1 -type f \( -name '*.qcow2' -o -name '*.ova' -o -name 'clevos-payload.tar.gz' \
  -o -name 'clevos-provision.sh' \) -printf '%f\n' | sort)
sha256sum "${FILES[@]}" > SHA256SUMS

HOST="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<NF;i++) if($i=="src") print $(i+1)}')"
BASE="http://${HOST:-<this-host>}:$PORT"
{
  echo "<!doctype html><meta charset=utf-8><title>clevos $VERSION</title>"
  echo "<h1>clevos $VERSION</h1><ul>"
  for f in "${FILES[@]}" SHA256SUMS; do
    printf '<li><a href="%s">%s</a> (%s)</li>\n' "$f" "$f" "$(du -h "$f" | cut -f1)"
  done
  echo "</ul><h2>Netinst / existing Ubuntu 26.04</h2><pre>"
  echo "curl -fsSL $BASE/clevos-provision.sh | sudo bash -s -- --payload $BASE/clevos-payload.tar.gz"
  echo "</pre><p>VirtualBox: File → Import Appliance → the .ova. KVM: boot the .qcow2. Login clevos/clevos.</p>"
} > index.html

cat <<EOF
Published $VERSION in $DIST:
$(sed 's/^/  /' SHA256SUMS)

Netinst / existing Ubuntu 26.04 server (as root):
  curl -fsSL $BASE/clevos-provision.sh | sudo bash -s -- --payload $BASE/clevos-payload.tar.gz
EOF
(( SERVE )) && exec python3 -m http.server "$PORT" --bind "$BIND" --directory "$DIST"
echo "Serve: $0 --serve   (http://$BIND:$PORT/)"
