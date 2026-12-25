/**
 * ClevOS structured debug ring — console + host-bridge flush (OS app mode only).
 *
 * Enable: ?clevosDebug=1 | localStorage clevos.debug=1 | always stores warn+
 * API: window.clevosDebug.log/info/warn/error/dump/flush/diagnose/autoOpen
 */
;(function (global) {
  'use strict'

  var MAX = 400
  var KEY = 'clevos.debug'
  var ring = []
  var seq = 0
  var flushTimer = null
  var bridgeBase = 'http://127.0.0.1:8765'

  function enabled() {
    try {
      var q = new URLSearchParams(location.search)
      if (q.get('clevosDebug') === '1' || q.get('debug') === '1') return true
      if (localStorage.getItem(KEY) === '1') return true
    } catch (_) {}
    return false
  }

  function nowIso() {
    try {
      return new Date().toISOString()
    } catch (_) {
      return '' + Date.now()
    }
  }

  function push(level, scope, msg, data) {
    var entry = {
      id: ++seq,
      t: nowIso(),
      level: level,
      scope: scope || 'clevos',
      msg: String(msg || ''),
      data: data == null ? undefined : data,
    }
    ring.push(entry)
    if (ring.length > MAX) ring.shift()

    var line = '[' + entry.scope + '] ' + entry.msg
    var args = data !== undefined ? [line, data] : [line]
    if (level === 'error') console.error.apply(console, args)
    else if (level === 'warn') console.warn.apply(console, args)
    else if (enabled() || level === 'warn' || level === 'error') {
      if (level === 'info') console.info.apply(console, args)
      else console.debug.apply(console, args)
    }

    if (level === 'warn' || level === 'error' || enabled()) scheduleFlush()
    return entry
  }

  function scheduleFlush() {
    if (flushTimer) return
    flushTimer = setTimeout(function () {
      flushTimer = null
      flush()
    }, 250)
  }

  function dump(filterLevel) {
    if (!filterLevel) return ring.slice()
    var order = { debug: 0, info: 1, warn: 2, error: 3 }
    var min = order[filterLevel] || 0
    return ring.filter(function (e) {
      return (order[e.level] || 0) >= min
    })
  }

  // The host bridge (log sink, Device apps) only exists in OS app mode; a web tab never reaches it.
  function hostMode() {
    try {
      if (global.clevosProfile && typeof global.clevosProfile.hostMode === 'function') {
        return global.clevosProfile.hostMode()
      }
      return String(global.navigator.userAgent || '').toLowerCase().indexOf('clevos-host/') >= 0
    } catch (_) {
      return false
    }
  }

  function flush() {
    if (!hostMode()) return Promise.resolve({ ok: false, reason: 'web' })
    var batch = dump()
    if (!batch.length) return Promise.resolve({ ok: false, reason: 'empty' })
    var url = bridgeBase + '/debug/log'
    return fetch(url, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'clevos-debug',
        href: String(location.href || ''),
        userAgent: String(navigator.userAgent || ''),
        entries: batch.slice(-80),
      }),
    })
      .then(function (r) {
        return r.json().then(function (j) {
          return { ok: r.ok, j: j }
        })
      })
      .catch(function (e) {
        return { ok: false, error: String(e && e.message ? e.message : e) }
      })
  }

  function probe(url, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
    var t = setTimeout(function () {
      if (ctrl) ctrl.abort()
    }, timeoutMs || 4000)
    return fetch(url, {
      credentials: 'same-origin',
      signal: ctrl ? ctrl.signal : undefined,
    })
      .then(function (r) {
        clearTimeout(t)
        return { url: url, ok: r.ok, status: r.status }
      })
      .catch(function (e) {
        clearTimeout(t)
        return { url: url, ok: false, status: 0, error: String(e && e.message ? e.message : e) }
      })
  }

  function diagnose() {
    var findings = []
    var mounts = !!(global.clevosAppMounts && typeof global.clevosAppMounts.mount === 'function')
    var wm = !!(
      (global.clevosWM && typeof global.clevosWM.open === 'function') ||
      (global.clevosWm && typeof global.clevosWm.open === 'function')
    )
    var bridge = !!(global.clevosHostBridge && typeof global.clevosHostBridge.health === 'function')

    if (!mounts) findings.push({ code: 'mounts_missing', severity: 'error', msg: 'clevosAppMounts not loaded' })
    if (!wm) findings.push({ code: 'wm_missing', severity: 'error', msg: 'clevosWM not ready' })
    var host = hostMode()
    if (host && !bridge) {
      findings.push({ code: 'bridge_client_missing', severity: 'warn', msg: 'host bridge client missing' })
    }

    var paths = [
      '/apps.json',
      '/inbox/index.html',
      '/fleet/',
      '/apps/',
      '/assets/clevos-app-mounts.js',
      '/assets/components/inbox/clevos-inbox-element.js',
      '/assets/components/inbox/wasm/clevos_inbox.js',
      '/assets/components/inbox/wasm/clevos_inbox_bg.wasm',
      '/assets/ux-kit/assets/app-tiles/inbox-dark.svg',
    ]

    return Promise.all(paths.map(function (p) {
      return probe(p)
    })).then(function (results) {
      results.forEach(function (r) {
        if (!r.ok) {
          findings.push({
            code: 'asset_http_' + r.status,
            severity: r.status === 404 ? 'error' : 'warn',
            msg: r.url + ' → ' + (r.status || r.error || 'fail'),
            data: r,
          })
        }
      })

      var appsP = fetch('/apps.json', { credentials: 'same-origin' })
        .then(function (r) {
          if (!r.ok) throw new Error('apps.json ' + r.status)
          return r.json()
        })
        .then(function (data) {
          var ids = (data || []).map(function (a) {
            return a && a.id
          })
          ;['inbox', 'fleet', 'console', 'chat', 'notepad', 'finder', 'settings'].forEach(function (id) {
            if (ids.indexOf(id) < 0) {
              findings.push({
                code: 'apps_json_missing_' + id,
                severity: 'error',
                msg: 'apps.json missing id=' + id,
              })
            }
          })
          return ids
        })
        .catch(function (e) {
          findings.push({
            code: 'apps_json_unreadable',
            severity: 'error',
            msg: String(e && e.message ? e.message : e),
          })
          return []
        })

      var bridgeP = host && bridge
        ? global.clevosHostBridge.health().then(function (ok) {
            if (!ok) {
              findings.push({
                code: 'bridge_down',
                severity: 'warn',
                msg: 'host bridge health failed (Device apps unavailable)',
              })
            }
            return ok
          })
        : Promise.resolve(false)

      return Promise.all([appsP, bridgeP]).then(function (pair) {
        var report = {
          ok: findings.filter(function (f) {
            return f.severity === 'error'
          }).length === 0,
          mounts: mounts,
          wm: wm,
          hostMode: host,
          bridgeClient: bridge,
          bridgeOk: pair[1],
          appIds: pair[0],
          findings: findings,
          logWarnCount: dump('warn').length,
          href: String(location.href || ''),
          t: nowIso(),
        }
        push(report.ok ? 'info' : 'warn', 'diagnose', report.ok ? 'diagnose ok' : 'diagnose found issues', report)
        return report
      })
    })
  }

  function autoOpen(id) {
    id = id || 'inbox'
    var hrefMap = {
      inbox: '/inbox/index.html',
      fleet: '/inbox/index.html?view=fleet',
      apps: '/apps/',
      console: '/console/',
      chat: '/si-chat/',
      notepad: '/notepad/',
      finder: '/finder/',
      settings: '/settings/',
    }
    var href = hrefMap[id] || '/' + id + '/'
    push('info', 'autoOpen', 'opening ' + id, { href: href })
    var wmApi = global.clevosWM || global.clevosWm
    if (wmApi && typeof wmApi.open === 'function') {
      return Promise.resolve(
        wmApi.open({
          id: id,
          title: id,
          href: href,
          icon: id === 'inbox' ? '/assets/ux-kit/assets/app-tiles/inbox-dark.svg' : undefined,
        })
      ).then(function () {
        return diagnose()
      })
    }
    push('warn', 'autoOpen', 'WM unavailable; cannot open ' + id)
    return diagnose()
  }

  function setEnabled(on) {
    try {
      localStorage.setItem(KEY, on ? '1' : '0')
    } catch (_) {}
  }

  function boot() {
    push('info', 'debug', 'clevos-debug ready', { enabled: enabled(), href: String(location.href || '') })
    // Capture unexpected errors into the ring.
    try {
      global.addEventListener('error', function (ev) {
        push('error', 'window', ev && ev.message ? ev.message : 'error', {
          file: ev && ev.filename,
          line: ev && ev.lineno,
        })
      })
      global.addEventListener('unhandledrejection', function (ev) {
        var reason = ev && ev.reason
        push('error', 'promise', reason && reason.message ? reason.message : String(reason || 'rejection'))
      })
    } catch (_) {}

    if (enabled() || /[?&]clevosDiagnose=1/.test(String(location.search || ''))) {
      setTimeout(function () {
        diagnose().then(function (report) {
          if (!report.ok) {
            // Auto-retry mounts diagnose after scripts may still be deferring.
            setTimeout(function () {
              diagnose().then(flush)
            }, 1500)
          } else {
            flush()
          }
        })
      }, 800)
    }
  }

  global.clevosDebug = {
    enabled: enabled,
    setEnabled: setEnabled,
    log: function (scope, msg, data) {
      return push('debug', scope, msg, data)
    },
    info: function (scope, msg, data) {
      return push('info', scope, msg, data)
    },
    warn: function (scope, msg, data) {
      return push('warn', scope, msg, data)
    },
    error: function (scope, msg, data) {
      return push('error', scope, msg, data)
    },
    dump: dump,
    flush: flush,
    diagnose: diagnose,
    autoOpen: autoOpen,
    bridgeBase: function (v) {
      if (v) bridgeBase = String(v).replace(/\/$/, '')
      return bridgeBase
    },
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot)
  } else {
    boot()
  }
})(typeof window !== 'undefined' ? window : globalThis)
