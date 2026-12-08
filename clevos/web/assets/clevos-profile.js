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
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', reshapeHome)
    } else {
      reshapeHome()
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
