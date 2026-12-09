#!/bin/sh
# Disable QTS content Web + prefer SSH admin. Run as root on NobiServ.
# Rare firmware/App Center: ./qts-web-on.sh then flip off again.
#
# Install: copy to /etc/config/qts-web-off.sh and call from keep_services / autorun.
set -e
LOG="${LOG:-/var/log/keep_services.log}"
log() { echo "[$(date '+%F %T')] qts-web-off: $*" >> "$LOG" 2>/dev/null || echo "$*"; }

UL=/etc/config/uLinux.conf
QPKG=/etc/config/qpkg.conf

# Content Web Server (QWEB) — stop listening on :80
if [ -x /etc/init.d/Qthttpd.sh ]; then
  /etc/init.d/Qthttpd.sh stop >/dev/null 2>&1 || true
  log "Qthttpd stop"
fi
if [ -x /etc/init.d/stunnel.sh ]; then
  # leave stunnel if SSH/other needs it; admin HTTPS often 443 via stunnel+apache
  :
fi

# Prefer QWEB Enable=FALSE when getcfg/setcfg exist
if [ -x /sbin/setcfg ]; then
  /sbin/setcfg QWEB Enable 0 -f "$UL" 2>/dev/null || \
    /sbin/setcfg System "Web Enable" FALSE -f "$UL" 2>/dev/null || true
  # Admin UI often "QTS Web" / apache — best-effort
  /sbin/setcfg QTSWeb Enable FALSE -f "$QPKG" 2>/dev/null || true
fi

# Kill common QTS httpd if still bound to :80
if netstat -tln 2>/dev/null | grep -q ':80 '; then
  for p in thttpd apache apache_proxy nginx; do
    killall "$p" 2>/dev/null || true
  done
  sleep 1
  if netstat -tln 2>/dev/null | grep -q ':80 '; then
    log "WARNING: something still on :80 — check before binding blobd"
  else
    log ":80 free"
  fi
else
  log ":80 already free"
fi

# Document flip-on path
MARK=/etc/config/clevos-qts-web.off
echo "off $(date -Iseconds 2>/dev/null || date)" > "$MARK" 2>/dev/null || true
log "QTS web off marker $MARK"
exit 0
