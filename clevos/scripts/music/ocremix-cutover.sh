#!/usr/bin/env bash
# Finish OCR cutover after analyze-audio --include-mirror completes:
# move metas into clevos-ocremix, merge browse, rebuild schedule M3Us, publish.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MAIN="${CLEVOS_MUSIC_TIP:-/home/ari/dev/relay/clevos-music}"
OCR="${CLEVOS_OCREMIX_TIP:-/home/ari/dev/relay/clevos-ocremix}"
LOG="${MAIN}/logs/ocremix-cutover.log"
mkdir -p "$(dirname "$LOG")"
exec > >(tee -a "$LOG") 2>&1

echo "$(date +%H:%M:%S) cutover start"
python3 "$HERE/move-ocremix-catalog.py" --main "$MAIN" --ocr "$OCR"
python3 "$HERE/merge-browse.py" --main "$MAIN" --ocr "$OCR"
python3 "$HERE/build-schedule-m3u.py" --publish
python3 "$HERE/upload-bunny.py" --catalog
# Publish OCR features if present
if [[ -f "$OCR/catalog/audio-features.jsonl" ]]; then
  python3 - <<PY
import importlib.util
from pathlib import Path
HERE = Path("$HERE")
s = importlib.util.spec_from_file_location("ub", HERE / "upload-bunny.py")
m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
e = m.load_env(m.ENV)
src = Path("$OCR/catalog/audio-features.jsonl")
m.put_file(e["BUNNY_STORAGE_REGION_HOST"], e["BUNNY_STORAGE_ZONE"], e["BUNNY_STORAGE_PASSWORD"],
           "catalog/audio-features-ocremix.jsonl", src)
print("published catalog/audio-features-ocremix.jsonl (" +
      m.purge_cdn(e["BUNNY_CDN_HOST"], "catalog/audio-features-ocremix.jsonl") + ")")
PY
fi
echo "$(date +%H:%M:%S) cutover done"
