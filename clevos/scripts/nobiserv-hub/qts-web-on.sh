#!/bin/sh
# Briefly re-enable QTS Web for App Center / firmware. SSH ops preferred.
set -e
LOG="${LOG:-/var/log/keep_services.log}"
log() { echo "[$(date '+%F %T')] qts-web-on: $*" >> "$LOG" 2>/dev/null || echo "$*"; }

UL=/etc/config/uLinux.conf
if [ -x /sbin/setcfg ]; then
  /sbin/setcfg QWEB Enable 1 -f "$UL" 2>/dev/null || \
    /sbin/setcfg System "Web Enable" TRUE -f "$UL" 2>/dev/null || true
fi
if [ -x /etc/init.d/Qthttpd.sh ]; then
  /etc/init.d/Qthttpd.sh start >/dev/null 2>&1 || true
  log "Qthttpd start"
fi
rm -f /etc/config/clevos-qts-web.off 2>/dev/null || true
log "QTS web on — remember to run qts-web-off.sh after firmware/App Center"
exit 0
