/**
 * Shared Clevertree room mount for Console (local) and Chat (fleet).
 * Same component — different buses. Never iframe clevertree.chat.
 * Topics: one IRC channel, many [[t:N]] slices (see clevos-topics.js).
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
  var topicSessions = {}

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

  function ensureTopicsScript() {
    if (window.clevosTopics) return Promise.resolve()
    return loadScript('/assets/clevos-topics.js')
  }

  // Same rule as clevos-profile mcpBase(): the loopback gateway (and its overrides) only in OS
  // app mode; a plain web tab talks to the same-origin gateway.
  function localMcpBase() {
    var P = window.clevosProfile
    if (P && typeof P.mcpBase === 'function') return String(P.mcpBase()).replace(/\/$/, '')
    var host = false
    try {
      host = /clevos-host\//i.test(navigator.userAgent || '')
    } catch (_) {}
    if (!host) return location.origin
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
    } catch (_) {}
    return out
  }

  function seedFor(context, topic) {
    var isLocal = context === 'local'
    var title = (topic && topic.title) || (isLocal ? 'General' : 'General')
    var tag = topic && topic.id != null ? ' [[t:' + topic.id + ']]' : ' [[t:0]]'
    if (isLocal) {
      return [
        {
          nick: 'si',
          text:
            'Topic: ' +
            title +
            '. Ask in plain language or CLI style. Same #console channel — messages stay in this topic slice.' +
            tag,
          time: '',
        },
      ]
    }
    return [
      {
        nick: 'clevertree',
        text:
          'Fleet topic: ' +
          title +
          '. People and mesh SI share #clevos-fleet; this view filters to this topic.' +
          tag,
        time: '',
      },
    ]
  }

  function mountOpts(context, extra) {
    extra = extra || {}
    var isLocal = context === 'local'
    // Per-mount apiBase wins (multi-server rooms) — no global UI swap required.
    var apiBase =
      extra.apiBase ||
      (extra.mount && extra.mount.apiBase) ||
      (isLocal ? localMcpBase() : FLEET_API)
    var mirrors =
      extra.mirrors ||
      (extra.mount && extra.mount.mirrors) ||
      (isLocal ? localWsCandidates(apiBase) : FLEET_MIRRORS.slice())
    var channel = extra.channel || (isLocal ? '#console' : '#clevos-fleet')
    var topic = extra.topic || null
    var topicId =
      extra.topicId != null
        ? Number(extra.topicId)
        : topic && topic.id != null
          ? Number(topic.id)
          : 0
    var topics = extra.topics || []
    var titleBase = extra.title || (isLocal ? 'This computer' : 'Fleet')
    var title =
      topic && topic.title && Number(topicId) !== 0
        ? titleBase + ' · ' + topic.title
        : titleBase

    var mountExtra = Object.assign({}, extra.mount || {})
    var mountCtx = mountExtra.context || {}
    delete mountExtra.context
    delete mountExtra.apiBase
    delete mountExtra.mirrors
    var lockChannel =
      extra.lockChannel != null
        ? !!extra.lockChannel
        : mountExtra.lockChannel != null
          ? !!mountExtra.lockChannel
          : true
    delete mountExtra.lockChannel
    var prevOnSend = mountExtra.onSend
    if (isLocal) {
      mountExtra.onSend = function (tagged, msg) {
        try {
          document.dispatchEvent(
            new CustomEvent('clevos:console-send', {
              detail: {
                text: tagged,
                body: tagged,
                nick: msg && msg.nick,
                msg_ref: (msg && (msg.clientId || msg.id)) || undefined,
                topicId: topicId,
              },
            })
          )
        } catch (_) {}
        if (typeof prevOnSend === 'function') prevOnSend(tagged, msg)
      }
    }
    return Object.assign(
      {
        mode: 'embed',
        channel: channel,
        lockChannel: lockChannel,
        title: title,
        apiBase: apiBase,
        mirrors: mirrors,
        wsUrl: mirrors[0],
        siteOrigin: typeof location !== 'undefined' ? location.origin : undefined,
        showGather: false,
        topicId: topicId,
        topics: topics,
        seedMessages: extra.seedMessages || seedFor(context, topic || { id: topicId, title: 'General' }),
      },
      mountExtra,
      {
        apiBase: apiBase,
        mirrors: mirrors,
        channel: channel,
        lockChannel: lockChannel,
        topicId: topicId,
        topics: topics,
        context: Object.assign(
          {
            topicId: topicId,
            topic: topic && topic.slug ? topic.slug : isLocal ? 'console' : 'fleet',
            clevosRoom: isLocal ? 'local' : 'fleet',
            apiBase: apiBase,
          },
          mountCtx
        ),
      }
    )
  }

  /**
   * @param {HTMLElement} el
   * @param {{ context?: 'local'|'fleet', id?: string, channel?: string, title?: string,
   *           apiBase?: string, mirrors?: string[], lockChannel?: boolean,
   *           topicId?: number, topic?: object, topics?: array, mount?: object }} opts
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
      if (opts.apiBase) el.setAttribute('data-api-base', String(opts.apiBase))
      if (opts.channel) el.setAttribute('data-channel', String(opts.channel))
      if (opts.topicId != null) el.setAttribute('data-topic-id', String(opts.topicId))
      var api = window.CleverTreeRoom.mount(el, mountOpts(context, opts))
      instances[id] = api
      return api
    })
  }

  /**
   * Mount an additional room window with its own (apiBase, channel) — no global swap.
   */
  function mountServerRoom(el, opts) {
    opts = opts || {}
    return mount(
      el,
      Object.assign(
        {
          context: opts.context || 'fleet',
          id: opts.id || 'server-room-' + String(opts.channel || 'ch').replace(/^#/, ''),
          lockChannel: opts.lockChannel != null ? opts.lockChannel : false,
        },
        opts
      )
    )
  }

  function destroy(id) {
    if (instances[id] && instances[id].destroy) {
      try {
        instances[id].destroy()
      } catch (_) {}
    }
    delete instances[id]
    if (topicSessions[id]) {
      try {
        document.removeEventListener('clevos:select-topic', topicSessions[id].onEvent)
      } catch (_) {}
      delete topicSessions[id]
    }
  }

  function persistTopic(bus, topic) {
    if (!topic) return
    window.clevosTopics.writeStoredTopicId(bus, topic.id)
    try {
      var u = new URL(location.href)
      if (topic.slug) u.searchParams.set('topic', topic.slug)
      history.replaceState(history.state, '', u.pathname + u.search + u.hash)
    } catch (_) {}
  }

  function remountTopic(id, cfg, topic, doc) {
    return mount(cfg.roomEl, {
      context: cfg.context,
      id: id,
      channel: cfg.channel,
      title: cfg.title,
      apiBase: cfg.apiBase,
      mirrors: cfg.mirrors,
      lockChannel: cfg.lockChannel,
      topicId: topic.id,
      topic: topic,
      topics: (doc && doc.topics) || [],
      mount: cfg.mount,
    }).then(function (api) {
      try {
        document.documentElement.setAttribute('data-topic-id', String(topic.id))
        document.documentElement.setAttribute('data-topic-slug', topic.slug || '')
      } catch (_) {}
      if (typeof cfg.onTopic === 'function') cfg.onTopic(topic, doc, api)
      return api
    })
  }

  function paintRail(session) {
    if (!session.cfg.railEl || !session.doc) return
    window.clevosTopics.renderRail(session.cfg.railEl, {
      bus: session.bus,
      doc: session.doc,
      activeId: session.topic && session.topic.id,
      onSelect: function (next) {
        applyTopic(session, next)
      },
    })
  }

  function applyTopic(session, topic) {
    if (!topic) return Promise.resolve(null)
    session.topic = topic
    persistTopic(session.bus, topic)
    paintRail(session)
    return remountTopic(session.id, session.cfg, topic, session.doc)
  }

  function resolveTopicFromDetail(doc, detail) {
    if (!detail) return null
    if (detail.topicId != null) return window.clevosTopics.findTopic(doc, detail.topicId)
    var slug = String(detail.slug || detail.topic || '')
      .replace(/^clevos:\/\/local\//i, '')
      .replace(/^clevos:\/\/fleet\//i, '')
      .replace(/\?.*$/, '')
      .replace(/\/+$/, '')
    if (!slug) return null
    var topics = (doc && doc.topics) || []
    for (var i = 0; i < topics.length; i++) {
      if (String(topics[i].slug) === slug) return topics[i]
      if (String(topics[i].id) === slug) return topics[i]
    }
    return null
  }

  /**
   * Mount room + topic rail. Selecting a topic remounts the same channel with a new topicId.
   * @param {{ roomEl, railEl?, context, id?, channel?, title?, topicId? }} cfg
   */
  function mountWithTopics(cfg) {
    cfg = cfg || {}
    var context = cfg.context === 'fleet' ? 'fleet' : 'local'
    var id = cfg.id || context + '-room'
    var bus = context === 'fleet' ? 'fleet' : 'local'

    if (topicSessions[id] && topicSessions[id].onEvent) {
      document.removeEventListener('clevos:select-topic', topicSessions[id].onEvent)
    }

    return ensureTopicsScript()
      .then(function () {
        return window.clevosTopics.loadIndex(bus)
      })
      .then(function (doc) {
        var topicId = window.clevosTopics.resolveTopicId(bus, doc, cfg.topicId)
        var topic = window.clevosTopics.findTopic(doc, topicId)
        var session = {
          id: id,
          bus: bus,
          cfg: cfg,
          doc: doc,
          topic: topic,
        }
        function onEvent(ev) {
          var detail = (ev && ev.detail) || {}
          if (detail.bus && detail.bus !== bus) return
          var next = resolveTopicFromDetail(doc, detail)
          if (next) applyTopic(session, next)
        }
        session.onEvent = onEvent
        topicSessions[id] = session
        document.addEventListener('clevos:select-topic', onEvent)
        persistTopic(bus, topic)
        paintRail(session)
        return remountTopic(id, cfg, topic, doc).then(function (api) {
          return { api: api, topic: topic, doc: doc, selectTopic: function (t) {
            return applyTopic(session, typeof t === 'object' ? t : resolveTopicFromDetail(doc, { slug: t, topicId: t }))
          } }
        })
      })
  }

  /** Programmatic topic switch (panel.md clevos://local/<slug>). */
  function selectTopic(slugOrId, bus) {
    var detail = { bus: bus || 'local' }
    if (typeof slugOrId === 'number' || /^\d+$/.test(String(slugOrId))) {
      detail.topicId = Number(slugOrId)
    } else {
      detail.slug = String(slugOrId || '').replace(/^clevos:\/\/local\//, '').replace(/^\/+/, '')
    }
    document.dispatchEvent(new CustomEvent('clevos:select-topic', { detail: detail }))
  }

  window.clevosRoomMount = {
    ensureRoomAssets: ensureRoomAssets,
    mount: mount,
    mountServerRoom: mountServerRoom,
    mountWithTopics: mountWithTopics,
    destroy: destroy,
    mountOpts: mountOpts,
    selectTopic: selectTopic,
    instances: instances,
    FLEET_API: FLEET_API,
  }
})()
