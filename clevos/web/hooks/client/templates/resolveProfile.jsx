/**
 * Resolve presentation profile for ClevOS client-hook shells.
 * Allowed: android-tv | android-device | web-default
 */
function str(v) {
  if (v === null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return '' + v
  if (typeof v === 'boolean') {
    if (v) return 'true'
    return 'false'
  }
  return ''
}

function has(o, key) {
  if (!o || typeof o !== 'object') return false
  if (Object.keys(o).find((k) => k === key)) return true
  return false
}

function queryProfile() {
  try {
    if (!has(globalThis, 'location')) return ''
    var q = str(globalThis.location.search || '')
    if (!q || q.indexOf('profile=') < 0) return ''
    if (q.startsWith('?')) q = q.slice(1)
    var parts = q.split('&')
    var i = 0
    while (i < parts.length) {
      var pair = parts[i].split('=')
      if (pair[0] === 'profile') {
        return decodeURIComponent(str(pair[1] || '')).toLowerCase()
      }
      i = i + 1
    }
  } catch (e) {}
  return ''
}

function attrProfile() {
  try {
    if (
      document &&
      document.documentElement &&
      typeof document.documentElement.getAttribute === 'function'
    ) {
      return str(document.documentElement.getAttribute('data-clevos-profile') || '').toLowerCase()
    }
  } catch (e) {}
  return ''
}

function uaLooksTv() {
  try {
    var ua = ''
    if (has(globalThis, 'navigator')) ua = str(globalThis.navigator.userAgent || '')
    ua = ua.toLowerCase()
    if (ua.indexOf('android tv') >= 0) return true
    if (ua.indexOf('smart-tv') >= 0 || ua.indexOf('smarttv') >= 0) return true
    if (ua.indexOf('googletv') >= 0 || ua.indexOf('appletv') >= 0) return true
    if (ua.indexOf('bravia') >= 0 || ua.indexOf('aftb') >= 0) return true
    if (ua.indexOf('crkey') >= 0) return true
  } catch (e) {}
  return false
}

function uaLooksAndroid() {
  try {
    var ua = ''
    if (has(globalThis, 'navigator')) ua = str(globalThis.navigator.userAgent || '')
    return ua.toLowerCase().indexOf('android') >= 0
  } catch (e) {}
  return false
}

export function normalizeProfile(raw) {
  var p = str(raw || '').toLowerCase()
  if (p === 'android-tv' || p === 'tv' || p === 'leanback') return 'android-tv'
  if (p === 'android-device' || p === 'android' || p === 'device' || p === 'nova') return 'android-device'
  if (p === 'web-default' || p === 'web' || p === 'desktop') return 'web-default'
  return ''
}

export function resolveProfile() {
  var fromQ = normalizeProfile(queryProfile())
  if (fromQ) return fromQ
  var fromAttr = normalizeProfile(attrProfile())
  if (fromAttr) return fromAttr
  if (uaLooksTv()) return 'android-tv'
  if (uaLooksAndroid()) return 'android-device'
  return 'web-default'
}

export function applyProfileAttr(profile) {
  var p = normalizeProfile(profile) || 'web-default'
  try {
    if (
      document &&
      document.documentElement &&
      typeof document.documentElement.setAttribute === 'function'
    ) {
      document.documentElement.setAttribute('data-clevos-profile', p)
      document.body && document.body.setAttribute && document.body.setAttribute('data-clevos-profile', p)
    }
  } catch (e) {}
  return p
}

export default resolveProfile
