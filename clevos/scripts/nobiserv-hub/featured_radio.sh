#!/bin/sh
# Run the Relay featured radio worker on NobiServ. start-hub.sh does not start it.
# The stream opens only while featured-radio/on-air exists; remove that file to go off air.
set -eu
hub="${CLEVOS_HUB_ROOT:-$HOME/clevos-hub}"
station="$hub/featured-radio"
export PYTHONDONTWRITEBYTECODE=1
# QTS Python lacks part of the standard library; the local radio keeps the full set.
export PYTHONPATH="$hub/local-radio/Lib"
exec /usr/local/Python3/bin/python3 "$station/featured-radio.py" \
  --snapshot "$station/active/featured" --clearance "$station/active/clearance.json" \
  --media "${CLEVOS_DMS_HOUSE:-/share/CACHEDEV1_DATA/Public}" \
  --state "$station/state.json" --on-air "$station/on-air" \
  --bind "${CLEVOS_FEATURED_RADIO_BIND:-127.0.0.1}" --port 19082 \
  --ffmpeg /usr/bin/ffmpeg --encode
