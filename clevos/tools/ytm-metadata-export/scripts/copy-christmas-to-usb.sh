#!/usr/bin/env bash
set -euo pipefail
SRC=/tmp/ChristmasWinter-mp3
USB=$(findmnt -no TARGET /dev/sdb1 2>/dev/null || true)
if [[ -z "${USB:-}" ]]; then
  for d in /run/media/ari/*; do
    [[ -d "$d" && $(basename "$d") != HD ]] || continue
    USB=$d; break
  done
fi
[[ -n "${USB:-}" ]] || { echo 'No USB mounted'; exit 1; }
[[ -d "$SRC" ]] || { echo "Missing $SRC — re-run encode first"; exit 1; }
echo "Copying to $USB/ChristmasWinter ..."
rm -rf "$USB/ChristmasWinter"
mkdir -p "$USB/ChristmasWinter"
cp -f "$SRC"/*.mp3 "$USB/ChristmasWinter/"
cp -f /home/ari/Music/ytm-metadata-export/sample-exports/usb-themes/ChristmasWinter-README.txt "$USB/ChristmasWinter/README.txt" 2>/dev/null || true
sync
echo "done: $(ls "$USB/ChristmasWinter"/*.mp3 | wc -l) files"
df -h "$USB"
