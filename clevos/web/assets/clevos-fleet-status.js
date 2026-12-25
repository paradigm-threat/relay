/**
 * Fleet status for the desktop (no Fleet window needed).
 * Sets <html data-fleet-status="offline|ok|error"> — the Fleet tile dot is CSS on that.
 * Source order matches the Fleet app and tray hook: relay-ops loopback (app mode only), then
 * public chat MCP.
 */
;(function (global) {
  'use strict'

  var POLL_MS = 60000
  var DEFAULT_OPS = 'http://127.0.0.1:7780'
  var DEFAULT_CHAT_API = 'https://api.clevertree.chat'

  function pref(key, dflt) {
    try {
      var v = localStorage.getItem(key)
      if (v) return v.replace(/\/$/, '')
    } catch (_) {}
    return dflt
  }

  // relay-ops is a local service: loopback only in OS app mode (clevos-host/1 user agent).
  function hostMode() {
    try {
      return /clevos-host\//.test(navigator.userAgent || '')
    } catch (_) {
      return false
    }
  }

  function allowOps(u) {
    if (!u) return ''
    if (!hostMode() && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(u)) return ''
    return u
  }

  function timeout(p, ms) {
    return Promise.race([
      p,
      new Promise(function (resolve) {
        setTimeout(function () {
          resolve(null)
        }, ms)
      }),
    ])
  }

  function loadSnapshot() {
    var ops = allowOps(pref('clevos.fleet.opsUrl', DEFAULT_OPS))
    return timeout(
      (ops ? fetch(ops + '/api/snapshot', { credentials: 'omit' }) : Promise.reject(new Error('no_ops')))
        .then(function (r) {
          return r.ok ? r.json() : null
        })
        .catch(function () {
          return null
        }),
      4000
    ).then(function (snap) {
      if (snap) return snap
      return timeout(
        fetch(pref('clevos.chat.apiBase', DEFAULT_CHAT_API) + '/mcp', {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: 'fleet_snapshot', arguments: {} }),
        })
          .then(function (r) {
            return r.json()
          })
          .then(function (j) {
            return j && j.ok !== false ? j.snapshot || null : null
          })
          .catch(function () {
            return null
          }),
        8000
      )
    })
  }

  function statusOf(snap) {
    var H = global.clevosFleetHook
    if (H && typeof H.fleetStatus === 'function') return H.fleetStatus(snap)
    if (!snap) return 'offline'
    if (snap.fleet_status === 'error' || snap.last_error) return 'error'
    var nodeState = H && typeof H.nodeState === 'function' ? H.nodeState : function (n) {
      if (n && typeof n.state === 'string' && n.state) return n.state
      if (!(n && (n.healthy || n.ok || n.reachable))) return 'down'
      if (n.sync_ok === false) return 'drift'
      if (n.index_ok === false) return 'index'
      if (n.ownership_bad_repos && n.ownership_bad_repos.length) return 'ownership'
      return 'ok'
    }
    var bad = (snap.nodes || []).some(function (n) {
      return nodeState(n) !== 'ok'
    })
    if (bad) return 'error'
    var svcDown = (snap.services || []).some(function (s) {
      return s && !s.ok
    })
    return svcDown ? 'error' : 'ok'
  }

  function apply(status) {
    var root = document.documentElement
    if (root.getAttribute('data-fleet-status') === status) return
    root.setAttribute('data-fleet-status', status)
  }

  function tick() {
    return loadSnapshot().then(function (snap) {
      apply(statusOf(snap))
    })
  }

  global.addEventListener('clevos:fleet-status', function (ev) {
    if (ev && ev.detail && ev.detail.status) apply(ev.detail.status)
  })
  apply('offline')
  void tick()
  setInterval(function () {
    if (document.visibilityState !== 'hidden') void tick()
  }, POLL_MS)

  global.clevosFleetStatus = { refresh: tick }
})(typeof window !== 'undefined' ? window : globalThis)
