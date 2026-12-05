/* clevos window manager — open / focus / drag / resize / max / min / close */
;(function () {
  var ICON = '/assets/ux-kit/icons/svg/24/'
  var zBase = 100
  var zTop = zBase
  var windows = {}
  var layer = null
  var cascade = 0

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

  function desktopBounds() {
    var status = $('.cv-status')
    var dock = $('.cv-dock')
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

  function emit() {
    document.dispatchEvent(new CustomEvent('clevos:wm', { detail: { windows: list() } }))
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

  function open(opts) {
    opts = opts || {}
    var id = opts.id || 'win-' + Date.now()
    if (windows[id]) {
      focus(id)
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
    var embed = href.indexOf('http') === 0 && href.indexOf(location.origin) !== 0
    var frameSrc = embed ? href : href + (href.indexOf('?') >= 0 ? '&' : '?') + 'embed=1'

    var bodyHtml
    if (opts.external) {
      bodyHtml =
        '<div class="cv-win-external-bar">' +
        '<span class="cv-muted">External site — embedding may be blocked.</span> ' +
        '<a class="cv-btn cv-btn-primary" href="' +
        href +
        '" target="_blank" rel="noopener noreferrer">Open in new tab</a>' +
        '</div>' +
        '<iframe src="' +
        href +
        '" title="' +
        (opts.title || '') +
        '" referrerpolicy="no-referrer-when-downgrade"></iframe>'
    } else {
      bodyHtml =
        '<iframe src="' +
        frameSrc +
        '" title="' +
        (opts.title || '') +
        '" allow="clipboard-read; clipboard-write"></iframe>'
    }

    el.innerHTML =
      '<div class="cv-win-titlebar">' +
      (opts.icon
        ? '<img class="app" src="' + opts.icon + '" alt="" width="20" height="20" />'
        : '') +
      '<div class="cv-win-title"></div>' +
      '<div class="cv-win-controls">' +
      btn('minimize', 'minimize-line.svg', 'Hide') +
      btn('maximize', 'maximize-line.svg', 'Maximize') +
      btn('close', 'close-line.svg', 'Close') +
      '</div></div>' +
      '<div class="cv-win-body">' +
      bodyHtml +
      '</div>' +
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

    focus(id)
    emit()
    return state
  }

  function close(id) {
    var w = windows[id]
    if (!w) return
    w.el.remove()
    delete windows[id]
    emit()
  }

  function minimize(id) {
    var w = windows[id]
    if (!w) return
    w.el.classList.add('is-minimized')
    w.el.classList.remove('is-focused')
    emit()
  }

  function restore(id) {
    var w = windows[id]
    if (!w) return
    w.el.classList.remove('is-minimized')
    focus(id)
  }

  function toggleMaximize(id) {
    var w = windows[id]
    if (!w) return
    var maxBtn = $('[data-wm="maximize"] img', w.el)
    if (w.el.classList.contains('is-maximized')) {
      w.el.classList.remove('is-maximized')
      if (w.restore) setGeometry(w.el, w.restore)
      w.restore = null
      if (maxBtn) maxBtn.src = ICON + 'maximize-line.svg'
      $('[data-wm="maximize"]', w.el).setAttribute('title', 'Maximize')
      $('[data-wm="maximize"]', w.el).setAttribute('aria-label', 'Maximize')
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
      if (maxBtn) maxBtn.src = ICON + 'restore-line.svg'
      $('[data-wm="maximize"]', w.el).setAttribute('title', 'Restore')
      $('[data-wm="maximize"]', w.el).setAttribute('aria-label', 'Restore')
    }
    focus(id)
    emit()
  }

  function wireDrag(state) {
    var bar = $('.cv-win-titlebar', state.el)
    var startX, startY, orig
    function onMove(e) {
      if (state.el.classList.contains('is-maximized')) return
      var dx = e.clientX - startX
      var dy = e.clientY - startY
      var b = desktopBounds()
      var left = clamp(orig.left + dx, b.left - orig.width + 80, b.right - 80)
      var top = clamp(orig.top + dy, b.top, b.bottom - 40)
      state.el.style.left = left + 'px'
      state.el.style.top = top + 'px'
    }
    function onUp() {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
    }
    bar.addEventListener('pointerdown', function (e) {
      if (e.target.closest('[data-wm]')) return
      if (e.button !== 0) return
      focus(state.id)
      if (state.el.classList.contains('is-maximized')) return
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
        setGeometry(state.el, g)
      }
      function onUp() {
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
      }
      h.addEventListener('pointerdown', function (e) {
        if (state.el.classList.contains('is-maximized')) return
        e.preventDefault()
        e.stopPropagation()
        focus(state.id)
        startX = e.clientX
        startY = e.clientY
        orig = readGeometry(state.el)
        document.addEventListener('pointermove', onMove)
        document.addEventListener('pointerup', onUp)
      })
    })
  }

  window.clevosWM = {
    open: open,
    close: close,
    minimize: minimize,
    restore: restore,
    toggleMaximize: toggleMaximize,
    focus: focus,
    list: list,
  }
})()

/* embed mode for app pages loaded in iframes */
;(function () {
  try {
    var q = new URLSearchParams(location.search)
    if (q.get('embed') === '1' || window.self !== window.top) {
      document.documentElement.classList.add('cv-embed')
    }
  } catch (e) {
    if (window.self !== window.top) document.documentElement.classList.add('cv-embed')
  }
})()
