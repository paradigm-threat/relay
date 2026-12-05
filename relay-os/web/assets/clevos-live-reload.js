/**
 * Live CleverScript tip reload MVP — poll ETag/mtime of tip modules; soft reload.
 * Enable with ?live=1 or localStorage clevos.live=1 or hostname localhost.
 * @see docs/SHELL_HOOK.md
 */
;(function (global) {
  var PATHS = [
    '/hooks/client/get.jsx',
    '/hooks/client/chrome/Status.jsx',
    '/hooks/client/chrome/Dock.jsx',
    '/hooks/client/chrome/Wallpaper.jsx',
    '/apps.json',
  ]
  var INTERVAL_MS = 800
  var tags = Object.create(null)
  var timer = null
  var active = false

  function enabled() {
    try {
      if (localStorage.getItem('clevos.live') === '0') return false
      if (localStorage.getItem('clevos.live') === '1') return true
    } catch (e) {}
    try {
      var q = new URLSearchParams(location.search)
      if (q.get('live') === '1') return true
      if (q.get('live') === '0') return false
    } catch (e) {}
    var h = location.hostname
    return h === 'localhost' || h === '127.0.0.1'
  }

  function fingerprint(resp) {
    return (
      (resp.headers.get('etag') || '') +
      '|' +
      (resp.headers.get('last-modified') || '') +
      '|' +
      (resp.headers.get('content-length') || '')
    )
  }

  function softReload(path) {
    console.info('[clevos-live] change detected', path)
    global.dispatchEvent(new CustomEvent('clevos:tip-changed', { detail: { path: path } }))
    // Browser MVP: full page reload keeps static WM state simple.
    // Tip-host should invalidate module map instead.
    if (global.clevosLive && global.clevosLive.preferSoft && typeof global.clevosLive.onChange === 'function') {
      global.clevosLive.onChange(path)
      return
    }
    location.reload()
  }

  async function tick() {
    var i = 0
    while (i < PATHS.length) {
      var path = PATHS[i]
      try {
        var resp = await fetch(path, { method: 'HEAD', cache: 'no-store' })
        if (!resp.ok) {
          resp = await fetch(path, { method: 'GET', cache: 'no-store', headers: { Range: 'bytes=0-0' } })
        }
        if (resp.ok) {
          var fp = fingerprint(resp)
          if (tags[path] && tags[path] !== fp) {
            softReload(path)
            return
          }
          tags[path] = fp
        }
      } catch (e) {
        /* tip path may be missing on static-only park */
      }
      i = i + 1
    }
  }

  function start() {
    if (!enabled() || timer) return
    active = true
    global.clevosLive = global.clevosLive || {}
    global.clevosLive.active = true
    tick()
    timer = setInterval(tick, INTERVAL_MS)
  }

  function stop() {
    active = false
    if (timer) clearInterval(timer)
    timer = null
    if (global.clevosLive) global.clevosLive.active = false
  }

  global.clevosLive = {
    active: false,
    start: start,
    stop: stop,
    paths: PATHS,
    preferSoft: false,
    onChange: null,
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start)
    } else {
      start()
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
