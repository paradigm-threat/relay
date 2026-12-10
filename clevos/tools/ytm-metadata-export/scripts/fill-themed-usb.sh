#!/usr/bin/env bash
# Fill the currently mounted USB with one themed set as max-compat MP3.
# Usage: fill-themed-usb.sh ChristmasWinter|SummerAction|Rest [bitrate]
set -euo pipefail

THEME="${1:?theme required: ChristmasWinter SummerAction Rest}"
BITRATE="${2:-}"  # default depends on theme
MANIFEST="/home/ari/Music/ytm-metadata-export/sample-exports/usb-themes/${THEME}.txt"
[[ -f "$MANIFEST" ]] || { echo "Missing manifest: $MANIFEST"; exit 1; }

# Find a removable USB mount (prefer non-HD)
USB=""
for d in /run/media/ari/* /media/ari/*; do
  [[ -d "$d" ]] || continue
  base=$(basename "$d")
  [[ "$base" == "HD" ]] && continue
  # must be writable and look like fat/exfat/usb
  if touch "$d/.usb_write_test" 2>/dev/null; then
    rm -f "$d/.usb_write_test"
    fstype=$(findmnt -no FSTYPE "$d" 2>/dev/null || true)
    case "$fstype" in
      vfat|exfat|ntfs|fuseblk|msdos) USB="$d"; break ;;
    esac
    # fallback: any writable under /run/media
    if [[ "$d" == /run/media/* ]]; then USB="$d"; break; fi
  fi
done
[[ -n "$USB" ]] || { echo "No USB stick mounted under /run/media/ari or /media/ari"; exit 1; }

# Defaults: Christmas small -> 192k; Summer medium -> 160k; Rest large -> 64k to fit 16GB
if [[ -z "$BITRATE" ]]; then
  case "$THEME" in
    ChristmasWinter) BITRATE=192k ;;
    SummerAction) BITRATE=160k ;;
    Rest) BITRATE=64k ;;
  esac
fi

OUT="$USB/$THEME"
LOG="$OUT/_logs"
JOBS="${JOBS:-4}"
mkdir -p "$OUT" "$LOG"
DONE="$LOG/done.txt"
FAIL="$LOG/fail.txt"
PROGRESS="$LOG/progress.txt"
touch "$DONE" "$FAIL"

echo "USB=$USB theme=$THEME bitrate=$BITRATE jobs=$JOBS"
echo "USB=$USB theme=$THEME bitrate=$BITRATE" | tee "$PROGRESS"
df -h "$USB" | tee -a "$PROGRESS"

sanitize() {
  python3 - "$1" <<'PY'
import re, sys
base = sys.argv[1]
# drop extension
if '.' in base:
    base = base.rsplit('.', 1)[0]
base = re.sub(r'[\x00-\x1f]', ' ', base)
base = ''.join(ch if (32 <= ord(ch) < 127 and ch not in '<>:"/\\|?*') else '_' for ch in base)
base = re.sub(r'_+', '_', base)
base = re.sub(r' +', ' ', base).strip(' ._')
print((base or 'track')[:180])
PY
}

convert_one() {
  local src="$1"
  local name dest tmp h
  [[ -f "$src" ]] || { echo "$src" >> "$FAIL"; return 0; }
  h=$(printf '%s' "$src" | md5sum | cut -c1-8)
  name=$(sanitize "$(basename "$src")")
  dest="$OUT/${name}_${h}.mp3"
  if [[ -s "$dest" ]]; then
    printf '%s\t%s\n' "$src" "$dest" >> "$DONE"
    return 0
  fi
  # Encode on fast local disk, then copy once to USB (FAT hates parallel writes)
  local_tmp="/tmp/ytm-usb-encode"
  mkdir -p "$local_tmp"
  tmp="$local_tmp/${h}_$$.mp3"
  if ffmpeg -y -nostdin -hide_banner -loglevel error \
      -i "$src" \
      -map 0:a:0 \
      -c:a libmp3lame -b:a "$BITRATE" -ar 44100 -ac 2 \
      -id3v2_version 3 \
      -write_xing 0 \
      "$tmp" < /dev/null; then
    cp -f "$tmp" "$dest"
    rm -f "$tmp"
    printf '%s\t%s\n' "$src" "$dest" >> "$DONE"
  else
    rm -f "$tmp"
    printf '%s\n' "$src" >> "$FAIL"
  fi
}

export -f sanitize convert_one
export OUT DONE FAIL BITRATE

TOTAL=$(grep -c . "$MANIFEST" || true)
echo "total_sources=$TOTAL" | tee -a "$PROGRESS"

# resume: skip done sources
TODO="$LOG/todo.txt"
if [[ -s "$DONE" ]]; then
  cut -f1 "$DONE" | sort -u > "$LOG/done-srcs.txt"
  grep -Fvx -f "$LOG/done-srcs.txt" "$MANIFEST" > "$TODO" || true
else
  cp "$MANIFEST" "$TODO"
fi

processed=0
TODO_N=$(wc -l < "$TODO")
echo "todo=$TODO_N" | tee -a "$PROGRESS"

while IFS= read -r src; do
  [[ -n "$src" ]] || continue
  while [[ $(jobs -rp | wc -l) -ge $JOBS ]]; do
    wait -n 2>/dev/null || wait
  done
  convert_one "$src" &
  processed=$((processed+1))
  if (( processed % 20 == 0 )); then
    done_n=$(wc -l < "$DONE" 2>/dev/null || echo 0)
    fail_n=$(wc -l < "$FAIL" 2>/dev/null || echo 0)
    avail=$(df -B1 "$USB" | awk 'NR==2{print $4}')
    echo "$(date -Iseconds) processed=$processed/$TODO_N done=$done_n fail=$fail_n avail=$avail" | tee -a "$PROGRESS"
    if [[ "$avail" -lt 52428800 ]]; then
      echo "LOW SPACE — stopping" | tee -a "$PROGRESS"
      break
    fi
  fi
done < "$TODO"
wait

# cleanup partials + write a README for the stick
find "$OUT" -maxdepth 1 -name '.partial_*' -delete 2>/dev/null || true
done_n=$(wc -l < "$DONE" 2>/dev/null || echo 0)
fail_n=$(wc -l < "$FAIL" 2>/dev/null || echo 0)
cat > "$OUT/README.txt" <<MSG
Theme: $THEME
Format: MP3 CBR $BITRATE, 44.1kHz stereo, ID3v2.3 (max player compatibility)
Tracks: $done_n
Failed: $fail_n
Source: Google Takeout music library/uploads
MSG
sync
echo "FINISHED theme=$THEME done=$done_n fail=$fail_n" | tee -a "$PROGRESS"
df -h "$USB" | tee -a "$PROGRESS"
ls "$OUT"/*.mp3 2>/dev/null | wc -l
