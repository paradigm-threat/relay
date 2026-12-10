#!/usr/bin/env bash
set -euo pipefail
SRC='/media/ari/HD/Backup/ari/GoogleTakeout/Backup/takeout-20261003/extracted/youtube_and_youtube_music/Takeout/YouTube and YouTube Music/music (library and uploads)'
USB_ROOT='/run/media/ari/305A-149E'
OUT="$USB_ROOT/TakeoutMusic"
LOG="$OUT/_logs"
BITRATE='64k'
JOBS="${JOBS:-4}"

mkdir -p "$OUT" "$LOG"
LIST="$LOG/source-files.txt"
DONE="$LOG/done.txt"
FAIL="$LOG/fail.txt"
PROGRESS="$LOG/progress.txt"
touch "$DONE" "$FAIL"

find "$SRC" -maxdepth 1 -type f \( \
  -iname '*.mp3' -o -iname '*.flac' -o -iname '*.m4a' -o -iname '*.ogg' -o -iname '*.opus' -o -iname '*.wav' \
\) | sort > "$LIST"
TOTAL=$(wc -l < "$LIST")
echo "total=$TOTAL bitrate=$BITRATE jobs=$JOBS" | tee "$PROGRESS"

sanitize() {
  python3 - "$1" <<'PY'
import re, sys
name = sys.argv[1]
# strip extension-ish trailing if any passed without
base = name
base = re.sub(r'[\x00-\x1f<>:"/\\|?*]', ' ', base)
base = re.sub(r'\s+', ' ', base).strip(' .')
# keep broadly FAT-safe printable ASCII
base = ''.join(ch if 32 <= ord(ch) < 127 and ch not in '<>:"/\\|?*' else '_' for ch in base)
base = re.sub(r'_+', '_', base).strip(' ._')
if not base:
    base = 'track'
print(base[:180])
PY
}

convert_one() {
  local src="$1"
  local name dest tmp h
  h=$(printf '%s' "$src" | md5sum | cut -c1-8)
  name=$(sanitize "$(basename "$src")")
  # remove original extension from sanitized basename
  name="${name%.*}"
  [[ -n "$name" ]] || name="track"
  dest="$OUT/${name}_${h}.mp3"
  if [[ -s "$dest" ]]; then
    printf '%s\t%s\n' "$src" "$dest" >> "$DONE"
    return 0
  fi
  tmp="$OUT/.partial_${h}_$$.mp3"
  if ffmpeg -y -nostdin -hide_banner -loglevel error \
      -i "$src" \
      -map 0:a:0 \
      -c:a libmp3lame -b:a "$BITRATE" -ar 44100 -ac 2 \
      -id3v2_version 3 \
      -write_xing 0 \
      "$tmp" < /dev/null; then
    mv -f "$tmp" "$dest"
    printf '%s\t%s\n' "$src" "$dest" >> "$DONE"
  else
    rm -f "$tmp"
    printf '%s\n' "$src" >> "$FAIL"
  fi
}

export -f sanitize convert_one
export OUT DONE FAIL BITRATE

TODO="$LOG/todo.txt"
if [[ -s "$DONE" ]]; then
  cut -f1 "$DONE" | sort -u > "$LOG/done-srcs.txt"
  grep -Fvx -f "$LOG/done-srcs.txt" "$LIST" > "$TODO" || true
else
  cp "$LIST" "$TODO"
fi
TODO_N=$(wc -l < "$TODO" || echo 0)
echo "todo=$TODO_N" | tee -a "$PROGRESS"

processed=0
while IFS= read -r src; do
  while [[ $(jobs -rp | wc -l) -ge $JOBS ]]; do
    wait -n 2>/dev/null || wait
  done
  convert_one "$src" &
  processed=$((processed+1))
  if (( processed % 25 == 0 )); then
    done_n=$(wc -l < "$DONE" 2>/dev/null || echo 0)
    fail_n=$(wc -l < "$FAIL" 2>/dev/null || echo 0)
    avail=$(df -B1 "$USB_ROOT" | awk 'NR==2{print $4}')
    echo "$(date -Iseconds) processed=$processed done=$done_n fail=$fail_n avail_bytes=$avail" >> "$PROGRESS"
    echo "progress processed=$processed/$TODO_N done=$done_n fail=$fail_n avail_gb=$(awk -v a="$avail" 'BEGIN{printf "%.2f", a/1024/1024/1024}')"
    if [[ "$avail" -lt 52428800 ]]; then
      echo "LOW SPACE — stopping" | tee -a "$PROGRESS"
      break
    fi
  fi
done < "$TODO"
wait
done_n=$(wc -l < "$DONE" 2>/dev/null || echo 0)
fail_n=$(wc -l < "$FAIL" 2>/dev/null || echo 0)
echo "FINISHED done=$done_n fail=$fail_n" | tee -a "$PROGRESS"
# remove empty partials
find "$OUT" -maxdepth 1 -name '.partial_*' -delete 2>/dev/null || true
sync
df -h "$USB_ROOT" | tee -a "$PROGRESS"
ls "$OUT" | wc -l | tee -a "$PROGRESS"
