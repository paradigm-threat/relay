/**
 * ClevOS Fleet wallpaper / desktop hook — replaces Fleet HTML UI.
 * Mesh log = IRC #relay transcript (via room mount or MCP mesh_log mirror).
 * Embeds Inbox widget; nodes/resync via MCP (IRC-first).
 */
;(function (global) {
  'use strict'

  var RELAY_CH = '#relay'
  var OPS_URL_KEY = 'clevos.fleet.opsUrl'
  var DEFAULT_OPS = 'http://127.0.0.1:7780'

  function opsUrl() {
    try {
      var q = new URLSearchParams(location.search).get('ops')
      if (q) return q.replace(/\/$/, '')
      var ls = localStorage.getItem(OPS_URL_KEY)
      if (ls) return ls.replace(/\/$/, '')
    } catch (_) {}
    return DEFAULT_OPS
  }

  function mcpCall(tool, args) {
    var M = global.ClevertreeMcp
    if (M && typeof M.call === 'function') {
      return M.call(tool, args || {})
    }
    return Promise.resolve({ ok: false, error: 'mcp_unavailable' })
  }

  function fetchSnapshot() {
    return fetch(opsUrl() + '/api/snapshot', { credentials: 'omit' })
      .then(function (r) {
        return r.json()
      })
      .catch(function () {
        return null
      })
  }

  function openInbox() {
    try {
      if (global.clevosWm && typeof global.clevosWm.openApp === 'function') {
        global.clevosWm.openApp({ id: 'inbox', href: '/inbox/' })
        return
      }
    } catch (_) {}
    try {
      global.dispatchEvent(
        new CustomEvent('clevos:open-app', { detail: { id: 'inbox', href: '/inbox/' } })
      )
    } catch (_) {}
  }

  function openRelayRoom(hostEl) {
    if (!hostEl || !global.clevosRoomMount) return Promise.resolve()
    return global.clevosRoomMount.mount(hostEl, {
      context: 'fleet',
      id: 'fleet-mesh-log',
      channel: RELAY_CH,
      title: 'Mesh log',
      lockChannel: false,
      mount: { lockChannel: false },
    })
  }

  /**
   * Mount Fleet panel into wallpaper / desktop host.
   * @param {HTMLElement} el
   * @param {{ showInboxWidget?: boolean, showMeshLog?: boolean }} opts
   */
  function mount(el, opts) {
    opts = opts || {}
    if (!el) return Promise.reject(new Error('clevosFleetHook: element required'))
    el.classList.add('clevos-fleet-hook')
    el.innerHTML =
      '<div class="cv-fleet-panel" style="display:flex;flex-direction:column;gap:12px;padding:12px;min-height:0;height:100%">' +
      '<header style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
      '<strong>Fleet</strong>' +
      '<span data-role="fleet-status" class="cv-muted">…</span></header>' +
      '<div data-role="nodes" class="cv-fleet-nodes" style="font-size:13px"></div>' +
      '<div data-role="actions" style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="cv-btn" data-role="resync">IRC resync *</button>' +
      '<button type="button" class="cv-btn" data-role="refresh">Refresh</button>' +
      '</div>' +
      (opts.showInboxWidget !== false
        ? '<div data-role="inbox-widget-host"></div>'
        : '') +
      (opts.showMeshLog !== false
        ? '<div data-role="mesh-log" style="flex:1;min-height:160px;border:1px solid var(--cv-border,#344658);border-radius:8px;overflow:hidden">' +
          '<div data-role="mesh-log-fallback" style="padding:8px;font:12px/1.4 ui-monospace,monospace;overflow:auto;max-height:240px"></div>' +
          '<div data-role="mesh-log-room" style="display:none;height:100%"></div></div>'
        : '') +
      '</div>'

    var statusEl = el.querySelector('[data-role="fleet-status"]')
    var nodesEl = el.querySelector('[data-role="nodes"]')
    var logEl = el.querySelector('[data-role="mesh-log-fallback"]')

    function paintSnap(snap) {
      if (!snap) {
        if (statusEl) statusEl.textContent = 'ops unreachable · use IRC #' + RELAY_CH.slice(1)
        return
      }
      var nodes = snap.nodes || []
      var ok = 0
      nodes.forEach(function (n) {
        if (n && (n.ok || n.reachable || n.sync_ok)) ok++
      })
      if (statusEl) {
        statusEl.textContent =
          ok + '/' + nodes.length + ' nodes · log=IRC ' + RELAY_CH
      }
      if (nodesEl) {
        nodesEl.innerHTML = nodes
          .map(function (n) {
            var name = (n && (n.fqdn || n.host || n.name)) || '?'
            var st = n && (n.ok || n.reachable || n.sync_ok) ? 'ok' : 'drift'
            return '<div><code>' + name + '</code> · ' + st + '</div>'
          })
          .join('')
      }
      var ml = snap.mesh_log
      var lines = (ml && ml.lines) || []
      if (logEl && lines.length) {
        logEl.textContent = lines.slice(-40).join('\n')
      }
    }

    function refresh() {
      return Promise.all([
        fetchSnapshot(),
        mcpCall('fleet_snapshot', {}),
        mcpCall('mesh_log', { limit: 40 }),
      ]).then(function (pair) {
        var snap = pair[0]
        if (!snap && pair[1] && pair[1].ok) {
          snap = pair[1].snapshot || pair[1]
        }
        paintSnap(snap)
        if (logEl && pair[2] && pair[2].ok && Array.isArray(pair[2].log)) {
          logEl.textContent = pair[2].log
            .map(function (L) {
              return typeof L === 'string' ? L : JSON.stringify(L)
            })
            .join('\n')
        }
      })
    }

    el.querySelector('[data-role="refresh"]').onclick = function () {
      void refresh()
    }
    el.querySelector('[data-role="resync"]').onclick = function () {
      void mcpCall('irc_resync', { node: '*' }).then(function () {
        return refresh()
      })
    }

    var widgetHost = el.querySelector('[data-role="inbox-widget-host"]')
    if (widgetHost) {
      var loadWidget = function () {
        if (global.clevosInboxWidget && global.clevosInboxWidget.mount) {
          global.clevosInboxWidget.mount(widgetHost, { onOpen: openInbox })
          return Promise.resolve()
        }
        return new Promise(function (resolve, reject) {
          var s = document.createElement('script')
          s.src = '/assets/clevos-inbox-widget.js'
          s.onload = function () {
            if (global.clevosInboxWidget) {
              global.clevosInboxWidget.mount(widgetHost, { onOpen: openInbox })
            }
            resolve()
          }
          s.onerror = reject
          document.head.appendChild(s)
        }).catch(function () {
          widgetHost.innerHTML =
            '<button type="button" class="cv-btn" data-role="open-inbox">Inbox</button>'
          var b = widgetHost.querySelector('[data-role="open-inbox"]')
          if (b) b.onclick = openInbox
        })
      }
      void loadWidget()
    }

    return refresh()
  }

  global.clevosFleetHook = {
    mount: mount,
    openInbox: openInbox,
    openRelayRoom: openRelayRoom,
    RELAY_CHANNEL: RELAY_CH,
    opsUrl: opsUrl,
  }
})(typeof window !== 'undefined' ? window : globalThis)
