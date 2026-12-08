/* clevos window manager — open / focus / drag / resize / max / min / close */
;(function () {
  var ICON = '/assets/ux-kit/assets/icons/'
  var zBase = 100
  var zTop = zBase
  var windows = {}
  var layer = null
  var cascade = 0
  var historyBound = false
  var suppressHist = false

  function dbg(level, msg, data) {
    var api = window.clevosDebug
    if (!api) return
    if (level === 'error' && api.error) api.error('wm', msg, data)
    else if (level === 'warn' && api.warn) api.warn('wm', msg, data)
    else if (api.log) api.log('wm', msg, data)
  }

  function $(sel, root) {
    return (root || document).querySelector(sel)
  }

  function ensureLayer() {
    if (layer) return layer
    layer = document.createElement('div')
    layer.id = 'cv-wm-layer'
    document.body.appendChild(layer)
    return layer
  }

  function focusedId() {
    var id = null
    Object.keys(windows).forEach(function (k) {
      if (windows[k].el.classList.contains('is-focused') && !windows[k].el.classList.contains('is-minimized')) {
        id = k
      }
    })
    return id
  }

  function syncHistory(id, action) {
    if (suppressHist) return
    try {
      if (!historyBound) {
        historyBound = true
        window.addEventListener('popstate', onPopState)
      }
      if (action === 'open') {
        if (history.state && history.state.clevosWin === id) return
        history.pushState({ clevosWin: id }, '', '#win=' + encodeURIComponent(id))
      } else if (action === 'close' || action === 'minimize') {
        if (history.state && history.state.clevosWin === id) {
          suppressHist = true
          history.pushState({ clevosShell: 1 }, '', location.pathname + location.search)
          suppressHist = false
        }
      }
    } catch (e) {}
  }

  function onPopState(ev) {
    var st = ev && ev.state
    if (st && st.clevosWin && windows[st.clevosWin]) {
      focus(st.clevosWin)
      return
    }
    var id = focusedId()
    if (id) {
      minimize(id)
      return
    }
    // No focused window — stay on shell (do not leave the OS document).
  }

  function desktopBounds() {
    var status = $('.cv-status')
    var dock = $('.cv-taskbar') || $('.cv-dock')
    var top = status ? status.getBoundingClientRect().bottom : 0
    var bottom = dock ? window.innerHeight - dock.getBoundingClientRect().top : 0
    return {
      top: top,
      left: 0,
      right: window.innerWidth,
      bottom: window.innerHeight - bottom,
      width: window.innerWidth,
      height: window.innerHeight - top - bottom,
    }
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n))
  }


  var PIN_IDS = { console: 1, home: 1, apps: 1 }

  function syncTaskbarRunning() {
    var bar = document.querySelector('.cv-taskbar')
    if (!bar) return
    var slot = bar.querySelector('.cv-taskbar-running')
    if (!slot) return
    var wins = list()
    var html = []
    var n = 0
    for (var i = 0; i < wins.length; i++) {
      var w = wins[i]
      if (!w || !w.id || PIN_IDS[w.id]) continue
      n++
      var min = !!w.minimized
      var focused = !!w.focused && !min
      var stateLabel = min ? 'Minimized' : focused ? 'Active' : 'Open'
      var cls = 'cv-taskbar-btn cv-taskbar-task inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-slate-100 bg-transparent border-0 cursor-pointer'
      if (focused) cls += ' is-focused'
      else if (min) cls += ' is-min'
      else cls += ' is-open'
      var icon = w.icon
        ? '<img src="' + String(w.icon).replace(/"/g, '') + '" alt="" width="28" height="28" />'
        : ''
      html.push(
        '<button type="button" class="' +
          cls +
          '" data-clevos-win-id="' +
          String(w.id).replace(/"/g, '') +
          '" title="' +
          stateLabel +
          ' — ' +
          String(w.title || w.id).replace(/"/g, '') +
          '" aria-label="' +
          String(w.title || w.id).replace(/"/g, '') +
          ', ' +
          stateLabel +
          '">' +
          icon +
          '<span>' +
          String(w.title || w.id).replace(/</g, '') +
          '</span><span class="cv-taskbar-state text-xs text-slate-400">' +
          stateLabel +
          '</span></button>'
      )
    }
    slot.setAttribute('aria-label', 'Open apps (' + n + ')')
    var next = html.join('')
    if (slot.getAttribute('data-clevos-wm-running-html') === next) return
    slot.setAttribute('data-clevos-wm-running-html', next)
    slot.innerHTML = next
    var buttons = slot.querySelectorAll('[data-clevos-win-id]')
    for (var b = 0; b < buttons.length; b++) {
      ;(function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.preventDefault()
          var id = btn.getAttribute('data-clevos-win-id')
          if (!id || !windows[id]) return
          if (windows[id].el.classList.contains('is-minimized')) restore(id)
          else focus(id)
        })
      })(buttons[b])
    }
  }

  function emit() {
    document.dispatchEvent(new CustomEvent('clevos:wm', { detail: { windows: list() } }))
    // CleverScript cannot hear CustomEvent (document.addEventListener is a stub) and
    // cannot read window.clevosWM (sandbox globalThis ≠ window). Publish list for polling.
    try {
      document.documentElement.setAttribute('data-clevos-wm-wins', JSON.stringify(list()))
    } catch (e) {}
    try {
      syncTaskbarRunning()
    } catch (e2) {}
  }

  function list() {
    return Object.keys(windows).map(function (id) {
      var w = windows[id]
      return {
        id: id,
        title: w.title,
        icon: w.icon,
        minimized: w.el.classList.contains('is-minimized'),
        maximized: w.el.classList.contains('is-maximized'),
        focused: w.el.classList.contains('is-focused'),
      }
    })
  }

  function focus(id) {
    Object.keys(windows).forEach(function (k) {
      windows[k].el.classList.remove('is-focused')
    })
    var w = windows[id]
    if (!w) return
    zTop += 1
    w.el.style.zIndex = String(zTop)
    w.el.classList.add('is-focused')
    w.el.classList.remove('is-minimized')
    emit()
  }

  function btn(action, icon, label) {
    return (
      '<button type="button" class="cv-win-' +
      action +
      '" data-wm="' +
      action +
      '" title="' +
      label +
      '" aria-label="' +
      label +
      '">' +
      '<img src="' +
      ICON +
      icon +
      '" alt="" width="16" height="16" />' +
      '</button>'
    )
  }

  function setGeometry(el, g) {
    el.style.left = g.left + 'px'
    el.style.top = g.top + 'px'
    el.style.width = g.width + 'px'
    el.style.height = g.height + 'px'
  }

  function readGeometry(el) {
    return {
      left: parseFloat(el.style.left) || el.offsetLeft,
      top: parseFloat(el.style.top) || el.offsetTop,
      width: parseFloat(el.style.width) || el.offsetWidth,
      height: parseFloat(el.style.height) || el.offsetHeight,
    }
  }

  function postToWindow(id, message) {
    var w = windows[id]
    if (!w || message == null) return false
    var root = w.el.querySelector('.cv-win-body')
    if (!root) return false
    try {
      root.dispatchEvent(
        new CustomEvent('clevos-wm-message', { detail: message, bubbles: true })
      )
      window.dispatchEvent(
        new CustomEvent('clevos-wm-message', { detail: { id: id, message: message } })
      )
      return true
    } catch (e) {
      return false
    }
  }

  function mountIntoBody(body, opts) {
    if (window.clevosAppMounts && typeof window.clevosAppMounts.mount === 'function') {
      dbg('debug', 'mount immediate', { id: opts && opts.id, href: opts && opts.href })
      return window.clevosAppMounts.mount(body, opts)
    }
    // CleverScript injects mounts deferred; wait briefly before failing.
    dbg('warn', 'mount wait — clevosAppMounts not ready', { id: opts && opts.id, href: opts && opts.href })
    body.innerHTML =
      '<div class="cv-panel" style="padding:16px"><p class="cv-muted">Loading app…</p></div>'
    var tries = 0
    return new Promise(function (resolve) {
      var tick = function () {
        tries += 1
        if (window.clevosAppMounts && typeof window.clevosAppMounts.mount === 'function') {
          dbg('debug', 'mount ready after wait', { tries: tries, id: opts && opts.id })
          resolve(window.clevosAppMounts.mount(body, opts))
          return
        }
        if (tries >= 40) {
          dbg('error', 'App mounts unavailable after wait', {
            tries: tries,
            id: opts && opts.id,
            href: opts && opts.href,
          })
          body.innerHTML =
            '<div class="cv-panel" style="padding:16px"><p class="cv-muted">App mounts unavailable.</p>' +
            '<p class="cv-muted" style="font-size:12px">Reload the shell so <code>clevos-app-mounts.js</code> can load.</p></div>'
          resolve()
          return
        }
        setTimeout(tick, 50)
      }
      setTimeout(tick, 50)
    })
  }

  function navigateWindow(id, href) {
    var w = windows[id]
    if (!w || !href) return false
    w.href = href
    var body = w.el.querySelector('.cv-win-body')
    if (!body) return false
    body.innerHTML = ''
    mountIntoBody(body, {
      id: id,
      href: href,
      title: w.title,
      icon: w.icon,
      external: !!w.external,
      navigate: true,
    })
    return true
  }

  function open(opts) {
    opts = opts || {}
    var id = opts.id || 'win-' + Date.now()
    dbg('debug', 'open', { id: id, href: opts.href, external: !!opts.external, reuse: !!windows[id] })
    if (windows[id]) {
      focus(id)
      if (opts.navigate && opts.href) navigateWindow(id, opts.href)
      if (opts.message) {
        var msg = opts.message
        setTimeout(function () {
          postToWindow(id, msg)
        }, opts.navigate ? 120 : 0)
      }
      if (opts.title) {
        windows[id].title = opts.title
        var titleEl = $('.cv-win-title', windows[id].el)
        if (titleEl) titleEl.textContent = opts.title
        windows[id].el.setAttribute('aria-label', opts.title)
      }
      return windows[id]
    }

    ensureLayer()
    var bounds = desktopBounds()
    var width = opts.width || Math.min(900, Math.max(480, bounds.width * 0.7))
    var height = opts.height || Math.min(640, Math.max(320, bounds.height * 0.7))
    var left = bounds.left + 48 + (cascade % 8) * 28
    var top = bounds.top + 24 + (cascade % 8) * 28
    cascade += 1
    if (left + width > bounds.right) left = bounds.left + 24
    if (top + height > bounds.bottom) top = bounds.top + 24

    var el = document.createElement('div')
    el.className = 'cv-win'
    el.dataset.winId = id
    el.setAttribute('role', 'dialog')
    el.setAttribute('aria-label', opts.title || id)
    setGeometry(el, { left: left, top: top, width: width, height: height })

    var href = opts.href || 'about:blank'
    var isExternal =
      !!opts.external ||
      (href.indexOf('http') === 0 && href.indexOf(location.origin) !== 0)

    el.innerHTML =
      '<div class="cv-win-titlebar">' +
      (opts.icon
        ? '<img class="app" src="' + opts.icon + '" alt="" width="20" height="20" />'
        : '') +
      '<div class="cv-win-title"></div>' +
      '<div class="cv-win-controls">' +
      btn('minimize', 'minimize.svg', 'Hide') +
      btn('maximize', 'maximize.svg', 'Maximize') +
      btn('close', 'close.svg', 'Close') +
      '</div></div>' +
      '<div class="cv-win-body" data-clevos-mount></div>' +
      '<div class="cv-win-handle n" data-resize="n"></div>' +
      '<div class="cv-win-handle s" data-resize="s"></div>' +
      '<div class="cv-win-handle e" data-resize="e"></div>' +
      '<div class="cv-win-handle w" data-resize="w"></div>' +
      '<div class="cv-win-handle ne" data-resize="ne"></div>' +
      '<div class="cv-win-handle nw" data-resize="nw"></div>' +
      '<div class="cv-win-handle se" data-resize="se"></div>' +
      '<div class="cv-win-handle sw" data-resize="sw"></div>'

    $('.cv-win-title', el).textContent = opts.title || id
    layer.appendChild(el)

    var state = {
      id: id,
      el: el,
      title: opts.title || id,
      icon: opts.icon || '',
      href: href,
      external: isExternal,
      restore: null,
    }
    windows[id] = state

    el.addEventListener('mousedown', function () {
      focus(id)
    })

    el.addEventListener('click', function (e) {
      var t = e.target.closest('[data-wm]')
      if (!t) return
      var action = t.getAttribute('data-wm')
      if (action === 'close') close(id)
      if (action === 'minimize') minimize(id)
      if (action === 'maximize') toggleMaximize(id)
    })

    wireDrag(state)
    wireResize(state)
    var titlebar = $('.cv-win-titlebar', el)
    titlebar.addEventListener('dblclick', function (e) {
      if (e.target.closest('[data-wm]')) return
      toggleMaximize(id)
    })

    var body = $('.cv-win-body', el)
    mountIntoBody(body, {
      id: id,
      href: href,
      title: opts.title || id,
      icon: opts.icon || '',
      external: isExternal,
    })

    if (opts.message) {
      setTimeout(function () {
        postToWindow(id, opts.message)
      }, 120)
    }

    focus(id)
    syncHistory(id, 'open')
    emit()
    return state
  }

  function close(id) {
    var w = windows[id]
    if (!w) return
    syncHistory(id, 'close')
    w.el.remove()
    delete windows[id]
    emit()
  }

  function minimize(id) {
    var w = windows[id]
    if (!w) return
    w.el.classList.add('is-minimized')
    w.el.classList.remove('is-focused')
    syncHistory(id, 'minimize')
    emit()
  }

  function restore(id) {
    var w = windows[id]
    if (!w) return
    w.el.classList.remove('is-minimized')
    focus(id)
  }

  function setMaximizeChrome(w, maximized) {
    var maxBtn = $('[data-wm="maximize"] img', w.el)
    if (maximized) {
      if (maxBtn) maxBtn.src = ICON + 'restore.svg'
      $('[data-wm="maximize"]', w.el).setAttribute('title', 'Restore')
      $('[data-wm="maximize"]', w.el).setAttribute('aria-label', 'Restore')
    } else {
      if (maxBtn) maxBtn.src = ICON + 'maximize.svg'
      $('[data-wm="maximize"]', w.el).setAttribute('title', 'Maximize')
      $('[data-wm="maximize"]', w.el).setAttribute('aria-label', 'Maximize')
    }
  }

  function toggleMaximize(id) {
    var w = windows[id]
    if (!w) return
    if (w.el.classList.contains('is-maximized')) {
      w.el.classList.remove('is-maximized')
      if (w.restore) setGeometry(w.el, w.restore)
      w.restore = null
      setMaximizeChrome(w, false)
    } else {
      w.restore = readGeometry(w.el)
      var b = desktopBounds()
      setGeometry(w.el, {
        left: b.left,
        top: b.top,
        width: b.width,
        height: Math.max(180, b.height),
      })
      w.el.classList.add('is-maximized')
      setMaximizeChrome(w, true)
    }
    focus(id)
    emit()
  }

  /** Win/GNOME-style: unmaximize if maximized, else minimize focused. */
  function restoreOrUnmaximize(id) {
    var w = windows[id]
    if (!w) return
    if (w.el.classList.contains('is-maximized')) {
      toggleMaximize(id)
      return
    }
    minimize(id)
  }

  function snap(id, side) {
    var w = windows[id]
    if (!w) return
    if (w.el.classList.contains('is-maximized')) {
      w.el.classList.remove('is-maximized')
      w.restore = null
      setMaximizeChrome(w, false)
    }
    var b = desktopBounds()
    var half = Math.floor(b.width / 2)
    var g =
      side === 'right'
        ? {
            left: b.left + half,
            top: b.top,
            width: Math.max(280, b.width - half),
            height: Math.max(180, b.height),
          }
        : {
            left: b.left,
            top: b.top,
            width: Math.max(280, half),
            height: Math.max(180, b.height),
          }
    setGeometry(w.el, g)
    focus(id)
    emit()
  }

  function snapLeft(id) {
    snap(id, 'left')
  }

  function snapRight(id) {
    snap(id, 'right')
  }

  function nudge(id, dx, dy) {
    var w = windows[id]
    if (!w) return
    if (w.el.classList.contains('is-maximized')) return
    var g = readGeometry(w.el)
    g.left += dx || 0
    g.top += dy || 0
    setGeometry(w.el, g)
    focus(id)
    emit()
  }

  function cycleFocus(reverse) {
    var ids = Object.keys(windows).filter(function (k) {
      return !windows[k].el.classList.contains('is-minimized')
    })
    if (!ids.length) ids = Object.keys(windows)
    if (!ids.length) return
    var cur = focusedId()
    var idx = ids.indexOf(cur)
    var next
    if (idx < 0) {
      next = ids[0]
    } else if (reverse) {
      next = ids[(idx - 1 + ids.length) % ids.length]
    } else {
      next = ids[(idx + 1) % ids.length]
    }
    restore(next)
  }

  function showDesktop() {
    Object.keys(windows).forEach(function (id) {
      minimize(id)
    })
  }

  /** Pause pointer hit-testing on app content during drag/resize. */
  function beginInteract(el) {
    el.classList.add('is-interacting')
  }

  function endInteract(el) {
    el.classList.remove('is-interacting')
  }

  function wireDrag(state) {
    var bar = $('.cv-win-titlebar', state.el)
    var startX, startY, orig
    var raf = 0
    var pending = null
    function applyMove() {
      raf = 0
      if (!pending) return
      state.el.style.left = pending.left + 'px'
      state.el.style.top = pending.top + 'px'
      pending = null
    }
    function onMove(e) {
      if (state.el.classList.contains('is-maximized')) return
      var dx = e.clientX - startX
      var dy = e.clientY - startY
      var b = desktopBounds()
      pending = {
        left: clamp(orig.left + dx, b.left - orig.width + 80, b.right - 80),
        top: clamp(orig.top + dy, b.top, b.bottom - 40),
      }
      if (!raf) {
        raf = window.requestAnimationFrame
          ? window.requestAnimationFrame(applyMove)
          : (applyMove(), 0)
      }
    }
    function onUp() {
      if (raf && window.cancelAnimationFrame) window.cancelAnimationFrame(raf)
      raf = 0
      if (pending) applyMove()
      endInteract(state.el)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
    }
    bar.addEventListener('pointerdown', function (e) {
      if (e.target.closest('[data-wm]')) return
      if (e.button !== 0) return
      focus(state.id)
      if (state.el.classList.contains('is-maximized')) return
      beginInteract(state.el)
      startX = e.clientX
      startY = e.clientY
      orig = readGeometry(state.el)
      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
    })
  }

  function wireResize(state) {
    var handles = state.el.querySelectorAll('[data-resize]')
    handles.forEach(function (h) {
      var dir = h.getAttribute('data-resize')
      var startX, startY, orig
      var raf = 0
      var pending = null
      function applyResize() {
        raf = 0
        if (!pending) return
        setGeometry(state.el, pending)
        pending = null
      }
      function onMove(e) {
        var dx = e.clientX - startX
        var dy = e.clientY - startY
        var g = {
          left: orig.left,
          top: orig.top,
          width: orig.width,
          height: orig.height,
        }
        if (dir.indexOf('e') >= 0) g.width = Math.max(280, orig.width + dx)
        if (dir.indexOf('s') >= 0) g.height = Math.max(180, orig.height + dy)
        if (dir.indexOf('w') >= 0) {
          g.width = Math.max(280, orig.width - dx)
          g.left = orig.left + (orig.width - g.width)
        }
        if (dir.indexOf('n') >= 0) {
          g.height = Math.max(180, orig.height - dy)
          g.top = orig.top + (orig.height - g.height)
        }
        pending = g
        if (!raf) {
          raf = window.requestAnimationFrame
            ? window.requestAnimationFrame(applyResize)
            : (applyResize(), 0)
        }
      }
      function onUp() {
        if (raf && window.cancelAnimationFrame) window.cancelAnimationFrame(raf)
        raf = 0
        if (pending) applyResize()
        endInteract(state.el)
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
      }
      h.addEventListener('pointerdown', function (e) {
        if (state.el.classList.contains('is-maximized')) return
        e.preventDefault()
        e.stopPropagation()
        focus(state.id)
        beginInteract(state.el)
        startX = e.clientX
        startY = e.clientY
        orig = readGeometry(state.el)
        document.addEventListener('pointermove', onMove)
        document.addEventListener('pointerup', onUp)
      })
    })
  }

  function dismissFocused() {
    var id = focusedId()
    if (!id) return false
    minimize(id)
    return true
  }

  /**
   * Escape-only fallback when clevos-keyboard-templates.js is not loaded.
   * Full chord templates own keydown via capture listener when present.
   */
  function onKeyDown(e) {
    if (window.clevosKeyboard) return
    if (!e || e.key !== 'Escape') return
    if (dismissFocused()) {
      e.preventDefault()
    }
  }

  document.addEventListener('keydown', onKeyDown)

  function openApp(opts) {
    return open(opts || {})
  }

  window.addEventListener('clevos:open-app', function (ev) {
    var d = ev && ev.detail
    if (!d) return
    openApp(d)
  })

  window.clevosWM = {
    open: open,
    openApp: openApp,
    close: close,
    minimize: minimize,
    restore: restore,
    restoreOrUnmaximize: restoreOrUnmaximize,
    toggleMaximize: toggleMaximize,
    snapLeft: snapLeft,
    snapRight: snapRight,
    nudge: nudge,
    cycleFocus: cycleFocus,
    showDesktop: showDesktop,
    focus: focus,
    list: list,
    dismissFocused: dismissFocused,
    focusedId: focusedId,
    postToWindow: postToWindow,
    navigateWindow: navigateWindow,
  }
  // Alias used by Inbox widget / Fleet hook (`clevosWm.openApp`).
  window.clevosWm = window.clevosWM

  /**
   * CleverScript sandbox bridge: tip sets data-clevos-wm-cmd on <html> because
   * CS cannot call window.clevosWM and document.head / property sets are unreliable.
   * Payload: {"op":"open"|"dismissFocused"|"restore"|"focus"|"toggleMaximize"|"close", ...}
   */
  function runCsCmd(raw) {
    if (!raw) return
    var msg
    try {
      msg = JSON.parse(raw)
    } catch (e) {
      return
    }
    if (!msg || !msg.op) return
    if (msg.op === 'open') {
      open(msg)
      return
    }
    if (msg.op === 'dismissFocused') {
      dismissFocused()
      return
    }
    if (msg.op === 'restore' && msg.id) {
      restore(msg.id)
      return
    }
    if (msg.op === 'focus' && msg.id) {
      focus(msg.id)
      return
    }
    if (msg.op === 'toggleMaximize' && msg.id) {
      toggleMaximize(msg.id)
      return
    }
    if (msg.op === 'close' && msg.id) {
      close(msg.id)
    }
  }

  function bindCsBridge() {
    var root = document.documentElement
    try {
      root.setAttribute('data-clevos-wm-ready', '1')
      root.setAttribute('data-clevos-wm-wins', JSON.stringify(list()))
    } catch (e) {}
    if (typeof MutationObserver === 'undefined') return
    var obs = new MutationObserver(function () {
      var raw = root.getAttribute('data-clevos-wm-cmd')
      if (!raw) return
      root.removeAttribute('data-clevos-wm-cmd')
      runCsCmd(raw)
    })
    obs.observe(root, { attributes: true, attributeFilter: ['data-clevos-wm-cmd'] })
  }

  bindCsBridge()
  try {
    syncTaskbarRunning()
    setInterval(function () {
      try {
        syncTaskbarRunning()
      } catch (e) {}
    }, 400)
  } catch (e) {}
})()

/* Standalone app pages may still opt into compact chrome via ?embed=1 */
;(function () {
  try {
    var q = new URLSearchParams(location.search)
    if (q.get('embed') === '1') {
      document.documentElement.classList.add('cv-embed')
    }
  } catch (e) {}
})()
