#!/bin/sh
# NobiServ house radio — BusyBox sh + ffmpeg (no Python).
# Reads state/active_plan.json; prefers SomaFM/http; skips YouTube.
# RTP default: rtp://239.255.77.90:5011
HUB="${CLEVOS_HUB_ROOT:-$HOME/clevos-hub}"
STATE="${CLEVOS_HUB_STATE:-$HUB/state}"
PLAN="${STATE}/active_plan.json"
RTP_HOST="${CLEVOS_RADIO_HOST:-239.255.77.90}"
RTP_PORT="${CLEVOS_RADIO_PORT:-5011}"
FFMPEG="${FFMPEG:-ffmpeg}"
PIDF="${STATE}/ffmpeg-radio.pid"

minutes_now() {
  # BusyBox date
  H=$(date +%H)
  M=$(date +%M)
  echo $((10#$H * 60 + 10#$M))
}

parse_at() {
  # HH:MM → minutes
  echo "$1" | awk -F: '{print ($1*60)+$2}'
}

active_at() {
  # Print the latest block at= that is <= now (catch-up)
  now=$(minutes_now)
  best=""
  bestm=-1
  for at in $(grep '"at"' "$PLAN" 2>/dev/null | sed 's/.*"at": *"\([^"]*\)".*/\1/'); do
    m=$(parse_at "$at")
    if [ "$m" -le "$now" ] && [ "$m" -ge "$bestm" ]; then
      bestm=$m
      best=$at
    fi
  done
  # if before first block, use last of day (overnight) — prefer first for morning catch-up
  if [ -z "$best" ]; then
    best=$(grep '"at"' "$PLAN" | head -1 | sed 's/.*"at": *"\([^"]*\)".*/\1/')
  fi
  echo "$best"
}

# Collect playable srcs for block at=HH:MM into temp file
srcs_for_at() {
  at="$1"
  out="$2"
  : >"$out"
  # crude: from matching "at" until next "at" or end, collect src lines that are not youtube
  awk -v want="$at" '
    /"at"/ {
      cur="";
      if (match($0, /: *"([^"]+)"/, a)) cur=a[1];
      # BusyBox awk may lack match 3-arg — fallback:
    }
  ' "$PLAN" >/dev/null 2>&1
  # Portable awk:
  awk -v want="$at" '
    BEGIN { inb=0 }
    /"at"/ {
      line=$0
      sub(/.*"at": *"/, "", line)
      sub(/".*/, "", line)
      inb = (line == want)
      next
    }
    inb && /"src"/ {
      line=$0
      sub(/.*"src": *"/, "", line)
      sub(/".*/, "", line)
      if (line !~ /youtube\.com/ && line !~ /youtu\.be/) print line
    }
    inb && /"at"/ { }
  ' "$PLAN" >"$out"
}

pick_src() {
  file="$1"
  n=$(wc -l <"$file" | tr -d ' ')
  [ "$n" -gt 0 ] || return 1
  # random line (BusyBox-friendly)
  r=$(dd if=/dev/urandom bs=1 count=1 2>/dev/null | hexdump -e '1/1 "%u"' 2>/dev/null || date +%S)
  [ -z "$r" ] && r=$(date +%S)
  idx=$(( (r % n) + 1 ))
  sed -n "${idx}p" "$file"
}

to_http() {
  # QNAP stock ffmpeg has no HTTPS — force http ice URLs when possible
  echo "$1" | sed 's|^https://|http://|'
}

resolve_pls() {
  src="$1"
  case "$src" in
    *.pls|*somafm.com*)
      # Prefer http:// playlist so File*= entries are http ice URLs
      http_src=$(to_http "$src")
      tmp=$(mktemp /tmp/pls.XXXXXX 2>/dev/null || echo /tmp/pls.$$)
      if curl -fsSL --max-time 20 "$http_src" >"$tmp" 2>/dev/null || \
         curl -fsSL --max-time 20 "$src" >"$tmp" 2>/dev/null; then
        url=$(grep -i '^File' "$tmp" | head -1 | sed 's/^[^=]*=//')
        rm -f "$tmp"
        if [ -n "$url" ]; then
          to_http "$url"
          return 0
        fi
      fi
      rm -f "$tmp"
      to_http "$src"
      ;;
    *)
      to_http "$src"
      ;;
  esac
}

stop_ff() {
  if [ -f "$PIDF" ]; then
    kill "$(cat "$PIDF")" 2>/dev/null || true
    rm -f "$PIDF"
  fi
}

start_ff() {
  url="$1"
  title="$2"
  stop_ff
  url=$(to_http "$url")
  echo "broadcasting rtp://${RTP_HOST}:${RTP_PORT} ${title} (${url})" >"${STATE}/radio_announce.txt"
  # QNAP ffmpeg: http ok; https needs curl pipe
  case "$url" in
    https://*)
      (
        curl -fsSL --max-time 3600 "$url" | \
          $FFMPEG -re -i pipe:0 -vn -c:a libmp3lame -b:a 128k -f rtp \
            "rtp://${RTP_HOST}:${RTP_PORT}"
      ) >>"${HUB}/logs/ffmpeg-radio.log" 2>&1 &
      ;;
    *)
      $FFMPEG -re -i "$url" -vn -c:a copy -f rtp "rtp://${RTP_HOST}:${RTP_PORT}" \
        >>"${HUB}/logs/ffmpeg-radio.log" 2>&1 &
      ;;
  esac
  echo $! >"$PIDF"
}

# Require broadcast mode
if [ ! -f "$PLAN" ]; then
  echo "no plan"; exit 0
fi
if ! grep -q '"mode": "broadcast"' "$PLAN" && ! grep -q '"mode":"broadcast"' "$PLAN"; then
  echo "not broadcast mode - idle"
  stop_ff
  exit 0
fi

mkdir -p "${HUB}/logs" "$STATE"
CURRENT=""
while true; do
  if [ ! -f "$PLAN" ]; then
    stop_ff
    sleep 5
    continue
  fi
  if ! grep -q broadcast "$PLAN"; then
    stop_ff
    sleep 5
    continue
  fi
  at=$(active_at)
  tmp=$(mktemp /tmp/srcs.XXXXXX 2>/dev/null || echo /tmp/srcs.$$)
  srcs_for_at "$at" "$tmp"
  src=$(pick_src "$tmp") || src=""
  rm -f "$tmp"
  if [ -z "$src" ]; then
    sleep 30
    continue
  fi
  url=$(resolve_pls "$src")
  key="${at}|${url}"
  alive=0
  if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
    alive=1
  fi
  if [ "$key" != "$CURRENT" ] || [ "$alive" -eq 0 ]; then
    start_ff "$url" "block-$at"
    CURRENT=$key
  fi
  sleep 5
done
