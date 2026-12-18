/**
 * ClevOS presentation profile — android-tv | android-device | web-default.
 * Sets data-clevos-profile on <html>/<body>, picks wallpaper form-factor, exposes API.
 * Query: ?profile=android-tv|android-device|web-default (also tv|device|web aliases).
 */
;(function (global) {
  var KEY = 'clevos.profile'

  function params() {
    try {
      return new URLSearchParams(global.location.search)
    } catch (e) {
      return new URLSearchParams()
    }
  }

  function normalize(raw) {
    var p = String(raw || '').toLowerCase()
    if (p === 'android-tv' || p === 'tv' || p === 'leanback') return 'android-tv'
    if (p === 'android-device' || p === 'android' || p === 'device' || p === 'nova') return 'android-device'
    if (p === 'web-default' || p === 'web' || p === 'desktop') return 'web-default'
    return ''
  }

  function uaLooksTv() {
    try {
      var ua = String((global.navigator && global.navigator.userAgent) || '').toLowerCase()
      return (
        ua.indexOf('android tv') >= 0 ||
        ua.indexOf('smart-tv') >= 0 ||
        ua.indexOf('smarttv') >= 0 ||
        ua.indexOf('googletv') >= 0 ||
        ua.indexOf('bravia') >= 0 ||
        ua.indexOf('aftb') >= 0 ||
        ua.indexOf('crkey') >= 0
      )
    } catch (e) {
      return false
    }
  }

  function uaLooksAndroid() {
    try {
      return String((global.navigator && global.navigator.userAgent) || '')
        .toLowerCase()
        .indexOf('android') >= 0
    } catch (e2) {
      return false
    }
  }

  // OS launchers (CLEVOS_HOST_MODE=1) start the browser with this user-agent
  // token. There is deliberately no query/storage override: a plain web tab
  // must never reach the local host bridge or show host/exit chrome.
  var HOST_TOKEN = 'clevos-host/'
  var LOOPBACK_MCP = 'http://127.0.0.1:8088'

  function hostMode() {
    try {
      return String((global.navigator && global.navigator.userAgent) || '')
        .toLowerCase()
        .indexOf(HOST_TOKEN) >= 0
    } catch (e) {
      return false
    }
  }

  /** OS named on the Exit button in app mode; '' when the host has no desktop to return to. */
  function hostOs() {
    if (!hostMode()) return ''
    var ua = ''
    try {
      ua = String(global.navigator.userAgent || '').toLowerCase()
    } catch (e) {}
    if (ua.indexOf('android') >= 0) return ''
    if (ua.indexOf('windows') >= 0) return 'Windows'
    if (ua.indexOf('mac os') >= 0 || ua.indexOf('macintosh') >= 0) return 'macOS'
    return 'Ubuntu'
  }

  function stripBase(u) {
    return String(u || '')
      .replace(/\/$/, '')
      .replace(/\/api\/mcp\/clevos-os$/i, '')
  }

  /** Gateway origin for /api/mcp/clevos-os: same-origin on web, local gateway (or override) in host mode. */
  function mcpBase() {
    if (!hostMode()) {
      try {
        return global.location.origin
      } catch (e) {
        return ''
      }
    }
    try {
      var q = params().get('mcp')
      if (q) return stripBase(q)
      var stored =
        localStorage.getItem('clevosMcpBase') || localStorage.getItem('clevos.si.mcpUrl')
      if (stored) return stripBase(stored)
    } catch (e2) {}
    return LOOPBACK_MCP
  }

  function loadHostBridge() {
    if (!hostMode() || typeof document === 'undefined') return
    if (document.querySelector('script[data-clevos-host-bridge]')) return
    var s = document.createElement('script')
    s.src = '/assets/clevos-host-bridge.js'
    s.defer = true
    s.setAttribute('data-clevos-host-bridge', '1')
    ;(document.head || document.documentElement).appendChild(s)
  }

  /** Mark <html>, then remove host-only chrome (web) or label it for the launching OS (app mode). */
  function applyHost(root) {
    root = root || document
    var on = hostMode()
    try {
      if (on) document.documentElement.setAttribute('data-clevos-host', '1')
      else document.documentElement.removeAttribute('data-clevos-host')
    } catch (e) {}
    var os = hostOs()
    var nodes = root.querySelectorAll('[data-host-only]')
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i]
      var needsOs = n.hasAttribute('data-exit-ubuntu')
      if (!on || (needsOs && !os)) {
        if (n.parentNode) n.parentNode.removeChild(n)
      }
    }
    if (os) {
      var exits = root.querySelectorAll('[data-exit-ubuntu]')
      for (var j = 0; j < exits.length; j++) exits[j].textContent = 'Exit to ' + os
    }
    if (on) loadHostBridge()
  }

  function detect() {
    var q = normalize(params().get('profile'))
    if (q) return q
    try {
      var stored = normalize(localStorage.getItem(KEY))
      if (stored) return stored
    } catch (e) {}
    if (uaLooksTv()) return 'android-tv'
    if (uaLooksAndroid()) return 'android-device'
    return 'web-default'
  }

  function formFactor(profile) {
    if (profile === 'android-tv') return 'tv'
    if (profile === 'android-device') return 'mobile'
    return 'desktop'
  }

  function apply(profile) {
    var p = normalize(profile) || detect()
    try {
      document.documentElement.setAttribute('data-clevos-profile', p)
      if (document.body) document.body.setAttribute('data-clevos-profile', p)
      document.documentElement.setAttribute('data-clevos-form', formFactor(p))
      document.documentElement.classList.toggle('cv-profile-tv', p === 'android-tv')
      document.documentElement.classList.toggle('cv-profile-device', p === 'android-device')
      document.documentElement.classList.toggle('cv-profile-web', p === 'web-default')
    } catch (e) {}
    try {
      if (params().get('profile')) localStorage.setItem(KEY, p)
    } catch (e2) {}
    try {
      global.dispatchEvent(new CustomEvent('clevos:profile', { detail: { profile: p } }))
    } catch (e3) {}
    return p
  }

  function weatherStub(root) {
    root = root || document
    if (root.querySelector('[data-clevos-weather]')) return
    var host = root.querySelector('.cv-desktop-scroll') || root.querySelector('.cv-hero')
    if (!host || !host.parentNode) return
    var profile = detect()
    if (profile === 'web-default') return
    var el = document.createElement('section')
    el.className = 'cv-weather-widget'
    el.setAttribute('data-clevos-weather', '1')
    el.innerHTML =
      '<div class="cv-weather-inner">' +
      '<div><p class="cv-eyebrow">Weather</p><p class="cv-weather-temp">72° · Partly cloudy</p>' +
      '<p class="cv-muted">Example city · stub until clevosHost.weather</p></div>' +
      '<img src="/assets/ux-kit/assets/icons/weather.svg" alt="" width="48" height="48" />' +
      '</div>'
    if (host.classList && host.classList.contains('cv-hero')) {
      host.parentNode.insertBefore(el, host.nextSibling)
    } else {
      host.insertBefore(el, host.firstChild)
    }
  }

  function reshapeHome() {
    var p = detect()
    apply(p)
    applyHost(document)
    var body = document.body
    if (!body) return
    body.classList.toggle('clevos-desktop', p === 'web-default')
    body.classList.toggle('clevos-tv', p === 'android-tv')
    body.classList.toggle('clevos-device', p === 'android-device')
    weatherStub(document)
    // Brand wordmark
    try {
      document.querySelectorAll('.cv-brand span, .cv-hero h1').forEach(function (n) {
        if (n && /clevos/i.test(n.textContent) && n.textContent.trim().toLowerCase() === 'clevos') {
          n.textContent = 'ClevOS'
        }
      })
      if (document.title && document.title.toLowerCase() === 'clevos') document.title = 'ClevOS'
    } catch (e) {}
  }

  global.clevosProfile = {
    detect: detect,
    apply: apply,
    normalize: normalize,
    formFactor: formFactor,
    reshapeHome: reshapeHome,
    hostMode: hostMode,
    hostOs: hostOs,
    mcpBase: mcpBase,
    applyHost: applyHost,
  }

  if (typeof document !== 'undefined') {
    // Inner pages (apps, settings) load this with data-apply="host": host gating only, no home reshape.
    var me = document.currentScript
    var run =
      me && me.getAttribute('data-apply') === 'host'
        ? function () {
            applyHost(document)
          }
        : reshapeHome
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', run)
    } else {
      run()
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
