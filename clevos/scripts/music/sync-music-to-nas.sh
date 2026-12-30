#!/usr/bin/env bash
# Batch-sync local music → NobiServ Public (DLNA House + optional clevos-dms MUSIC_FILES).
#
# Layout mirrors HD paths under Public so CLEVOS_DMS_MUSIC_FILES=/share/CACHEDEV1_DATA/Public
# resolves catalog `path:` values (Music/Library/… and Backup/ari/GoogleTakeout/…).
#
# Usage:
#   sync-music-to-nas.sh              # default: library + loose albums
#   sync-music-to-nas.sh library      # Music/Library only
#   sync-music-to-nas.sh albums       # loose album folders at Music/ root
#   sync-music-to-nas.sh takeout      # YTM takeout uploads (large; slow)
#   sync-music-to-nas.sh ocremix      # local OC ReMix copy (HD/OCRemix → Public/OCRemix), then dms index
#   sync-music-to-nas.sh vgmix        # local VGMix archive → Public/Music/VGMixArchive (NAS_BWLIMIT KB/s, no index)
#   sync-music-to-nas.sh all          # library + albums + takeout
#   sync-music-to-nas.sh dedupe       # remove known redundant NAS folders only
#   sync-music-to-nas.sh dms-index    # rebuild + upload clevos-dms Library index, restart dms
#
set -euo pipefail

HOST="${NAS_HOST:-ari@10.0.0.109}"
REMOTE_PUBLIC="${NAS_PUBLIC:-/share/CACHEDEV1_DATA/Public}"
LOCAL_HD="${LOCAL_HD:-/media/ari/HD}"
LOCAL_MUSIC="${LOCAL_MUSIC:-$LOCAL_HD/Music}"
LOG_DIR="${LOG_DIR:-$HOME/.local/share/clevos/music}"
LOG="$LOG_DIR/nas-music-sync.log"
PIDF="$LOG_DIR/nas-music-sync.pid"
STATE="$LOG_DIR/nas-music-sync.state"

mkdir -p "$LOG_DIR"
mkdir -p "$LOG_DIR"

# QNAP rsync is 3.0.x — no --info=; keep flags compatible with remote server.
RSYNC=(rsync -a --partial
  --exclude '.@__thumb/' --exclude '@Recycle/' --exclude '.DS_Store'
  --exclude 'slskd-downloads/' --exclude 'slskd-incomplete/'
  --exclude 'ytm-metadata-export/' --exclude '*.part' --exclude '*.!qB')

log() {
  # Prefer stdout (captured by nohup); fall back to append when interactive.
  local line
  line="$(printf '%s %s' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*")"
  printf '%s\n' "$line"
  if [[ -t 1 ]]; then
    printf '%s\n' "$line" >>"$LOG"
  fi
}

remote() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$HOST" "$@"; }

ensure_remote_dirs() {
  remote "mkdir -p '$REMOTE_PUBLIC/Music/Library' '$REMOTE_PUBLIC/Backup/ari'"
}

dedupe_nas() {
  log "dedupe: Independence Day (keep longer [1996] set, drop 14-track copy)"
  remote bash -s <<'EOS'
set -e
PUB=/share/CACHEDEV1_DATA/Public/Music
SHORT="$PUB/Independence Day"
LONG="$PUB/Independence Day[1996]Soundtrack[David Arnold]"
if [ -d "$SHORT" ] && [ -d "$LONG" ]; then
  n1=$(find "$SHORT" -type f \( -iname '*.mp3' -o -iname '*.flac' \) | wc -l)
  n2=$(find "$LONG" -type f \( -iname '*.mp3' -o -iname '*.flac' \) | wc -l)
  echo "short=$n1 long=$n2"
  if [ "$n2" -ge "$n1" ]; then
    rm -rf "$SHORT"
    mv "$LONG" "$PUB/Independence Day"
    echo "kept Independence Day ($n2 tracks)"
  else
    rm -rf "$LONG"
    echo "kept Independence Day ($n1 tracks)"
  fi
else
  echo "no Independence Day pair to dedupe"
fi
# Prefer extracted audio over a leftover zip if both exist later; leave zip for now.
EOS
}

sync_library() {
  log "batch library → $REMOTE_PUBLIC/Music/Library"
  # One artist folder at a time so a stall does not redo the whole tree.
  local artists=()
  mapfile -t artists < <(find "$LOCAL_MUSIC/Library" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort)
  local i=0 total=${#artists[@]}
  for artist in "${artists[@]}"; do
    i=$((i + 1))
    log "library [$i/$total] $artist"
    "${RSYNC[@]}" "$LOCAL_MUSIC/Library/$artist/" \
      "$HOST:$REMOTE_PUBLIC/Music/Library/$artist/"
  done
  log "library done ($total artists)"
}

sync_loose_albums() {
  log "batch loose albums → $REMOTE_PUBLIC/Music/"
  local dirs=()
  mapfile -t dirs < <(
    find "$LOCAL_MUSIC" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort | while read -r n; do
      case "$n" in
        Library|slskd-downloads|slskd-incomplete|ytm-metadata-export) continue ;;
        *) printf '%s\n' "$n" ;;
      esac
    done
  )
  local i=0 total=${#dirs[@]}
  for name in "${dirs[@]}"; do
    i=$((i + 1))
    log "album [$i/$total] $name"
    "${RSYNC[@]}" "$LOCAL_MUSIC/$name/" \
      "$HOST:$REMOTE_PUBLIC/Music/$name/"
  done
  # loose files at Music root (e.g. Scene 7 ogg)
  local files=()
  mapfile -t files < <(find "$LOCAL_MUSIC" -mindepth 1 -maxdepth 1 -type f \( -iname '*.mp3' -o -iname '*.flac' -o -iname '*.ogg' -o -iname '*.m4a' \) -printf '%f\n' | sort)
  for f in "${files[@]:-}"; do
    [[ -z "$f" ]] && continue
    log "file $f"
    "${RSYNC[@]}" "$LOCAL_MUSIC/$f" "$HOST:$REMOTE_PUBLIC/Music/"
  done
  log "loose albums done ($total dirs)"
}

# OC ReMix files from ocremix-download.py. clevos-dms serves Public/OCRemix/<file>
# before falling back to the public mirrors. Never part of the Bunny upload.
sync_ocremix() {
  local src="$LOCAL_HD/OCRemix"
  if [[ ! -d "$src" ]]; then
    log "ocremix source missing: $src"
    return 1
  fi
  log "ocremix $(find "$src" -name '*.mp3' | wc -l) files → $REMOTE_PUBLIC/OCRemix"
  remote "mkdir -p '$REMOTE_PUBLIC/OCRemix'"
  "${RSYNC[@]}" "$src/" "$HOST:$REMOTE_PUBLIC/OCRemix/"
  log "ocremix done"
}

# VGMix archive MP3s for NobiServ. Low priority and rate limited so a broadcast
# running on the NAS keeps its disk and network time. Audio stays on the LAN:
# this never touches the Bunny upload or the dms index.
sync_vgmix() {
  local src="$LOCAL_MUSIC/VGMixArchive"
  if [[ ! -d "$src" ]]; then
    log "vgmix source missing: $src"
    return 1
  fi
  log "vgmix $(find "$src" -name '*.mp3' | wc -l) files → $REMOTE_PUBLIC/Music/VGMixArchive"
  remote "mkdir -p '$REMOTE_PUBLIC/Music/VGMixArchive'"
  nice -n 19 ionice -c3 "${RSYNC[@]}" --bwlimit="${NAS_BWLIMIT:-15000}" \
    --rsync-path='ionice -c3 rsync' --include '*/' --include '*.mp3' --exclude '*' \
    "$src/" "$HOST:$REMOTE_PUBLIC/Music/VGMixArchive/"
  log "vgmix done"
}

sync_takeout() {
  local src="$LOCAL_HD/Backup/ari/GoogleTakeout/Backup/takeout-20261203/extracted/Takeout/YouTube and YouTube Music/music (library and uploads)"
  local dest_rel="Backup/ari/GoogleTakeout/Backup/takeout-20261203/extracted/Takeout/YouTube and YouTube Music/music (library and uploads)"
  if [[ ! -d "$src" ]]; then
    log "takeout source missing: $src"
    return 1
  fi
  log "batch takeout (~43G) → $REMOTE_PUBLIC/$dest_rel"
  remote "mkdir -p '$REMOTE_PUBLIC/$dest_rel'"
  # Alphabetical batches by first letter / digit to keep chunks restartable.
  local batches=(0 1 2 3 4 5 6 7 8 9 A B C D E F G H I J K L M N O P Q R S T U V W X Y Z other)
  for b in "${batches[@]}"; do
    log "takeout batch $b"
    if [[ "$b" == "other" ]]; then
      # Non-alnum filenames (CJK etc.). Use relative names only — absolute
      # paths in --files-from double up against the transfer root.
      remote "mkdir -p '$REMOTE_PUBLIC/$dest_rel'"
      (
        cd "$src" || exit 0
        find . -maxdepth 1 -type f ! -name './[0-9A-Za-z]*' -printf '%P\0' 2>/dev/null \
          | "${RSYNC[@]}" --files-from=- --from0 ./ "$HOST:$REMOTE_PUBLIC/$dest_rel/"
      ) || true
    else
      # rsync include filter for this initial character
      "${RSYNC[@]}" \
        --include="${b}*" --include="${b,,}*" \
        --exclude='*' \
        "$src/" "$HOST:$REMOTE_PUBLIC/$dest_rel/" || true
    fi
  done
  # Final catch-up pass (anything missed by include filters)
  log "takeout catch-up pass"
  "${RSYNC[@]}" "$src/" "$HOST:$REMOTE_PUBLIC/$dest_rel/"
  log "takeout done"
}

# clevos-dms reads library-index.jsonl only at startup; rebuild with the curated
# Library scanned in, upload, and restart dms so new albums appear under Library.
refresh_dms_index() {
  local builder tip tmp
  builder="$(cd "$(dirname "$0")/../nobiserv-hub/dms" && pwd)/build-library-index.py"
  tip="${CLEVOS_MUSIC_TIP:-$HOME/dev/relay/clevos-music}"
  tmp="$(mktemp --suffix=.jsonl)"
  if [[ ! -d "$tip/data" ]]; then
    log "dms index: no catalog tip at $tip — skipped"
    return 0
  fi
  log "dms index: rebuild (catalog browse + Music/Library)"
  ocr_tip="${CLEVOS_OCREMIX_TIP:-$HOME/dev/relay/clevos-ocremix}"
  vgm_tip="${CLEVOS_VGM_TIP:-$HOME/dev/relay/clevos-vgm}"
  chip_tip="${CLEVOS_CHIP_TIP:-$HOME/dev/relay/clevos-chip}"
  if { [[ -d "$ocr_tip/data" ]] && compgen -G "$ocr_tip/data/*/meta.yaml" >/dev/null; } \
    || { [[ -d "$vgm_tip/data" ]] && compgen -G "$vgm_tip/data/*/meta.yaml" >/dev/null; } \
    || { [[ -d "$chip_tip/data" ]] && compgen -G "$chip_tip/data/*/meta.yaml" >/dev/null; }; then
    python3 "$(dirname "$0")/merge-browse.py" --main "$tip" --ocr "$ocr_tip" --vgm "$vgm_tip" --chip "$chip_tip" | while read -r l; do log "dms index: $l"; done
  else
    python3 "$(dirname "$0")/build-browse-index.py" --repo "$tip" | while read -r l; do log "dms index: $l"; done
  fi
  python3 "$builder" "$tip" --scan "$LOCAL_MUSIC/Library:Music/Library" --out "$tmp" | while read -r l; do log "dms index: $l"; done
  # Scanned Library rows have no meta.yaml; push their bytes so the DMS Bunny fallback can serve them.
  python3 "$(dirname "$0")/upload-bunny.py" --index "$tmp" | while read -r l; do log "dms index: bunny $l"; done || true
  scp -q -O "$tmp" "$HOST:clevos-hub/tips/clevos-music/library-index.jsonl.new"
  rm -f "$tmp"
  remote 'cd ~/clevos-hub && mv -f tips/clevos-music/library-index.jsonl.new tips/clevos-music/library-index.jsonl \
    && { kill "$(cat state/dms.pid)" 2>/dev/null; sleep 2; bin/start-hub.sh >/dev/null 2>&1; bin/hubctl.sh status | grep dms; }' \
    | while read -r l; do log "dms index: $l"; done
}

cmd="${1:-library+albums}"
case "$cmd" in
  -h|--help) sed -n '1,20p' "$0"; exit 0 ;;
esac

if [[ -f "$PIDF" ]] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
  echo "already running pid=$(cat "$PIDF") — see $LOG" >&2
  exit 1
fi
echo $$ >"$PIDF"
trap 'rm -f "$PIDF"' EXIT

ensure_remote_dirs
echo "started $(date -u +%Y-%m-%dT%H:%M:%SZ) cmd=$cmd" >"$STATE"

case "$cmd" in
  dedupe)
    dedupe_nas
    ;;
  library)
    sync_library
    refresh_dms_index
    ;;
  dms-index)
    refresh_dms_index
    ;;
  albums)
    sync_loose_albums
    dedupe_nas
    ;;
  takeout)
    sync_takeout
    ;;
  ocremix)
    sync_ocremix
    refresh_dms_index
    ;;
  vgmix)
    sync_vgmix
    ;;
  library+albums|"")
    sync_library
    sync_loose_albums
    dedupe_nas
    refresh_dms_index
    ;;
  all)
    sync_library
    sync_loose_albums
    dedupe_nas
    sync_takeout
    sync_ocremix
    refresh_dms_index
    ;;
  *)
    echo "unknown command: $cmd" >&2
    exit 2
    ;;
esac

echo "finished $(date -u +%Y-%m-%dT%H:%M:%SZ) cmd=$cmd" >"$STATE"
log "OK $cmd"
