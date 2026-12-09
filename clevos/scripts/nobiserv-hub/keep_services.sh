#!/bin/sh
# NobiServ keep-services — run at boot (delayed) and frequently via cron.
# 1) Kill unwanted QPKGs (incl. stock DLNA after clevos-dms cutover)
# 2) Keep clevos hub (blobd, Ergo, house-radio, sync-fetch, clevos-dms) up
# 3) Re-apply memory + Samba guest settings
#
# Install: /etc/config/keep_services.sh

LOG=/var/log/keep_services.log
ML_CONF=/etc/config/medialibrary.conf
QPKG_CONF=/etc/config/qpkg.conf

# Stock media / cloud apps stay OFF — DLNA is clevos-dms, not MultimediaConsole/QDMS
UNWANTED="HybridBackup Cinema28 PlexMediaServer VideoStationPro MultimediaConsole QDMS"

log() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

[ -d /share/CACHEDEV1_DATA ] || exit 0

# --- Memory tuning (firmware resets these) ---
sysctl -w vm.swappiness=10 >/dev/null 2>&1
sysctl -w vm.vfs_cache_pressure=50 >/dev/null 2>&1
mount -o remount,discard /share/CACHEDEV1_DATA 2>/dev/null

# --- Force-disable unwanted QPKGs (incl. stock DLNA) ---
for pkg in $UNWANTED; do
    en=$(/sbin/getcfg "$pkg" Enable -d FALSE -f "$QPKG_CONF" 2>/dev/null)
    st=$(qpkg_cli -s "$pkg" --output 2 2>/dev/null)
    case "$st" in
        *'"status_value": "enabled"'*|*'"enabled": "true"'*)
            log "Stopping/disabling unwanted: $pkg"
            qpkg_service stop "$pkg" >/dev/null 2>&1
            qpkg_service disable "$pkg" >/dev/null 2>&1
            ;;
    esac
    if [ "$en" = "TRUE" ]; then
        /sbin/setcfg "$pkg" Enable FALSE -f "$QPKG_CONF" 2>/dev/null
        log "Forced Enable=FALSE for $pkg in qpkg.conf"
    fi
done

# --- Stock DMS master switch OFF (clevos-dms owns :8200) ---
if [ -f "$ML_CONF" ]; then
    if ! awk '/^\[DMS\]/{d=1} /^\[/{if($0!="[DMS]")d=0} d&&/^ENABLE = 0/{f=1} END{exit f?0:1}' "$ML_CONF"; then
        awk '/^\[DMS\]/{d=1} /^\[/{if($0!="[DMS]")d=0} d&&/^ENABLE = 1/{sub(/1/,"0")} {print}' \
            "$ML_CONF" > /tmp/medialibrary.conf.new && mv /tmp/medialibrary.conf.new "$ML_CONF"
        log "Set [DMS] ENABLE=0 (clevos-dms)"
    fi
    awk '
/^\[TRANSCODESVR\]/ {s=1}
/^\[MyConvertServer\]/ {s=1}
/^\[/ {if ($0!="[TRANSCODESVR]" && $0!="[MyConvertServer]") s=0}
s && /^ENABLE = 1/ {sub(/1/,"0"); print; next}
{print}
' "$ML_CONF" > /tmp/medialibrary.conf.new && mv /tmp/medialibrary.conf.new "$ML_CONF"
fi

# --- Samba guest (Android SMB + some TV apps) ---
if [ -x /etc/config/smb_public_guest_patch.sh ]; then
    /etc/config/smb_public_guest_patch.sh >/dev/null 2>&1
fi

# --- clevos hub (blobd + Ergo + house-radio + sync-fetch + clevos-dms) ---
HUB_USER="${CLEVOS_HUB_USER:-ari}"
HUB_HOME=$(getent passwd "$HUB_USER" 2>/dev/null | cut -d: -f6)
[ -n "$HUB_HOME" ] || HUB_HOME="/share/CACHEDEV1_DATA/homes/$HUB_USER"
HUB_ROOT="${CLEVOS_HUB_ROOT:-$HUB_HOME/clevos-hub}"
if [ -x "$HUB_ROOT/bin/start-hub.sh" ]; then
    if [ -x /etc/config/qts-web-off.sh ]; then
        /etc/config/qts-web-off.sh >/dev/null 2>&1 || true
    fi
    if su - "$HUB_USER" -c "CLEVOS_HUB_ROOT=$HUB_ROOT $HUB_ROOT/bin/start-hub.sh" >/dev/null 2>&1; then
        log "clevos hub start-hub ok"
    else
        log "WARNING: clevos hub start-hub failed"
    fi
fi

# Warn if nothing on 8200 (clevos-dms should bind it)
if ! netstat -tln 2>/dev/null | grep -q ':8200 '; then
    log "WARNING: :8200 not listening — clevos-dms down?"
fi

exit 0
