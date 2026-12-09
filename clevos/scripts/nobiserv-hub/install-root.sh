#!/bin/sh
# Run as root on NobiServ to wire keep_services + QTS web-off.
#   sudo ~/clevos-hub/bin/install-root.sh
set -e
HUB_USER="${CLEVOS_HUB_USER:-ari}"
HUB_HOME=$(getent passwd "$HUB_USER" 2>/dev/null | cut -d: -f6)
[ -n "$HUB_HOME" ] || HUB_HOME="/share/CACHEDEV1_DATA/homes/$HUB_USER"
SRC="${1:-$HUB_HOME/clevos-hub/bin}"

cp -f "$SRC/qts-web-off.sh" /etc/config/qts-web-off.sh
cp -f "$SRC/qts-web-on.sh" /etc/config/qts-web-on.sh
chmod +x /etc/config/qts-web-off.sh /etc/config/qts-web-on.sh
/etc/config/qts-web-off.sh || true

# Merge hub re-arm into keep_services if not already present
if [ -f "$SRC/keep_services.sh" ]; then
  cp -f /etc/config/keep_services.sh /etc/config/keep_services.sh.bak.$(date +%Y%m%d%H%M) 2>/dev/null || true
  cp -f "$SRC/keep_services.sh" /etc/config/keep_services.sh
  chmod +x /etc/config/keep_services.sh
  echo "installed /etc/config/keep_services.sh"
fi

# Optional: bind tip HTTP on :80 via setcap or root wrapper
BLOBD="$HUB_HOME/clevos-hub/bin/clevos-blobd"
if [ -x "$BLOBD" ] && command -v setcap >/dev/null 2>&1; then
  setcap 'cap_net_bind_service=+ep' "$BLOBD" || true
fi

# Stop stock DLNA so clevos-dms can bind :8200
qpkg_service stop MultimediaConsole >/dev/null 2>&1 || true
qpkg_service stop QDMS >/dev/null 2>&1 || true
qpkg_service disable MultimediaConsole >/dev/null 2>&1 || true
qpkg_service disable QDMS >/dev/null 2>&1 || true

/etc/config/keep_services.sh || true
echo "Root install done. LG should see ClevOS Media on :8200"
echo "Flip QTS web on rarely: /etc/config/qts-web-on.sh"
