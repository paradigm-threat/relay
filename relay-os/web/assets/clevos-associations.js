/**
 * clevos file associations + Finder click-mode prefs (skeleton).
 * Keys: clevos.finder.clickMode, clevos.assoc.defaults, clevos.assoc.handlers
 *
 * Open hook for Notepad (documented):
 * - WM open `/notepad/?ticket=<id>&name=<file>` (in-document <clevos-notepad> mount)
 * - sessionStorage `clevos.notepad.ticket.<id>` = { name, path, mime, text }
 * - CustomEvent / clevosWM.postToWindow { type: 'clevos:open-file', name, path, mime, text }
 * - Query stub: ?path=&name= (loads placeholder text when no ticket)
 */
;(function (global) {
  var KEYS = {
    clickMode: 'clevos.finder.clickMode',
    defaults: 'clevos.assoc.defaults',
    handlers: 'clevos.assoc.handlers',
  }

  var BUILTIN_HANDLERS = [
    {
      id: 'notepad',
      title: 'Notepad',
      mime: ['text/plain', 'text/markdown'],
      extensions: ['.txt', '.md', '.markdown', '.log', '.text'],
      href: '/notepad/',
      icon: '/assets/ux-kit/assets/app-tiles/notepad-dark.svg',
      width: 720,
      height: 520,
    },
    {
      id: 'si-preview',
      title: 'SI Preview (stub)',
      mime: ['text/plain', 'text/markdown'],
      extensions: ['.txt', '.md', '.markdown'],
      href: '/si-chat/',
      icon: '/assets/ux-kit/assets/app-tiles/chat-dark.svg',
      stub: true,
      width: 860,
      height: 580,
    },
  ]

  function isTextOpenable(mime) {
    var m = String(mime || '').toLowerCase()
    return m === 'text/plain' || m === 'text/markdown' || m === 'text/x-markdown'
  }

  function handlerOpensText(handler) {
    if (!handler) return false
    if (handler.id === 'notepad') return true
    if (!handler.mime) return false
    for (var i = 0; i < handler.mime.length; i++) {
      if (isTextOpenable(handler.mime[i])) return true
    }
    return false
  }

  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key)
      if (!raw) return fallback
      return JSON.parse(raw)
    } catch (e) {
      return fallback
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch (e) {}
  }

  function prefersCoarsePointer() {
    try {
      if (global.matchMedia && global.matchMedia('(pointer: coarse)').matches) return true
      if (global.matchMedia && global.matchMedia('(hover: none)').matches) return true
      if (navigator.maxTouchPoints > 0) return true
    } catch (e) {}
    return false
  }

  /** @returns {'single'|'double'} */
  function getClickMode() {
    try {
      var v = localStorage.getItem(KEYS.clickMode)
      if (v === 'single' || v === 'double') return v
    } catch (e) {}
    return prefersCoarsePointer() ? 'single' : 'double'
  }

  function setClickMode(mode) {
    if (mode !== 'single' && mode !== 'double') return
    try {
      localStorage.setItem(KEYS.clickMode, mode)
    } catch (e) {}
    global.dispatchEvent(new CustomEvent('clevos:finder-prefs', { detail: { clickMode: mode } }))
  }

  function getHandlers() {
    var extra = readJson(KEYS.handlers, [])
    var byId = {}
    BUILTIN_HANDLERS.forEach(function (h) {
      byId[h.id] = Object.assign({}, h)
    })
    ;(extra || []).forEach(function (h) {
      if (h && h.id) byId[h.id] = Object.assign({}, byId[h.id] || {}, h)
    })
    return Object.keys(byId).map(function (k) {
      return byId[k]
    })
  }

  function getDefaults() {
    var d = readJson(KEYS.defaults, {})
    if (!d['text/plain']) d['text/plain'] = 'notepad'
    if (!d['text/markdown']) d['text/markdown'] = 'notepad'
    return d
  }

  function setDefaultHandler(mime, handlerId) {
    var d = getDefaults()
    if (handlerId) d[mime] = handlerId
    else delete d[mime]
    writeJson(KEYS.defaults, d)
    global.dispatchEvent(
      new CustomEvent('clevos:assoc', { detail: { defaults: d, mime: mime, handlerId: handlerId } })
    )
  }

  function guessMime(row) {
    if (!row) return 'application/octet-stream'
    if (row.mime) return row.mime
    if (row.kind === 'dir' || row.kind === 'folder') return 'inode/directory'
    var name = String(row.name || '').toLowerCase()
    if (/\.(txt|text|log)$/.test(name)) return 'text/plain'
    if (/\.(md|markdown)$/.test(name)) return 'text/markdown'
    if (/\.ipfs\.json$/.test(name)) return 'application/vnd.clevos.ipfs-pointer+json'
    return 'application/octet-stream'
  }

  function handlersFor(mime, name) {
    var handlers = getHandlers()
    var lower = String(name || '').toLowerCase()
    return handlers.filter(function (h) {
      if (h.mime && h.mime.indexOf(mime) >= 0) return true
      if (h.extensions) {
        for (var i = 0; i < h.extensions.length; i++) {
          if (lower.endsWith(h.extensions[i])) return true
        }
      }
      return false
    })
  }

  function defaultHandlerFor(mime, name) {
    var list = handlersFor(mime, name)
    if (!list.length) return null
    var defaults = getDefaults()
    var preferred = defaults[mime]
    if (preferred) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === preferred) return list[i]
      }
    }
    return list[0]
  }

  function demoTextFor(row, path) {
    var name = (row && row.name) || 'untitled.txt'
    return (
      '# ' +
      name +
      '\n\nOpened from Finder (demo).\nPath: ' +
      (path || name) +
      '\n\nSI tip: ask Chat about this file once Send-to-SI ships.\n'
    )
  }

  function storeOpenTicket(payload) {
    var id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
    try {
      sessionStorage.setItem('clevos.notepad.ticket.' + id, JSON.stringify(payload))
    } catch (e) {}
    return id
  }

  function consumeOpenTicket(id) {
    if (!id) return null
    var key = 'clevos.notepad.ticket.' + id
    try {
      var raw = sessionStorage.getItem(key)
      sessionStorage.removeItem(key)
      return raw ? JSON.parse(raw) : null
    } catch (e) {
      return null
    }
  }

  function wmApi() {
    try {
      if (global.parent && global.parent !== global && global.parent.clevosWM) {
        return global.parent.clevosWM
      }
    } catch (e) {}
    return global.clevosWM || null
  }

  function openWithHandler(handler, row, opts) {
    opts = opts || {}
    if (!handler) return false
    var path = opts.path || (row && (row.path || row.name)) || ''
    var name = (row && row.name) || 'file'
    var mime = opts.mime || guessMime(row)
    var wm = wmApi()

    if (handler.stub) {
      if (wm) {
        wm.open({
          id: handler.id,
          title: handler.title,
          icon: handler.icon,
          href: handler.href,
          width: handler.width,
          height: handler.height,
        })
      }
      return true
    }

    if (handlerOpensText(handler)) {
      var text = opts.text != null ? opts.text : demoTextFor(row, path)
      var ticket = storeOpenTicket({
        name: name,
        path: path,
        mime: mime,
        text: text,
      })
      var href =
        '/notepad/?ticket=' +
        encodeURIComponent(ticket) +
        '&name=' +
        encodeURIComponent(name) +
        '&path=' +
        encodeURIComponent(path) +
        '&mime=' +
        encodeURIComponent(mime)
      var message = {
        type: 'clevos:open-file',
        name: name,
        path: path,
        mime: mime,
        text: text,
      }
      if (!wm) {
        try {
          global.location.href = href
        } catch (e) {}
        return false
      }
      wm.open({
        id: 'notepad',
        title: 'Notepad — ' + name,
        icon: handler.icon || '/assets/ux-kit/assets/app-tiles/notepad-dark.svg',
        href: href,
        width: handler.width || 720,
        height: handler.height || 520,
        message: message,
        navigate: true,
      })
      return true
    }

    if (wm) {
      wm.open({
        id: handler.id,
        title: handler.title,
        icon: handler.icon,
        href: handler.href,
        width: handler.width,
        height: handler.height,
      })
      return true
    }
    return false
  }

  function openRow(row, opts) {
    opts = opts || {}
    if (!row) return false
    if (row.kind === 'dir' || row.kind === 'folder') {
      global.dispatchEvent(new CustomEvent('clevos:finder-navigate', { detail: { row: row } }))
      return true
    }
    var mime = guessMime(row)
    var handler = opts.handler || defaultHandlerFor(mime, row.name)
    if (!handler) return false
    return openWithHandler(handler, row, Object.assign({}, opts, { mime: mime }))
  }

  global.clevosAssoc = {
    keys: KEYS,
    getClickMode: getClickMode,
    setClickMode: setClickMode,
    prefersCoarsePointer: prefersCoarsePointer,
    getHandlers: getHandlers,
    getDefaults: getDefaults,
    setDefaultHandler: setDefaultHandler,
    guessMime: guessMime,
    handlersFor: handlersFor,
    defaultHandlerFor: defaultHandlerFor,
    openRow: openRow,
    openWithHandler: openWithHandler,
    storeOpenTicket: storeOpenTicket,
    consumeOpenTicket: consumeOpenTicket,
    demoTextFor: demoTextFor,
    wmApi: wmApi,
    isTextOpenable: isTextOpenable,
    handlerOpensText: handlerOpensText,
  }
})(typeof window !== 'undefined' ? window : globalThis)
