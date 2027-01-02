/**
 * Switchable WM keyboard shortcut templates (Profile C).
 * Persist: localStorage `clevos.keyboard.template`
 * @see docs/KEYBOARD.md
 */
;(function (global) {
  var STORAGE_KEY = 'clevos.keyboard.template'
  var DEFAULT_ID = 'clevos'

  /**
   * Chord: { action, key, code?, ctrl?, alt?, meta?, shift? }
   * `key` is KeyboardEvent.key (case-insensitive for letters).
   * Optional `code` matches KeyboardEvent.code (e.g. ArrowLeft).
   */
  var TEMPLATES = [
    {
      id: 'clevos',
      label: 'clevos (default)',
      description: 'Escape hides the focused window; Alt chords for close / cycle; Meta+arrows snap.',
      chords: [
        { action: 'minimize', key: 'Escape' },
        { action: 'close', key: 'F4', alt: true },
        { action: 'switchWindow', key: 'Tab', alt: true },
        { action: 'switchWindowReverse', key: 'Tab', alt: true, shift: true },
        { action: 'toggleMaximize', key: 'ArrowUp', meta: true },
        { action: 'restore', key: 'ArrowDown', meta: true },
        { action: 'snapLeft', key: 'ArrowLeft', meta: true },
        { action: 'snapRight', key: 'ArrowRight', meta: true },
        { action: 'showDesktop', key: 'd', meta: true },
      ],
    },
    {
      id: 'windows',
      label: 'Windows-like',
      description: 'Win/Meta+arrows snap/max; Alt+F4 close; Alt+Tab cycle; Win+M minimize all.',
      chords: [
        { action: 'snapLeft', key: 'ArrowLeft', meta: true },
        { action: 'snapRight', key: 'ArrowRight', meta: true },
        { action: 'toggleMaximize', key: 'ArrowUp', meta: true },
        { action: 'restore', key: 'ArrowDown', meta: true },
        { action: 'close', key: 'F4', alt: true },
        { action: 'switchWindow', key: 'Tab', alt: true },
        { action: 'switchWindowReverse', key: 'Tab', alt: true, shift: true },
        { action: 'showDesktop', key: 'd', meta: true },
        { action: 'minimizeAll', key: 'm', meta: true },
        { action: 'minimize', key: 'Escape' },
      ],
    },
    {
      id: 'ubuntu',
      label: 'Ubuntu / GNOME-inspired',
      description: 'Super/Meta+arrows tile; Super+H hide; Alt+F4 close; Alt+Tab cycle.',
      chords: [
        { action: 'snapLeft', key: 'ArrowLeft', meta: true },
        { action: 'snapRight', key: 'ArrowRight', meta: true },
        { action: 'toggleMaximize', key: 'ArrowUp', meta: true },
        { action: 'restore', key: 'ArrowDown', meta: true },
        { action: 'minimize', key: 'h', meta: true },
        { action: 'close', key: 'F4', alt: true },
        { action: 'switchWindow', key: 'Tab', alt: true },
        { action: 'switchWindowReverse', key: 'Tab', alt: true, shift: true },
        { action: 'showDesktop', key: 'd', meta: true, ctrl: true },
        { action: 'moveLeft', key: 'ArrowLeft', meta: true, shift: true },
        { action: 'moveRight', key: 'ArrowRight', meta: true, shift: true },
        { action: 'moveUp', key: 'ArrowUp', meta: true, shift: true },
        { action: 'moveDown', key: 'ArrowDown', meta: true, shift: true },
      ],
    },
  ]

  var byId = {}
  TEMPLATES.forEach(function (t) {
    byId[t.id] = t
  })

  function listTemplates() {
    return TEMPLATES.map(function (t) {
      return { id: t.id, label: t.label, description: t.description, chords: t.chords.slice() }
    })
  }

  function getTemplateId() {
    try {
      var v = localStorage.getItem(STORAGE_KEY)
      if (v && byId[v]) return v
    } catch (e) {}
    return DEFAULT_ID
  }

  function getActiveTemplate() {
    return byId[getTemplateId()] || byId[DEFAULT_ID]
  }

  function setTemplateId(id) {
    if (!byId[id]) return false
    try {
      localStorage.setItem(STORAGE_KEY, id)
    } catch (e) {}
    try {
      global.dispatchEvent(
        new CustomEvent('clevos:keyboard-template', { detail: { id: id, template: byId[id] } })
      )
    } catch (e2) {}
    return true
  }

  function normKey(k) {
    if (!k) return ''
    if (k.length === 1) return k.toLowerCase()
    return k
  }

  function modsMatch(chord, e) {
    var wantCtrl = !!chord.ctrl
    var wantAlt = !!chord.alt
    var wantMeta = !!chord.meta
    var wantShift = !!chord.shift
    return (
      !!e.ctrlKey === wantCtrl &&
      !!e.altKey === wantAlt &&
      !!e.metaKey === wantMeta &&
      !!e.shiftKey === wantShift
    )
  }

  function matchChord(e, template) {
    if (!e || !template || !template.chords) return null
    var key = normKey(e.key)
    var code = e.code || ''
    for (var i = 0; i < template.chords.length; i++) {
      var c = template.chords[i]
      if (!modsMatch(c, e)) continue
      if (c.code) {
        if (c.code !== code) continue
      } else if (normKey(c.key) !== key) {
        continue
      }
      return c
    }
    return null
  }

  function editableTarget(el) {
    if (!el || !el.tagName) return false
    var tag = el.tagName.toLowerCase()
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
    if (el.isContentEditable) return true
    return false
  }

  function wm() {
    return global.clevosWM || null
  }

  function callWm(method, args) {
    var api = wm()
    if (!api) {
      console.debug('[clevos-keyboard] WM missing for', method)
      return false
    }
    if (typeof api[method] !== 'function') {
      console.debug('[clevos-keyboard] stub / missing WM API:', method)
      return false
    }
    try {
      api[method].apply(api, args || [])
      return true
    } catch (err) {
      console.debug('[clevos-keyboard] WM error', method, err)
      return false
    }
  }

  function focusedOrNull() {
    var api = wm()
    if (!api || typeof api.focusedId !== 'function') return null
    return api.focusedId()
  }

  function runAction(action) {
    if (!action) return false
    var id = focusedOrNull()

    switch (action) {
      case 'minimize':
        if (typeof (wm() && wm().dismissFocused) === 'function') return callWm('dismissFocused')
        if (!id) return false
        return callWm('minimize', [id])
      case 'close':
        if (!id) return false
        return callWm('close', [id])
      case 'toggleMaximize':
      case 'maximize':
        if (!id) return false
        return callWm('toggleMaximize', [id])
      case 'restore':
        if (!id) return false
        if (wm() && typeof wm().restoreOrUnmaximize === 'function') {
          return callWm('restoreOrUnmaximize', [id])
        }
        return callWm('restore', [id])
      case 'snapLeft':
        if (!id) return false
        return callWm('snapLeft', [id])
      case 'snapRight':
        if (!id) return false
        return callWm('snapRight', [id])
      case 'switchWindow':
        return callWm('cycleFocus', [false])
      case 'switchWindowReverse':
        return callWm('cycleFocus', [true])
      case 'showDesktop':
      case 'minimizeAll':
        return callWm('showDesktop')
      case 'moveLeft':
        if (!id) return false
        return callWm('nudge', [id, -40, 0])
      case 'moveRight':
        if (!id) return false
        return callWm('nudge', [id, 40, 0])
      case 'moveUp':
        if (!id) return false
        return callWm('nudge', [id, 0, -40])
      case 'moveDown':
        if (!id) return false
        return callWm('nudge', [id, 0, 40])
      default:
        console.debug('[clevos-keyboard] stub action:', action)
        return false
    }
  }

  function onKeyDown(e) {
    if (!e) return
    if (editableTarget(e.target) && e.key !== 'Escape') return
    var chord = matchChord(e, getActiveTemplate())
    if (!chord) return
    if (runAction(chord.action)) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  function bind() {
    if (global.__clevosKeyboardBound) return
    global.__clevosKeyboardBound = true
    document.addEventListener('keydown', onKeyDown, true)
  }

  global.clevosKeyboard = {
    storageKey: STORAGE_KEY,
    defaultId: DEFAULT_ID,
    listTemplates: listTemplates,
    getTemplateId: getTemplateId,
    getActiveTemplate: getActiveTemplate,
    setTemplateId: setTemplateId,
    matchChord: matchChord,
    runAction: runAction,
    bind: bind,
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bind)
    } else {
      bind()
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
