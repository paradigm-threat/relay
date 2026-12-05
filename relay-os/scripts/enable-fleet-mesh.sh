#!/usr/bin/env bash
# Phase 10 stub — enable IRC / fleet mesh defaults for local Relay server profile.
# Full Ergo + peer discovery lands with gateway integration; this records the contract.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${RELAY_ENV_FILE:-$HOME/.config/clevos/relay.env}"
mkdir -p "$(dirname "$ENV_FILE")"

cat >>"$ENV_FILE" <<'EOF'
# clevos Phase 10 — SI fleet mesh (defaults)
RELAY_IRC_ENABLED=1
RELAY_IRC_MESH=1
RELAY_FLEET_CHANNEL=#relay
# RELAY_IRC_HOST=127.0.0.1
# RELAY_IRC_PORT=6667
# RELAY_IRC_ACCOUNT=
# RELAY_IRC_PASSWORD=
# RELAY_INFERENCE_CACHE=1
EOF

echo "Appended mesh defaults → $ENV_FILE"
echo "Source before gateway:  set -a; source $ENV_FILE; set +a"
echo "Docs: $ROOT/docs/FLEET_MESH.md"
echo "Chat expects IRC when mesh is on: $ROOT/docs/CHAT.md"
