/**
 * clevos Ubuntu host bridge client — Device apps list/launch + Exit to Ubuntu.
 * Talks to http://127.0.0.1:8765 (clevos-host-bridge.py).
 */
;(function (global) {
  var DEFAULT_BASE = 'http://127.0.0.1:8765'
  var KEY_BASE = 'clevos.hostBridgeBase'
  var lastOk = false
  var lastCount = 0

  function base() {
    try {
      var q = new URLSearchParams(location.search).get('bridge')
      if (q) return q.replace(/\/$/, '')
      var ls = localStorage.getItem(KEY_BASE)
      if (ls) return ls.replace(/\/$/, '')
    } catch (e) {}
    return DEFAULT_BASE
  }

  function setBase(url) {
    try {
      localStorage.setItem(KEY_BASE, String(url || DEFAULT_BASE).replace(/\/$/, ''))
    } catch (e) {}
  }

  function fetchJson(path, opts) {
    var url = base() + path
    var init = opts || {}
    init.credentials = 'omit'
    init.mode = 'cors'
    return fetch(url, init).then(function (r) {
      return r.json().then(function (j) {
        return { ok: r.ok, status: r.status, j: j }
      })
    })
  }

  function health() {
    return fetchJson('/health')
      .then(function (res) {
        lastOk = !!(res.ok && res.j && res.j.ok)
        return lastOk
      })
      .catch(function () {
        lastOk = false
        return false
      })
  }

  function listDeviceApps(query) {
    var q = query ? '?q=' + encodeURIComponent(query) : ''
    return fetchJson('/apps' + q)
      .then(function (res) {
        if (!res.ok || !res.j || !res.j.apps) {
          lastOk = false
          lastCount = 0
          return []
        }
        lastOk = true
        lastCount = res.j.apps.length || 0
        return res.j.apps
      })
      .catch(function () {
        lastOk = false
        lastCount = 0
        return []
      })
  }

  function launchNative(nativeId, nativeHref) {
    var id = nativeId || ''
    if (nativeHref && String(nativeHref).indexOf('native:desktop:') === 0) {
      id = String(nativeHref).slice('native:desktop:'.length)
    } else if (String(id).indexOf('native:desktop:') === 0) {
      id = String(id).slice('native:desktop:'.length)
    }
    if (!id) return Promise.resolve({ ok: false, error: 'missing id' })
    return fetchJson('/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: id }),
    })
      .then(function (res) {
        return res.j || { ok: res.ok }
      })
      .catch(function (e) {
        return { ok: false, error: String(e && e.message ? e.message : e) }
      })
  }

  function exitToUbuntu() {
    return fetchJson('/exit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
      .then(function (res) {
        try {
          global.close()
        } catch (e) {}
        return res.j || { ok: res.ok }
      })
      .catch(function () {
        try {
          global.close()
        } catch (e2) {}
        return {
          ok: false,
          message: 'Bridge unreachable — press Super or Alt+F4 to return to Ubuntu',
        }
      })
  }

  function paintChips(root) {
    root = root || document
    var chips = root.querySelectorAll('[data-host-bridge-chip]')
    var label = lastOk
      ? 'Host: ' + lastCount + ' apps'
      : 'Host bridge: off'
    chips.forEach(function (el) {
      el.textContent = label
      el.classList.toggle('si-chip-hit', lastOk)
      el.classList.toggle('si-chip-miss', !lastOk)
    })
  }

  function bindForm(root) {
    root = root || document
    health().then(function () {
      return listDeviceApps('')
    }).then(function () {
      paintChips(root)
    })
    var exits = root.querySelectorAll('[data-exit-ubuntu]')
    exits.forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.preventDefault()
        exitToUbuntu()
      })
    })
    var refresh = root.querySelectorAll('[data-host-bridge-refresh]')
    refresh.forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.preventDefault()
        listDeviceApps('').then(function () {
          paintChips(root)
          global.dispatchEvent(new CustomEvent('clevos:host-apps', { detail: { count: lastCount } }))
        })
      })
    })
  }

  function scheduleReplace(entries) {
    return fetchJson('/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: entries || [] }),
    }).catch(function () {
      return { ok: false }
    })
  }

  function consumeNativeFire() {
    var native = global.ClevosNative
    if (!native || typeof native.consumeScheduleFire !== 'function') return
    var id = native.consumeScheduleFire()
    if (id && typeof global.clevosScheduleFire === 'function') global.clevosScheduleFire(id)
  }

  function pollScheduleFire() {
    consumeNativeFire()
    return fetchJson('/schedule/pending')
      .then(function (res) {
        var id = res && res.j && res.j.id
        if (!id || typeof global.clevosScheduleFire !== 'function') return
        return global.clevosScheduleFire(id).then(function () {
          return fetchJson('/schedule/ack', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: id }),
          })
        })
      })
      .catch(function () {})
  }

  setInterval(pollScheduleFire, 15000)

  // Install clevosHost surface expected by shell openApp()
  var prev = global.clevosHost || {}
  global.clevosHost = Object.assign({}, prev, {
    scheduleReplace: scheduleReplace,
    listDeviceApps: listDeviceApps,
    launchNative: function (nativeId, nativeHref) {
      return launchNative(nativeId, nativeHref)
    },
    exitToUbuntu: exitToUbuntu,
    hostBridgeBase: base,
    setHostBridgeBase: setBase,
    hostBridgeOk: function () {
      return lastOk
    },
  })

  global.clevosHostBridge = {
    base: base,
    setBase: setBase,
    health: health,
    listDeviceApps: listDeviceApps,
    launchNative: launchNative,
    exitToUbuntu: exitToUbuntu,
    bindForm: bindForm,
    paintChips: paintChips,
    lastOk: function () {
      return lastOk
    },
    lastCount: function () {
      return lastCount
    },
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      bindForm(document)
    })
    // Also probe soon after script load (SPA may not fire DOMContentLoaded again)
    setTimeout(function () {
      health().then(function (ok) {
        if (ok) listDeviceApps('').then(function () {
          paintChips(document)
        })
        else paintChips(document)
      })
    }, 400)
  }
})(typeof window !== 'undefined' ? window : globalThis)
