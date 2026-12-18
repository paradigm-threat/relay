/**
 * Host (app) mode for ClevOS client-hook shells.
 * On only when an OS launcher (CLEVOS_HOST_MODE=1) started the browser with the
 * `clevos-host/` user-agent token. No query/storage override: a plain web tab
 * never loads the host bridge or shows host / Exit chrome.
 * Mirrors clevosProfile.hostMode() / hostOs() in assets/clevos-profile.js.
 */
function str(v) {
  if (v === null) return ''
  if (typeof v === 'string') return v
  return ''
}

function ua() {
  try {
    var nav = globalThis.navigator
    if (nav) return str(nav.userAgent || '').toLowerCase()
  } catch (e) {}
  return ''
}

function attrHost() {
  try {
    if (
      document &&
      document.documentElement &&
      typeof document.documentElement.getAttribute === 'function'
    ) {
      return document.documentElement.getAttribute('data-clevos-host') === '1'
    }
  } catch (e) {}
  return false
}

export function hostMode() {
  if (attrHost()) return true
  return ua().indexOf('clevos-host/') >= 0
}

/** OS named on the Exit button; '' when not in app mode or the host has no desktop to return to. */
export function hostOs() {
  if (!hostMode()) return ''
  var u = ua()
  if (u.indexOf('android') >= 0) return ''
  if (u.indexOf('windows') >= 0) return 'Windows'
  if (u.indexOf('mac os') >= 0 || u.indexOf('macintosh') >= 0) return 'macOS'
  return 'Ubuntu'
}

export default hostMode
