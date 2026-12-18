/**
 * Topic rail for Console / Fleet — one IRC channel, many topic chats ([[t:N]]).
 * Looks like multiple chats; same bus/channel underneath.
 */
;(function () {
  'use strict'

  var CACHE = {}
  var STORAGE = {
    local: 'clevos.console.topicId',
    fleet: 'clevos.fleet.topicId',
  }

  function fetchJson(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.json()
    })
  }

  function indexUrl(bus) {
    return bus === 'fleet'
      ? '/assets/clevos-topics-fleet.json'
      : '/assets/clevos-topics-console.json'
  }

  function loadIndex(bus) {
    var key = bus === 'fleet' ? 'fleet' : 'local'
    if (CACHE[key]) return Promise.resolve(CACHE[key])
    return fetchJson(indexUrl(key)).then(function (doc) {
      if (doc && doc.topics && !hostMode()) {
        doc.topics = doc.topics.filter(function (t) {
          return !(t && t.hostOnly)
        })
      }
      CACHE[key] = doc
      return doc
    })
  }

  // Same signal as clevosProfile.hostMode(); this page may load before (or without) the profile script.
  function hostMode() {
    try {
      if (window.clevosProfile && typeof window.clevosProfile.hostMode === 'function') {
        return window.clevosProfile.hostMode()
      }
      return String(navigator.userAgent || '').toLowerCase().indexOf('clevos-host/') >= 0
    } catch (e) {
      return false
    }
  }

  function readStoredTopicId(bus) {
    try {
      var raw = localStorage.getItem(STORAGE[bus === 'fleet' ? 'fleet' : 'local'])
      if (raw == null || raw === '') return null
      var n = Number(raw)
      return Number.isFinite(n) ? n : null
    } catch (_) {
      return null
    }
  }

  function writeStoredTopicId(bus, id) {
    try {
      localStorage.setItem(STORAGE[bus === 'fleet' ? 'fleet' : 'local'], String(id))
    } catch (_) {}
  }

  function topicFromQuery(doc) {
    try {
      var q = new URLSearchParams(location.search)
      var byId = q.get('topicId')
      if (byId != null && byId !== '') {
        var n = Number(byId)
        if (Number.isFinite(n)) return n
      }
      var slug = (q.get('topic') || '').trim().toLowerCase()
      if (!slug || !doc || !doc.topics) return null
      for (var i = 0; i < doc.topics.length; i++) {
        if (String(doc.topics[i].slug).toLowerCase() === slug) return Number(doc.topics[i].id)
        if (String(doc.topics[i].id) === slug) return Number(doc.topics[i].id)
      }
    } catch (_) {}
    return null
  }

  function resolveTopicId(bus, doc, explicit) {
    if (explicit != null && explicit !== '') {
      var e = Number(explicit)
      if (Number.isFinite(e) && String(e) === String(explicit).trim()) return e
      var slug = String(explicit).trim().toLowerCase()
      var topics = (doc && doc.topics) || []
      for (var i = 0; i < topics.length; i++) {
        if (String(topics[i].slug).toLowerCase() === slug) return Number(topics[i].id)
      }
    }
    var fromQ = topicFromQuery(doc)
    if (fromQ != null) return fromQ
    var stored = readStoredTopicId(bus)
    if (stored != null) return stored
    return 0
  }

  function findTopic(doc, id) {
    var topics = (doc && doc.topics) || []
    for (var i = 0; i < topics.length; i++) {
      if (Number(topics[i].id) === Number(id)) return topics[i]
    }
    return topics[0] || { id: 0, slug: 'general', title: 'General' }
  }

  function setQueryTopic(slug) {
    try {
      var u = new URL(location.href)
      if (slug) u.searchParams.set('topic', slug)
      else u.searchParams.delete('topic')
      u.searchParams.delete('topicId')
      history.replaceState(history.state, '', u.pathname + u.search + u.hash)
    } catch (_) {}
  }

  /**
   * Render a chat-list style topic rail.
   * @param {HTMLElement} host
   * @param {{ bus: 'local'|'fleet', activeId: number, onSelect: (topic)=>void, doc: object }} opts
   */
  function renderRail(host, opts) {
    if (!host) return
    var doc = opts.doc || { topics: [] }
    var activeId = Number(opts.activeId)
    host.classList.add('clevos-topic-rail')
    host.setAttribute('role', 'navigation')
    host.setAttribute('aria-label', 'Topics on this channel')
    var html =
      '<div class="clevos-topic-rail-head">' +
      '<span class="cv-chip">' +
      (opts.bus === 'fleet' ? 'Fleet topics' : 'Console topics') +
      '</span>' +
      '<span class="clevos-topic-rail-hint">Same channel · filter by topic</span>' +
      '</div><ul class="clevos-topic-list" role="list">'
    ;(doc.topics || []).forEach(function (t) {
      var active = Number(t.id) === activeId
      html +=
        '<li role="listitem">' +
        '<button type="button" class="clevos-topic-row' +
        (active ? ' is-active' : '') +
        '" data-topic-id="' +
        t.id +
        '" aria-current="' +
        (active ? 'true' : 'false') +
        '">' +
        '<span class="clevos-topic-title">' +
        escapeHtml(t.title || t.slug) +
        '</span>' +
        '<span class="clevos-topic-sub">' +
        escapeHtml(t.subtitle || '') +
        '</span>' +
        '</button></li>'
    })
    html += '</ul>'
    host.innerHTML = html
    host.querySelectorAll('[data-topic-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = Number(btn.getAttribute('data-topic-id'))
        var topic = findTopic(doc, id)
        if (typeof opts.onSelect === 'function') opts.onSelect(topic)
      })
    })
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function injectStyles() {
    if (document.getElementById('clevos-topics-css')) return
    var style = document.createElement('style')
    style.id = 'clevos-topics-css'
    style.textContent =
      '.clevos-topic-rail{display:flex;flex-direction:column;min-height:0;min-width:0;' +
      'background:var(--cv-surface,#172233);border-right:1px solid var(--cv-border,#334155);' +
      'color:var(--cv-text,#e2e8f0)}' +
      '.clevos-topic-rail-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center;' +
      'padding:10px 12px;border-bottom:1px solid var(--cv-border,#334155);flex:0 0 auto}' +
      '.clevos-topic-rail-hint{font-size:12px;opacity:.7}' +
      '.clevos-topic-list{list-style:none;margin:0;padding:6px;overflow:auto;flex:1;min-height:0}' +
      '.clevos-topic-row{display:flex;flex-direction:column;align-items:flex-start;gap:2px;' +
      'width:100%;text-align:left;padding:12px 14px;margin:0 0 4px;border-radius:10px;' +
      'border:1px solid transparent;background:transparent;color:inherit;cursor:pointer;' +
      'font:inherit;min-height:56px}' +
      '.clevos-topic-row:hover{background:color-mix(in srgb,var(--cv-accent,#38bdf8) 12%,transparent)}' +
      '.clevos-topic-row.is-active{border-color:var(--cv-accent,#38bdf8);' +
      'background:color-mix(in srgb,var(--cv-accent,#38bdf8) 18%,transparent)}' +
      '.clevos-topic-title{font-weight:600;font-size:15px}' +
      '.clevos-topic-sub{font-size:12px;opacity:.75}' +
      '@media (max-width:900px){.clevos-topic-rail{border-right:0;border-bottom:1px solid var(--cv-border,#334155);' +
      'max-height:28vh}.clevos-topic-list{display:flex;flex-direction:row;gap:6px;overflow-x:auto}' +
      '.clevos-topic-list li{flex:0 0 auto}.clevos-topic-row{min-width:140px;margin:0}}'
    document.head.appendChild(style)
  }

  /**
   * Boot rail + keep topicId in sync with room remounts.
   * @param {{ bus, railEl, roomEl, roomId, getMountOpts?: fn, onTopic?: fn }} cfg
   */
  function bind(cfg) {
    injectStyles()
    var bus = cfg.bus === 'fleet' ? 'fleet' : 'local'
    return loadIndex(bus).then(function (doc) {
      var topicId = resolveTopicId(bus, doc, cfg.topicId)
      var topic = findTopic(doc, topicId)
      writeStoredTopicId(bus, topic.id)
      setQueryTopic(topic.slug)

      function paint() {
        renderRail(cfg.railEl, {
          bus: bus,
          doc: doc,
          activeId: topic.id,
          onSelect: function (next) {
            topic = next
            topicId = Number(next.id)
            writeStoredTopicId(bus, topicId)
            setQueryTopic(next.slug)
            paint()
            if (typeof cfg.onTopic === 'function') cfg.onTopic(next, doc)
          },
        })
      }
      paint()
      return { doc: doc, topic: topic, topicId: Number(topic.id) }
    })
  }

  window.clevosTopics = {
    loadIndex: loadIndex,
    resolveTopicId: resolveTopicId,
    findTopic: findTopic,
    renderRail: renderRail,
    bind: bind,
    readStoredTopicId: readStoredTopicId,
    writeStoredTopicId: writeStoredTopicId,
  }
})()
