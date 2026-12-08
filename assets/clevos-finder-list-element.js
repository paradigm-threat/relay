/**
 * <clevos-finder-list> — native-ish virtualized file list scaffold (web CE).
 * Props: rows JSON [{ name, kind, git?, ipfs?, path?, mime? }]
 * Events: clevos-activate, clevos-select, clevos-contextmenu
 * @see docs/NATIVE_COMPONENTS.md
 */
;(function () {
  var ROW_H = 28
  var LONG_PRESS_MS = 520

  class ClevosFinderList extends HTMLElement {
    constructor() {
      super()
      this._rows = []
      this._scroll = 0
      this._selected = -1
      this._root = this.attachShadow({ mode: 'open' })
      this._longTimer = null
      this._longFired = false
      this._clickMode = 'double'
    }

    static get observedAttributes() {
      return ['rows', 'click-mode']
    }

    connectedCallback() {
      this._parseRows()
      this._readClickMode()
      this._render()
      this._root.addEventListener('scroll', (e) => {
        if (e.target === this._viewport) {
          this._scroll = this._viewport.scrollTop
          this._paint()
        }
      })
      this._bindPointer()
    }

    attributeChangedCallback(name) {
      if (name === 'rows') {
        this._parseRows()
        this._paint()
      }
      if (name === 'click-mode') {
        this._readClickMode()
      }
    }

    set rows(v) {
      this._rows = Array.isArray(v) ? v : []
      this.setAttribute('rows', JSON.stringify(this._rows))
      if (this._selected >= this._rows.length) this._selected = -1
      this._paint()
    }

    get rows() {
      return this._rows
    }

    set selectedIndex(i) {
      this._selected = typeof i === 'number' ? i : -1
      this._paint()
    }

    get selectedIndex() {
      return this._selected
    }

    get selectedRow() {
      return this._selected >= 0 ? this._rows[this._selected] : null
    }

    setClickMode(mode) {
      this._clickMode = mode === 'single' ? 'single' : 'double'
      this.setAttribute('click-mode', this._clickMode)
    }

    _readClickMode() {
      var a = this.getAttribute('click-mode')
      if (a === 'single' || a === 'double') this._clickMode = a
      else if (window.clevosAssoc && window.clevosAssoc.getClickMode) {
        this._clickMode = window.clevosAssoc.getClickMode()
      }
    }

    _parseRows() {
      var raw = this.getAttribute('rows')
      if (!raw) {
        this._rows = this._rows || []
        return
      }
      try {
        this._rows = JSON.parse(raw)
      } catch (e) {
        this._rows = []
      }
    }

    _render() {
      this._root.innerHTML =
        '<style>' +
        ':host{display:block;height:100%;min-height:180px;font:13px/1.3 system-ui,sans-serif;color:var(--cv-text,#e2e8f0)}' +
        '.vp{height:100%;overflow:auto;position:relative;background:transparent;outline:none}' +
        '.spacer{width:100%}' +
        '.win{position:absolute;left:0;right:0}' +
        '.row{display:flex;align-items:center;gap:8px;padding:0 10px;height:' +
        ROW_H +
        'px;border-bottom:1px solid color-mix(in srgb, currentColor 12%, transparent);cursor:default;user-select:none;-webkit-user-select:none}' +
        '.row:hover{background:color-mix(in srgb, currentColor 8%, transparent)}' +
        '.row.is-selected{background:color-mix(in srgb, var(--cv-accent,#83d1fa) 28%, transparent)}' +
        '.row.is-selected:hover{background:color-mix(in srgb, var(--cv-accent,#83d1fa) 36%, transparent)}' +
        '.badge{font-size:10px;text-transform:uppercase;opacity:.75;border:1px solid currentColor;border-radius:4px;padding:0 4px}' +
        '.kind{opacity:.55;font-size:9px;letter-spacing:.04em;width:22px;text-align:center;flex:none;font-weight:650}' +
        '.name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}' +
        '.sub{margin-left:8px;opacity:.45;font-size:11px}' +
        '.empty{display:flex;align-items:center;justify-content:center;height:100%;min-height:160px;padding:24px;text-align:center;color:var(--cv-muted,#94a3b8);font-size:13px;line-height:1.5}' +
        '.empty[hidden]{display:none!important}' +
        '</style><div class="vp" tabindex="0"><div class="spacer"></div><div class="win"></div><div class="empty" hidden></div></div>'
      this._viewport = this._root.querySelector('.vp')
      this._spacer = this._root.querySelector('.spacer')
      this._win = this._root.querySelector('.win')
      this._empty = this._root.querySelector('.empty')
      this._paint()
    }

    _bindPointer() {
      var self = this
      this._win.addEventListener('click', function (e) {
        if (self._longFired) {
          self._longFired = false
          return
        }
        var row = e.target.closest('.row')
        if (!row) return
        var i = parseInt(row.getAttribute('data-i'), 10)
        self._select(i)
        if (self._clickMode === 'single') {
          self._activate(i, e)
        }
      })
      this._win.addEventListener('dblclick', function (e) {
        if (self._clickMode !== 'double') return
        var row = e.target.closest('.row')
        if (!row) return
        var i = parseInt(row.getAttribute('data-i'), 10)
        self._select(i)
        self._activate(i, e)
      })
      this._win.addEventListener('contextmenu', function (e) {
        var row = e.target.closest('.row')
        if (!row) return
        e.preventDefault()
        var i = parseInt(row.getAttribute('data-i'), 10)
        self._select(i)
        self._emitContext(i, e.clientX, e.clientY, e)
      })
      this._win.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return
        var row = e.target.closest('.row')
        if (!row) return
        self._clearLong()
        var i = parseInt(row.getAttribute('data-i'), 10)
        self._longFired = false
        self._longTimer = setTimeout(function () {
          self._longFired = true
          self._select(i)
          var r = row.getBoundingClientRect()
          self._emitContext(i, r.left + r.width / 2, r.bottom, e)
        }, LONG_PRESS_MS)
      })
      ;['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
        self._win.addEventListener(ev, function () {
          self._clearLong()
        })
      })
      this._viewport.addEventListener('keydown', function (e) {
        if (!self._rows.length) return
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          self._select(Math.min(self._rows.length - 1, Math.max(0, self._selected) + 1))
          self._scrollIntoView(self._selected)
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          self._select(Math.max(0, (self._selected < 0 ? 0 : self._selected) - 1))
          self._scrollIntoView(self._selected)
        } else if (e.key === 'Enter') {
          e.preventDefault()
          if (self._selected >= 0) self._activate(self._selected, e)
        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault()
          if (self._selected >= 0) {
            var el = self._win.querySelector('.row.is-selected')
            var r = el ? el.getBoundingClientRect() : self._viewport.getBoundingClientRect()
            self._emitContext(self._selected, r.left + 40, r.top + 20, e)
          }
        }
      })
    }

    _clearLong() {
      if (this._longTimer) {
        clearTimeout(this._longTimer)
        this._longTimer = null
      }
    }

    _select(i) {
      this._selected = i
      this._paint()
      this.dispatchEvent(
        new CustomEvent('clevos-select', {
          bubbles: true,
          composed: true,
          detail: { index: i, row: this._rows[i] || null },
        })
      )
    }

    _activate(i, orig) {
      this.dispatchEvent(
        new CustomEvent('clevos-activate', {
          bubbles: true,
          composed: true,
          detail: { index: i, row: this._rows[i] || null, originalEvent: orig },
        })
      )
    }

    _emitContext(i, x, y, orig) {
      this.dispatchEvent(
        new CustomEvent('clevos-contextmenu', {
          bubbles: true,
          composed: true,
          detail: {
            index: i,
            row: this._rows[i] || null,
            clientX: x,
            clientY: y,
            originalEvent: orig,
          },
        })
      )
    }

    _scrollIntoView(i) {
      if (i < 0 || !this._viewport) return
      var top = i * ROW_H
      var bottom = top + ROW_H
      var st = this._viewport.scrollTop
      var vh = this._viewport.clientHeight
      if (top < st) this._viewport.scrollTop = top
      else if (bottom > st + vh) this._viewport.scrollTop = bottom - vh
    }

    _paint() {
      if (!this._spacer) return
      var n = this._rows.length
      if (this._empty) {
        if (!n) {
          this._empty.hidden = false
          this._empty.textContent = 'This folder is empty'
          this._spacer.style.height = '0'
          this._win.innerHTML = ''
          return
        }
        this._empty.hidden = true
      }
      this._spacer.style.height = n * ROW_H + 'px'
      var top = this._scroll || 0
      var vh = this._viewport.clientHeight || 200
      var start = Math.max(0, Math.floor(top / ROW_H) - 5)
      var end = Math.min(n, Math.ceil((top + vh) / ROW_H) + 5)
      this._win.style.top = start * ROW_H + 'px'
      var html = ''
      for (var i = start; i < end; i++) {
        var r = this._rows[i] || {}
        var badges = ''
        if (r.git) badges += '<span class="badge" title="git">' + escapeHtml(r.git) + '</span>'
        if (r.ipfs) badges += '<span class="badge" title="ipfs">ipfs</span>'
        var kind = r.kind === 'dir' || r.kind === 'folder' ? 'DIR' : ''
        var sel = i === this._selected ? ' is-selected' : ''
        var sub = r.subtitle ? '<span class="sub">' + escapeHtml(r.subtitle) + '</span>' : ''
        html +=
          '<div class="row' +
          sel +
          '" data-i="' +
          i +
          '" role="option" aria-selected="' +
          (i === this._selected ? 'true' : 'false') +
          '"><span class="kind" aria-hidden="true">' +
          kind +
          '</span><span class="name">' +
          escapeHtml(r.name || '') +
          sub +
          '</span>' +
          badges +
          '</div>'
      }
      this._win.innerHTML = html
    }
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  if (!customElements.get('clevos-finder-list')) {
    customElements.define('clevos-finder-list', ClevosFinderList)
  }
})()
