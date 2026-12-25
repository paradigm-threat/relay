/**
 * ClevOS Fleet — public read, granted write.
 *
 * Read (no login): relay-ops /api/snapshot when reachable (loopback fast path, app mode only),
 * else chat-host MCP fleet_snapshot over the same API as Chat. Mesh log is IRC
 * #relay via the shared room mount (guest-readable), with mesh_log as fallback.
 *
 * Write: shown only when the ClevOS SSO session holds `fleet.manage`
 * (relay-master/catalog/permissions.json). relay-ops re-checks every write.
 */
;(function (global) {
  'use strict'

  var RELAY_CH = '#relay'
  var OPS_URL_KEY = 'clevos.fleet.opsUrl'
  var CHAT_API_KEY = 'clevos.chat.apiBase'
  var DEFAULT_OPS = 'http://127.0.0.1:7780'
  var DEFAULT_CHAT_API = 'https://api.clevertree.chat'
  var GRANT_MANAGE = 'fleet.manage'
  var POLL_MS = 30000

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

  function opsUrl() {
    try {
      var q = new URLSearchParams(location.search).get('ops')
      if (q) return allowOps(q.replace(/\/$/, ''))
      var ls = localStorage.getItem(OPS_URL_KEY)
      if (ls) return allowOps(ls.replace(/\/$/, ''))
    } catch (_) {}
    return allowOps(DEFAULT_OPS)
  }

  function chatApi() {
    try {
      var ls = localStorage.getItem(CHAT_API_KEY)
      if (ls) return ls.replace(/\/$/, '')
    } catch (_) {}
    return DEFAULT_CHAT_API
  }

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise(function (resolve) {
        setTimeout(function () {
          resolve(null)
        }, ms)
      }),
    ])
  }

  /** Anonymous MCP read (public tools need no Bearer). */
  function publicMcp(tool, args) {
    return fetch(chatApi() + '/mcp', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: tool, arguments: args || {} }),
    })
      .then(function (r) {
        return r.json()
      })
      .catch(function () {
        return { ok: false, error: 'chat_api_unreachable' }
      })
  }

  function fetchOpsSnapshot() {
    if (!opsUrl()) return Promise.resolve(null)
    return withTimeout(
      fetch(opsUrl() + '/api/snapshot', { credentials: 'omit' })
        .then(function (r) {
          return r.ok ? r.json() : null
        })
        .catch(function () {
          return null
        }),
      4000
    )
  }

  /** Snapshot plus where it came from: `ops`, `mcp`, or null when both are down. */
  function fetchSnapshot() {
    return fetchOpsSnapshot().then(function (snap) {
      if (snap) return { snap: snap, source: 'ops' }
      return publicMcp('fleet_snapshot', {}).then(function (r) {
        if (r && r.ok !== false && r.snapshot) return { snap: r.snapshot, source: 'mcp' }
        return { snap: null, source: null }
      })
    })
  }

  function authHeaders() {
    var h = { 'Content-Type': 'application/json', Accept: 'application/json' }
    var S = global.clevosMcpSession
    var auth = S && typeof S.authorizationHeader === 'function' ? S.authorizationHeader() : ''
    if (auth) h.Authorization = auth
    return h
  }

  /** `{ account, grants }` from the SSO session, or anonymous read-only. */
  function fetchViewer() {
    if (!opsUrl()) return Promise.resolve({ account: '', grants: [] })
    var S = global.clevosMcpSession
    var sync = S && typeof S.syncFromSso === 'function' ? S.syncFromSso(opsUrl()) : Promise.resolve()
    return Promise.resolve(sync)
      .catch(function () {})
      .then(function () {
        return withTimeout(
          fetch(opsUrl() + '/api/auth/me', { credentials: 'include', headers: authHeaders() })
            .then(function (r) {
              return r.json().catch(function () {
                return {}
              })
            })
            .catch(function () {
              return null
            }),
          4000
        )
      })
      .then(function (j) {
        if (!j || !j.authenticated) return { account: '', grants: (j && j.grants) || [] }
        return { account: j.irc_account || '', grants: j.grants || [] }
      })
  }

  function opsWrite(path, body) {
    if (!opsUrl()) return Promise.resolve({ ok: false, error: 'app_mode_only' })
    return fetch(opsUrl() + path, {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify(body || {}),
    }).then(function (r) {
      if (r.ok) return { ok: true }
      return r
        .json()
        .catch(function () {
          return {}
        })
        .then(function (j) {
          return { ok: false, error: j.error || 'http_' + r.status }
        })
    })
  }

  function nodeState(n) {
    if (n && typeof n.state === 'string' && n.state) return n.state
    if (!(n && (n.healthy || n.ok || n.reachable))) return 'down'
    if (n.sync_ok === false) return 'drift'
    if (n.index_ok === false) return 'index'
    if (n.ownership_bad_repos && n.ownership_bad_repos.length) return 'ownership'
    return 'ok'
  }

  /** `offline` | `ok` | `error` — same contract as the tray hook. */
  function fleetStatus(snap) {
    if (!snap) return 'offline'
    if (snap.fleet_status === 'error' || snap.last_error) return 'error'
    var nodes = snap.nodes || []
    if (nodes.some(function (n) { return nodeState(n) !== 'ok' })) return 'error'
    var svcs = snap.services || []
    if (svcs.some(function (s) { return s && !s.ok })) return 'error'
    return 'ok'
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    })
  }

  var DOT = { ok: '#2ebe5a', error: '#dc2828', offline: '#8c8c8c' }

  function dot(state) {
    return (
      '<span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' +
      (DOT[state] || DOT.offline) +
      ';margin-right:6px"></span>'
    )
  }

  function openRelayRoom(hostEl) {
    if (!hostEl || !global.clevosRoomMount) return Promise.resolve(false)
    return Promise.resolve(
      global.clevosRoomMount.mount(hostEl, {
        context: 'fleet',
        id: 'fleet-mesh-log',
        channel: RELAY_CH,
        title: 'Mesh log',
        lockChannel: true,
        mount: { lockChannel: true },
      })
    )
      .then(function () {
        return true
      })
      .catch(function () {
        return false
      })
  }

  /**
   * Mount Fleet into a wallpaper / desktop / window host.
   * @param {HTMLElement} el
   * @param {{ showMeshLog?: boolean, poll?: boolean, hideTitle?: boolean }} opts
   */
  function mount(el, opts) {
    opts = opts || {}
    if (!el) return Promise.reject(new Error('clevosFleetHook: element required'))
    el.classList.add('clevos-fleet-hook')
    el.innerHTML =
      '<div class="cv-fleet-panel" style="display:flex;flex-direction:column;gap:12px;padding:12px;min-height:0;height:100%">' +
      '<header style="display:flex;align-items:center;justify-content:' + (opts.hideTitle ? 'flex-start' : 'space-between') + ';gap:8px">' +
      (opts.hideTitle ? '' : '<strong data-role="fleet-title">Fleet</strong>') +
      '<span data-role="fleet-status" class="cv-muted">…</span></header>' +
      '<div data-role="viewer" class="cv-muted" style="font-size:12px"></div>' +
      '<section><h4 style="margin:0 0 4px">Nodes</h4>' +
      '<div data-role="nodes" class="cv-fleet-nodes" style="font-size:13px"></div></section>' +
      '<section><h4 style="margin:0 0 4px">Services</h4>' +
      '<div data-role="services" style="font-size:13px"></div></section>' +
      '<div data-role="actions" style="display:none;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="cv-btn" data-role="resync">IRC resync *</button>' +
      '<button type="button" class="cv-btn" data-role="refresh-probe">Re-probe fleet</button>' +
      '<span data-role="action-msg" class="cv-muted" style="font-size:12px"></span>' +
      '</div>' +
      (opts.showMeshLog !== false
        ? '<div data-role="mesh-log" style="flex:1;min-height:160px;border:1px solid var(--cv-border,#344658);border-radius:8px;overflow:hidden">' +
          '<div data-role="mesh-log-room" style="display:none;height:100%"></div>' +
          '<pre data-role="mesh-log-fallback" style="margin:0;padding:8px;font:12px/1.4 ui-monospace,monospace;overflow:auto;max-height:240px;white-space:pre-wrap"></pre></div>'
        : '') +
      '</div>'

    var q = function (r) {
      return el.querySelector('[data-role="' + r + '"]')
    }
    var statusEl = q('fleet-status')
    var titleEl = q('fleet-title')
    var viewerEl = q('viewer')
    var nodesEl = q('nodes')
    var servicesEl = q('services')
    var actionsEl = q('actions')
    var msgEl = q('action-msg')
    var logEl = q('mesh-log-fallback')
    var roomEl = q('mesh-log-room')
    var roomMounted = false

    function paintViewer(v) {
      var canManage = (v.grants || []).indexOf(GRANT_MANAGE) >= 0
      if (actionsEl) actionsEl.style.display = canManage ? 'flex' : 'none'
      if (viewerEl) {
        viewerEl.textContent = canManage
          ? 'Signed in as ' + v.account + ' · fleet.manage'
          : v.account
            ? 'Signed in as ' + v.account + ' · read-only'
            : 'Read-only · sign in with an account granted fleet.manage to manage'
      }
    }

    function paintLog(lines) {
      if (!logEl || roomMounted || !lines || !lines.length) return
      logEl.textContent = lines
        .slice(-40)
        .map(function (L) {
          if (typeof L === 'string') return L
          if (L && typeof L === 'object') return (L.time ? String(L.time).slice(11, 19) + ' ' : '') + (L.nick ? '<' + L.nick + '> ' : '') + (L.text || '')
          return String(L)
        })
        .join('\n')
    }

    function paintSnap(res) {
      var snap = res && res.snap
      var state = fleetStatus(snap)
      el.setAttribute('data-fleet-status', state)
      try {
        global.dispatchEvent(new CustomEvent('clevos:fleet-status', { detail: { status: state } }))
      } catch (_) {}
      if (titleEl) titleEl.innerHTML = dot(state) + 'Fleet'
      if (!snap) {
        if (statusEl) statusEl.innerHTML = (opts.hideTitle ? dot(state) : '') + 'offline · relay-ops and chat API unreachable'
        if (nodesEl) nodesEl.innerHTML = ''
        if (servicesEl) servicesEl.innerHTML = ''
        return
      }
      var nodes = snap.nodes || []
      var okNodes = nodes.filter(function (n) {
        return nodeState(n) === 'ok'
      }).length
      if (statusEl) {
        statusEl.innerHTML = (opts.hideTitle ? dot(state) : '') +
          okNodes + '/' + nodes.length + ' nodes · via ' + (res.source === 'ops' ? 'relay-ops' : 'chat MCP')
      }
      if (nodesEl) {
        nodesEl.innerHTML = nodes
          .map(function (n) {
            var st = nodeState(n)
            var name = (n && (n.fqdn || n.host || n.name)) || '?'
            var miss = (n.missing_repos || []).length
            return (
              '<div>' + dot(st === 'ok' ? 'ok' : 'error') + '<code>' + esc(name) + '</code> · ' + st +
              (miss ? ' · missing ' + miss : '') +
              (n.role ? ' <span class="cv-muted">(' + esc(n.role) + ')</span>' : '') +
              '</div>'
            )
          })
          .join('')
      }
      if (servicesEl) {
        var svcs = snap.services || []
        servicesEl.innerHTML = svcs.length
          ? svcs
              .map(function (s) {
                return (
                  '<div>' + dot(!s.ok ? 'error' : s.error ? 'offline' : 'ok') + esc(s.name) +
                  ' <span class="cv-muted">' + esc(s.target) + '</span>' +
                  (s.ok && s.latency_ms != null ? ' · ' + s.latency_ms + ' ms' : '') +
                  (s.ok && s.error ? ' · <span class="cv-muted">' + esc(s.error) + '</span>' : '') +
                  (!s.ok && s.error ? ' · <span style="color:' + DOT.error + '">' + esc(s.error) + '</span>' : '') +
                  '</div>'
                )
              })
              .join('')
          : '<div class="cv-muted">No service probes yet</div>'
      }
      paintLog(snap.mesh_log && snap.mesh_log.lines)
    }

    function refresh() {
      return fetchSnapshot().then(function (res) {
        paintSnap(res)
        if (res.snap && res.snap.mesh_log && (res.snap.mesh_log.lines || []).length) return
        return publicMcp('mesh_log', { limit: 40 }).then(function (r) {
          if (r && r.ok !== false) paintLog(r.log || r.lines)
        })
      })
    }

    function runAction(label, path, body) {
      if (msgEl) msgEl.textContent = label + '…'
      return opsWrite(path, body)
        .catch(function () {
          return { ok: false, error: 'relay_ops_unreachable' }
        })
        .then(function (r) {
          if (msgEl) msgEl.textContent = r.ok ? label + ' sent' : label + ' failed: ' + r.error
          return refresh()
        })
    }

    q('resync').onclick = function () {
      void runAction('IRC resync', '/api/irc/resync', { node: '*' })
    }
    q('refresh-probe').onclick = function () {
      void runAction('Re-probe', '/api/refresh', {})
    }

    if (roomEl) {
      void openRelayRoom(roomEl).then(function (ok) {
        if (!ok) return
        roomMounted = true
        roomEl.style.display = 'block'
        if (logEl) logEl.style.display = 'none'
      })
    }

    void fetchViewer().then(paintViewer)
    try {
      global.addEventListener('clevertree-mcp-token', function () {
        void fetchViewer().then(paintViewer)
      })
    } catch (_) {}
    if (opts.poll !== false) {
      var timer = setInterval(function () {
        if (!el.isConnected) return clearInterval(timer)
        void refresh()
      }, POLL_MS)
    }
    return refresh()
  }

  global.clevosFleetHook = {
    mount: mount,
    openRelayRoom: openRelayRoom,
    fetchSnapshot: fetchSnapshot,
    fleetStatus: fleetStatus,
    nodeState: nodeState,
    RELAY_CHANNEL: RELAY_CH,
    opsUrl: opsUrl,
  }
})(typeof window !== 'undefined' ? window : globalThis)
