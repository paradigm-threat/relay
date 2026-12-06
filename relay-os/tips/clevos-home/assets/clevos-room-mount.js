/**
 * Shared Clevertree room mount for Console (local) and Chat (fleet).
 * Same component — different buses. Never iframe clevertree.chat.
 */
;(function () {
  'use strict'

  var ROOM_BASE = '/assets/clevertree-room'
  var FLEET_API = 'https://api.clevertree.chat'
  var FLEET_MIRRORS = [
    'wss://pub1.relaygateway.net/chat/ws',
    'wss://api.clevertree.chat/api/chat/ws',
  ]
  var loaded = null
  var instances = {}

  function loadCss(href, id) {
    if (id && document.getElementById(id)) return
    var link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    if (id) link.id = id
    document.head.appendChild(link)
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-clevos-room-src="' + src + '"]')
      if (existing) {
        if (existing.getAttribute('data-loaded') === '1') return resolve()
        existing.addEventListener('load', function () {
          resolve()
        })
        existing.addEventListener('error', reject)
        return
      }
      var s = document.createElement('script')
      s.src = src
      s.async = false
      s.setAttribute('data-clevos-room-src', src)
      s.onload = function () {
        s.setAttribute('data-loaded', '1')
        resolve()
      }
      s.onerror = reject
      document.head.appendChild(s)
    })
  }

  function ensureRoomAssets() {
    if (loaded) return loaded
    loadCss(ROOM_BASE + '/tokens.css', 'ct-room-tokens')
    loadCss(ROOM_BASE + '/clevertree-room.css', 'ct-room-css')
    loaded = loadScript(ROOM_BASE + '/context-tags.js')
      .then(function () {
        return loadScript(ROOM_BASE + '/url-chips.js').catch(function () {})
      })
      .then(function () {
        return loadScript(ROOM_BASE + '/guest-nicks.js')
      })
      .then(function () {
        return loadScript(ROOM_BASE + '/i18n.js')
      })
      .then(function () {
        return loadScript(ROOM_BASE + '/clevertree-room.js')
      })
    return loaded
  }

  function localMcpBase() {
    try {
      var q = new URLSearchParams(location.search).get('mcp')
      if (q) return String(q).replace(/\/api\/mcp\/clevos-os\/?$/i, '').replace(/\/$/, '')
    } catch (_) {}
    try {
      var stored = localStorage.getItem('clevosMcpBase') || localStorage.getItem('clevos.si.mcpUrl')
      if (stored) {
        return String(stored)
          .replace(/\/api\/mcp\/clevos-os\/?$/i, '')
          .replace(/\/$/, '')
      }
    } catch (_) {}
    return 'http://127.0.0.1:8088'
  }

  function localWsCandidates(base) {
    var b = String(base || '').replace(/\/$/, '')
    var out = []
    try {
      var u = new URL(b)
      var wsProto = u.protocol === 'https:' ? 'wss:' : 'ws:'
      out.push(wsProto + '//' + u.host + '/api/chat/ws')
      out.push(wsProto + '//' + u.host + '/chat/ws')
    } catch (_) {
      out.push('ws://127.0.0.1:8088/api/chat/ws')
    }
    return out
  }

  function mountOpts(context, extra) {
    extra = extra || {}
    var isLocal = context === 'local'
    var apiBase = isLocal ? localMcpBase() : FLEET_API
    var mirrors = isLocal ? localWsCandidates(apiBase) : FLEET_MIRRORS.slice()
    var channel = extra.channel || (isLocal ? '#console' : '#clevos-fleet')
    var title = extra.title || (isLocal ? 'This computer' : 'Fleet')
    var seed = isLocal
      ? [
          {
            nick: 'si',
            text:
              'Welcome to this computer. Ask in plain language or CLI style. ' +
              'Local IRC binds when the on-host chat adapter is up — until then MCP status stays below.',
            time: '',
          },
        ]
      : [
          {
            nick: 'clevertree',
            text: 'Fleet room — people and mesh SI. Local system details stay on Console.',
            time: '',
          },
        ]

    return Object.assign(
      {
        mode: 'embed',
        channel: channel,
        title: title,
        apiBase: apiBase,
        mirrors: mirrors,
        wsUrl: mirrors[0],
        siteOrigin: typeof location !== 'undefined' ? location.origin : undefined,
        showGather: false,
        seedMessages: seed,
        context: {
          topic: isLocal ? 'console' : 'fleet',
          clevosRoom: isLocal ? 'local' : 'fleet',
        },
      },
      extra.mount || {}
    )
  }

  /**
   * @param {HTMLElement} el
   * @param {{ context?: 'local'|'fleet', id?: string, channel?: string, title?: string, mount?: object }} opts
   */
  function mount(el, opts) {
    opts = opts || {}
    if (!el) return Promise.reject(new Error('clevosRoomMount: element required'))
    var context = opts.context === 'fleet' ? 'fleet' : 'local'
    var id = opts.id || context + '-room'

    return ensureRoomAssets().then(function () {
      if (!window.CleverTreeRoom || typeof window.CleverTreeRoom.mount !== 'function') {
        throw new Error('CleverTreeRoom.mount unavailable after asset load')
      }
      if (instances[id] && instances[id].destroy) {
        try {
          instances[id].destroy()
        } catch (_) {}
        instances[id] = null
      }
      el.innerHTML = ''
      el.classList.add('clevos-room-root')
      el.setAttribute('data-clevos-room-context', context)
      var api = window.CleverTreeRoom.mount(el, mountOpts(context, opts))
      instances[id] = api
      return api
    })
  }

  function destroy(id) {
    if (instances[id] && instances[id].destroy) {
      try {
        instances[id].destroy()
      } catch (_) {}
    }
    delete instances[id]
  }

  window.clevosRoomMount = {
    ensureRoomAssets: ensureRoomAssets,
    mount: mount,
    destroy: destroy,
    mountOpts: mountOpts,
    FLEET_API: FLEET_API,
  }
})()
