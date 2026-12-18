/**
 * Receiver mode — fleet share/cast/sync listener chrome.
 * Local tip state + optional SI MCP (`os_receiver_enter` / `leave`).
 */
;(function (global) {
  var KEY = 'clevos.receiver.mode'

  /** ClevOS gateway origin: same-origin on web; local gateway (or ?mcp= / stored override) in OS app mode. */
  function mcpBase() {
    var P = global.clevosProfile
    if (P && typeof P.mcpBase === 'function') return P.mcpBase()
    var host = false
    try {
      host = String(global.navigator.userAgent || '').toLowerCase().indexOf('clevos-host/') >= 0
    } catch (e) {}
    if (!host) return global.location.origin
    try {
      var q = new URLSearchParams(location.search).get('mcp')
      if (q) return q.replace(/\/$/, '').replace(/\/api\/mcp\/clevos-os$/i, '')
      var ls = localStorage.getItem('clevosMcpBase')
      if (ls) return ls.replace(/\/$/, '').replace(/\/api\/mcp\/clevos-os$/i, '')
    } catch (e2) {}
    return 'http://127.0.0.1:8088'
  }

  function getMode() {
    try {
      return localStorage.getItem(KEY) === 'receiver' ? 'receiver' : 'normal'
    } catch (e) {
      return 'normal'
    }
  }

  function setLocal(mode) {
    try {
      localStorage.setItem(KEY, mode === 'receiver' ? 'receiver' : 'normal')
    } catch (e) {}
    paint()
    try {
      global.dispatchEvent(
        new CustomEvent('clevos:receiver', { detail: { mode: getMode() } })
      )
    } catch (e2) {}
  }

  function paint(root) {
    root = root || document
    var mode = getMode()
    var on = mode === 'receiver'
    var chips = root.querySelectorAll('[data-receiver-chip]')
    for (var i = 0; i < chips.length; i++) {
      chips[i].textContent = on ? 'Receiver: on' : 'Receiver: off'
      chips[i].classList.toggle('si-chip-hit', on)
      chips[i].classList.toggle('si-chip-miss', !on)
    }
    var toggles = root.querySelectorAll('[data-receiver-toggle]')
    for (var j = 0; j < toggles.length; j++) {
      if (toggles[j].type === 'checkbox') toggles[j].checked = on
    }
  }

  function mcpCall(name, args) {
    var body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: name, arguments: args || {} },
    }
    return fetch(mcpBase() + '/api/mcp/clevos-os', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().then(function (j) {
        return { ok: r.ok, j: j }
      })
    })
  }

  function enter() {
    setLocal('receiver')
    return mcpCall('os_receiver_enter', { confirm: true }).catch(function () {
      return { ok: false }
    })
  }

  function leave() {
    setLocal('normal')
    return mcpCall('os_receiver_leave', {}).catch(function () {
      return { ok: false }
    })
  }

  function bindForm(root) {
    root = root || document
    paint(root)
    var toggles = root.querySelectorAll('[data-receiver-toggle]')
    for (var i = 0; i < toggles.length; i++) {
      toggles[i].addEventListener('change', function () {
        if (this.checked) enter()
        else leave()
      })
    }
  }

  global.clevosReceiver = {
    getMode: getMode,
    enter: enter,
    leave: leave,
    paint: paint,
    bindForm: bindForm,
  }

  function boot() {
    paint()
    bindForm()
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot)
  } else {
    boot()
  }
})(typeof window !== 'undefined' ? window : globalThis)
