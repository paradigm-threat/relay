#!/bin/sh
# BusyBox-friendly schedule apply (no Python). Writes state/active_plan.json.
# Modes from automation.json for this server id.
set -e
HUB="${CLEVOS_HUB_ROOT:-$HOME/clevos-hub}"
HOME_TIP="${CLEVOS_HOME_TIP:-$HUB/home}"
STATE="${CLEVOS_HUB_STATE:-$HUB/state}"
SERVER_ID="${CLEVOS_SERVER_ID:-$(hostname 2>/dev/null | cut -d. -f1 | tr 'A-Z' 'a-z')}"
SERVER_ID=$(echo "$SERVER_ID" | tr 'A-Z' 'a-z')
AUTO="$HOME_TIP/hooks/client/fleet/automation.json"
DAY="$HOME_TIP/hooks/client/schedules/day.md"
mkdir -p "$STATE"

cmd="${1:-apply}"
if [ "$cmd" = "strip" ]; then
  rm -f "$STATE/active_plan.json" "$STATE/schedule_applied.json"
  echo strip >"$STATE/schedule_reload"
  echo "stripped $SERVER_ID"
  exit 0
fi
if [ "$cmd" = "show" ]; then
  if [ -f "$STATE/active_plan.json" ]; then cat "$STATE/active_plan.json"; else echo "no active plan"; fi
  exit 0
fi

if [ ! -f "$AUTO" ] || [ ! -f "$DAY" ]; then
  echo "missing automation or day.md — strip"
  rm -f "$STATE/active_plan.json" "$STATE/schedule_applied.json"
  echo strip >"$STATE/schedule_reload"
  exit 0
fi

# Extract mode for this server (simple grep/sed — JSON must keep server/mode on nearby lines)
MODE=$(awk -v id="$SERVER_ID" '
  /"server"/ {
    if ($0 ~ "\"" id "\"") { want=1; next }
  }
  want && /"mode"/ {
    gsub(/[",]/ "");
    for (i=1;i<=NF;i++) if ($i=="mode:") { print $(i+1); exit }
    # "mode": "broadcast"
    match($0, /:[[:space:]]*"[^"]+"/);
    s=substr($0,RSTART,RLENGTH);
    gsub(/^:[[:space:]]*"/,"",s); gsub(/"$/,"",s);
    print s; exit
  }
' "$AUTO")

if [ -z "$MODE" ]; then
  echo "server $SERVER_ID not assigned — strip"
  rm -f "$STATE/active_plan.json" "$STATE/schedule_applied.json"
  echo strip >"$STATE/schedule_reload"
  exit 0
fi

# Build a minimal JSON plan: blocks with at + playlist srcs (SomaFM preferred listing)
# shell + awk parser for ct-schedule
PLAN="$STATE/active_plan.json"
{
  echo "{"
  echo "  \"server\": \"$SERVER_ID\","
  echo "  \"mode\": \"$MODE\","
  echo "  \"schedule_path\": \"hooks/client/schedules/day.md\","
  echo "  \"blocks\": ["
  awk '
    BEGIN { first=1 }
    /<ct-schedule / {
      if (!first) print "    },";
      first=0;
      at=""; pick="first";
      if (match($0, /at="[^"]+"/)) { at=substr($0,RSTART+4,RLENGTH-5) }
      if (match($0, /pick="[^"]+"/)) { pick=substr($0,RSTART+6,RLENGTH-7) }
      printf "    {\n      \"at\": \"%s\",\n      \"pick\": \"%s\",\n      \"playlists\": [\n", at, pick
      plfirst=1
      next
    }
    /<ct-playlist / {
      title=""; src="";
      if (match($0, /title="[^"]*"/)) { title=substr($0,RSTART+7,RLENGTH-8) }
      if (match($0, /src="[^"]*"/)) { src=substr($0,RSTART+5,RLENGTH-6) }
      if (!plfirst) print "        },";
      plfirst=0;
      printf "        {\n          \"title\": \"%s\",\n          \"src\": \"%s\"\n", title, src
      next
    }
    /<\/ct-schedule>/ {
      if (!plfirst) print "        }";
      print "      ]"
      # close object after next schedule or END
      pending=1
      next
    }
    END {
      if (!first) print "    }";
    }
  ' "$DAY"
  echo "  ]"
  echo "}"
} >"$PLAN.tmp"

# Fix trailing commas clumsily: ensure valid-enough JSON for house_radio.sh
mv "$PLAN.tmp" "$PLAN"
# fingerprint
FP=$(cksum "$DAY" "$AUTO" 2>/dev/null | awk '{s=s $1} END{print s}')
echo "$FP" >"$STATE/schedule_reload"
cp "$PLAN" "$STATE/schedule_applied.json"
echo "applied schedule for $SERVER_ID mode=$MODE"
exit 0
