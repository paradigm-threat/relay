/**
 * <clevos-notepad> — web custom element backed by WASM (clevos-notepad core).
 * Falls back to an in-JS buffer if WASM is unavailable.
 * Markdown files use shared `clevosMarkdown` (singleton) for dual-mode view.
 */
;(function () {
  var WASM_URL = '/assets/notepad-wasm/clevos_notepad.js'
  var VIEW_MODES = { source: 'source', preview: 'preview', split: 'split' }

  function JsBuffer() {
    this._text = ''
    this._undo = []
    this._redo = []
    this._dirty = false
  }
  JsBuffer.prototype.getText = function () {
    return this._text
  }
  JsBuffer.prototype.setText = function (v) {
    if (v === this._text) return
    this._undo.push(this._text)
    if (this._undo.length > 64) this._undo.shift()
    this._redo = []
    this._text = v
    this._dirty = true
  }
  JsBuffer.prototype.clear = function () {
    this.setText('')
  }
  JsBuffer.prototype.undo = function () {
    if (!this._undo.length) return false
    this._redo.push(this._text)
    this._text = this._undo.pop()
    this._dirty = true
    return true
  }
  JsBuffer.prototype.redo = function () {
    if (!this._redo.length) return false
    this._undo.push(this._text)
    this._text = this._redo.pop()
    this._dirty = true
    return true
  }
  JsBuffer.prototype.isDirty = function () {
    return this._dirty
  }
  JsBuffer.prototype.markSaved = function () {
    this._dirty = false
  }
  JsBuffer.prototype.charCount = function () {
    return Array.from(this._text).length
  }
  JsBuffer.prototype.lineCount = function () {
    return this._text ? this._text.split(/\n/).length : 1
  }
  JsBuffer.prototype.statusLine = function () {
    return (
      (this._dirty ? 'Edited' : 'Ready') +
      ' · ' +
      this.charCount() +
      ' chars · ' +
      this.lineCount() +
      ' lines'
    )
  }

  async function createCore() {
    try {
      var mod = await import(WASM_URL)
      if (mod.default) await mod.default()
      if (mod.NotepadWasm) return new mod.NotepadWasm()
    } catch (e) {
      console.warn('clevos-notepad: WASM unavailable, using JS buffer', e)
    }
    return new JsBuffer()
  }

  function mdApi() {
    return typeof window !== 'undefined' ? window.clevosMarkdown : null
  }

  var css = [
    ':host{display:flex;flex-direction:column;min-height:100%;height:100%;',
    'font-family:var(--cv-font,system-ui,sans-serif);color:var(--cv-text,#eaf2f8);',
    'background:var(--cv-background,#0b141f);}',
    '.bar{display:flex;align-items:center;justify-content:space-between;gap:8px;',
    'padding:8px 12px;border-bottom:1px solid var(--cv-border,#344658);',
    'background:var(--cv-surface-raised,#233247);flex-shrink:0;opacity:1;}',
    '.bar h1{margin:0;font-size:20px;font-weight:650;}',
    '.actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}',
    'button{min-height:32px;padding:6px 12px;border-radius:8px;cursor:pointer;',
    'border:1px solid var(--cv-border,#344658);background:var(--cv-surface-raised,#1b2b3b);',
    'color:inherit;font:inherit;font-weight:600;}',
    'button.primary{background:var(--cv-accent,#83d1fa);color:var(--cv-on-accent,#102536);',
    'border-color:var(--cv-accent,#83d1fa);}',
    'button[aria-pressed="true"]{outline:2px solid var(--cv-accent,#83d1fa);outline-offset:1px;}',
    '.md-toggle{display:none;gap:4px;}',
    '.md-toggle.on{display:flex;}',
    '.body{flex:1;display:flex;min-height:0;}',
    '.pane-source{flex:1;display:flex;min-width:0;min-height:0;}',
    '.pane-preview{flex:1;display:none;min-width:0;min-height:0;overflow:auto;',
    'padding:16px 24px;background:var(--cv-surface-sunken,#101b27);',
    'border-left:1px solid var(--cv-border,#344658);}',
    ':host([data-view="preview"]) .pane-source{display:none;}',
    ':host([data-view="preview"]) .pane-preview{display:block;border-left:0;}',
    ':host([data-view="split"]) .pane-preview{display:block;}',
    'textarea{flex:1;width:100%;border:0;resize:none;padding:16px 24px;',
    'font-family:var(--cv-font-mono,ui-monospace,monospace);font-size:15px;line-height:24px;',
    'background:var(--cv-surface-sunken,#101b27);color:inherit;outline:none;}',
    '.md-preview{font-size:15px;line-height:1.55;max-width:52rem;}',
    '.md-preview h1,.md-preview h2,.md-preview h3,.md-preview h4{margin:0.8em 0 0.4em;line-height:1.25;}',
    '.md-preview h1{font-size:1.6em;}.md-preview h2{font-size:1.35em;}.md-preview h3{font-size:1.15em;}',
    '.md-preview p,.md-preview ul,.md-preview ol,.md-preview blockquote,.md-preview pre{margin:0.6em 0;}',
    '.md-preview ul,.md-preview ol{padding-left:1.4em;}',
    '.md-preview blockquote{border-left:3px solid var(--cv-border,#344658);padding-left:12px;',
    'color:var(--cv-muted,#a4b6c7);}',
    '.md-preview pre{padding:12px;border-radius:8px;overflow:auto;',
    'background:var(--cv-surface,#142130);border:1px solid var(--cv-border,#344658);}',
    '.md-preview code{font-family:var(--cv-font-mono,ui-monospace,monospace);font-size:0.92em;}',
    '.md-preview pre code{font-size:0.88em;}',
    '.md-preview a{color:var(--cv-accent,#83d1fa);}',
    '.md-preview [data-source-line].md-hl{background:rgba(131,209,250,0.12);',
    'outline:1px solid rgba(131,209,250,0.35);border-radius:4px;}',
    '.foot{display:flex;justify-content:space-between;padding:8px 12px;',
    'border-top:1px solid var(--cv-border,#344658);background:var(--cv-surface,#142130);',
    'font-size:12px;color:var(--cv-muted,#a4b6c7);flex-shrink:0;}',
    '.engine{opacity:0.85;}',
  ].join('')

  class ClevosNotepad extends HTMLElement {
    constructor() {
      super()
      this._root = this.attachShadow({ mode: 'open' })
      this._core = null
      this._engine = '…'
      this._fileName = ''
      this._mime = 'text/plain'
      this._isMarkdown = false
      this._viewMode = VIEW_MODES.source
      this._lastBlocks = null
      this._onMessage = this._onMessage.bind(this)
      this._schedulePreview = null
    }

    connectedCallback() {
      this._root.innerHTML =
        '<style>' +
        css +
        '</style>' +
        '<div class="bar"><h1 data-title>Notepad</h1><div class="actions">' +
        '<div class="md-toggle" data-md-toggle role="group" aria-label="Markdown view">' +
        '<button type="button" data-view="source" title="Source">Source</button>' +
        '<button type="button" data-view="split" title="Split">Split</button>' +
        '<button type="button" data-view="preview" title="Preview">Preview</button>' +
        '</div>' +
        '<button type="button" data-act="undo">Undo</button>' +
        '<button type="button" data-act="redo">Redo</button>' +
        '<button type="button" data-act="clear">Clear</button>' +
        '<button type="button" class="primary" data-act="save">Save</button>' +
        '</div></div>' +
        '<div class="body">' +
        '<div class="pane-source"><textarea spellcheck="true" placeholder="Type notes…"></textarea></div>' +
        '<div class="pane-preview"><div class="md-preview" data-preview></div></div>' +
        '</div>' +
        '<div class="foot"><span data-status>Loading…</span>' +
        '<span class="engine" data-engine></span></div>'

      this._ta = this._root.querySelector('textarea')
      this._preview = this._root.querySelector('[data-preview]')
      this._status = this._root.querySelector('[data-status]')
      this._engineEl = this._root.querySelector('[data-engine]')
      this._titleEl = this._root.querySelector('[data-title]')
      this._mdToggle = this._root.querySelector('[data-md-toggle]')

      var md = mdApi()
      var debounceMs = md && md.previewDebounceMs != null ? md.previewDebounceMs : 160
      var self = this
      if (md && md.createDebouncedRenderer) {
        this._schedulePreview = md.createDebouncedRenderer(function () {
          self._renderPreview(false)
        }, debounceMs)
      } else {
        this._schedulePreview = function () {
          if (self._previewTimer) clearTimeout(self._previewTimer)
          self._previewTimer = setTimeout(function () {
            self._renderPreview(false)
          }, debounceMs)
        }
      }

      this._root.querySelector('.actions').addEventListener('click', (e) => {
        var viewBtn = e.target.closest('[data-view]')
        if (viewBtn && this._mdToggle.contains(viewBtn)) {
          this.setViewMode(viewBtn.getAttribute('data-view'))
          return
        }
        var btn = e.target.closest('[data-act]')
        if (!btn || !this._core) return
        var act = btn.getAttribute('data-act')
        if (act === 'undo') this._core.undo()
        if (act === 'redo') this._core.redo()
        if (act === 'clear') this._core.clear()
        if (act === 'save') {
          try {
            localStorage.setItem('clevos-notepad-draft', this._core.getText())
          } catch (err) {}
          this._core.markSaved()
        }
        this._syncFromCore()
      })
      this._ta.addEventListener('input', () => {
        if (!this._core) return
        this._core.setText(this._ta.value)
        this._status.textContent = this._core.statusLine()
        if (this._isMarkdown && this._viewMode !== VIEW_MODES.source) {
          this._schedulePreview()
        }
      })
      this._ta.addEventListener('keyup', () => this._syncSourceHighlight())
      this._ta.addEventListener('click', () => this._syncSourceHighlight())
      this._preview.addEventListener('click', (e) => {
        var mdNow = mdApi()
        if (!mdNow || !mdNow.lineMap) return
        var hit = mdNow.lineMap.lineForElement(e.target)
        if (!hit) return
        this._jumpToSourceLine(hit.line)
      })
      window.addEventListener('message', this._onMessage)

      createCore().then((core) => {
        this._core = core
        this._engine = core.constructor && core.constructor.name === 'NotepadWasm' ? 'WASM' : 'JS'
        this._engineEl.textContent = this._engine + ' core'
        var opened = this._loadFromQuery()
        if (!opened) {
          try {
            var saved = localStorage.getItem('clevos-notepad-draft')
            if (saved) core.setText(saved)
          } catch (e) {}
        }
        this._syncFromCore()
      })
    }

    disconnectedCallback() {
      window.removeEventListener('message', this._onMessage)
      if (this._previewTimer) clearTimeout(this._previewTimer)
    }

    /**
     * Finder / WM open hook:
     * - ?ticket=… → sessionStorage clevos.notepad.ticket.<id>
     * - ?path=&name=&mime= → placeholder text when no ticket
     * - postMessage { type:'clevos:open-file', name, path, text, mime }
     */
    openFile(payload) {
      if (!payload) return
      var text = payload.text
      if (text == null) {
        text =
          '# ' +
          (payload.name || 'untitled.txt') +
          '\n\nOpened from Finder.\nPath: ' +
          (payload.path || '') +
          '\n'
      }
      this._fileName = payload.name || ''
      this._mime = payload.mime || this._guessMime(this._fileName)
      this._isMarkdown = this._detectMarkdown(this._mime, this._fileName)
      if (this._titleEl) {
        this._titleEl.textContent = this._fileName ? 'Notepad — ' + this._fileName : 'Notepad'
      }
      if (!this._core) {
        this._pendingOpen = {
          name: this._fileName,
          path: payload.path,
          text: text,
          mime: this._mime,
        }
        return
      }
      this._core.setText(text)
      this._core.markSaved()
      this._applyMarkdownChrome()
      this._syncFromCore()
    }

    setViewMode(mode) {
      if (!VIEW_MODES[mode]) return
      this._viewMode = mode
      this.setAttribute('data-view', mode)
      var buttons = this._mdToggle ? this._mdToggle.querySelectorAll('[data-view]') : []
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].setAttribute(
          'aria-pressed',
          buttons[i].getAttribute('data-view') === mode ? 'true' : 'false'
        )
      }
      if (mode !== VIEW_MODES.source) this._renderPreview(true)
    }

    _guessMime(name) {
      if (window.clevosAssoc && window.clevosAssoc.guessMime) {
        return window.clevosAssoc.guessMime({ name: name })
      }
      var n = String(name || '').toLowerCase()
      if (/\.(md|markdown)$/.test(n)) return 'text/markdown'
      return 'text/plain'
    }

    _detectMarkdown(mime, name) {
      var md = mdApi()
      if (md && md.isMarkdown) return md.isMarkdown(mime, name)
      var m = String(mime || '').toLowerCase()
      if (m === 'text/markdown' || m === 'text/x-markdown') return true
      return /\.(md|markdown)$/i.test(String(name || ''))
    }

    _applyMarkdownChrome() {
      if (!this._mdToggle) return
      if (this._isMarkdown) {
        this._mdToggle.classList.add('on')
        // Default markdown open: split (source + rendered)
        this.setViewMode(VIEW_MODES.split)
      } else {
        this._mdToggle.classList.remove('on')
        this.setViewMode(VIEW_MODES.source)
      }
    }

    _renderPreview(immediate) {
      if (!this._preview || !this._isMarkdown) return
      var md = mdApi()
      if (!md) {
        this._preview.innerHTML =
          '<p data-source-line="1"><em>Markdown engine unavailable</em></p>'
        return
      }
      // Reuse singleton engine — never remount / re-import per keystroke
      var text = this._core ? this._core.getText() : this._ta.value
      var result = md.renderInto(this._preview, text)
      this._lastBlocks = result && result.blocks
      if (immediate) this._syncSourceHighlight()
    }

    _syncSourceHighlight() {
      if (!this._preview || this._viewMode === VIEW_MODES.source) return
      var md = mdApi()
      if (!md || !md.lineMap) return
      var line = this._caretLine()
      var prev = this._preview.querySelectorAll('.md-hl')
      for (var i = 0; i < prev.length; i++) prev[i].classList.remove('md-hl')
      var el = md.lineMap.elementForLine(this._preview, line)
      if (el) el.classList.add('md-hl')
    }

    _caretLine() {
      var pos = this._ta.selectionStart || 0
      var before = this._ta.value.slice(0, pos)
      return before.split(/\n/).length
    }

    _jumpToSourceLine(line) {
      if (!this._ta || line < 1) return
      if (this._viewMode === VIEW_MODES.preview) this.setViewMode(VIEW_MODES.split)
      var lines = this._ta.value.split(/\n/)
      var offset = 0
      for (var i = 0; i < line - 1 && i < lines.length; i++) {
        offset += lines[i].length + 1
      }
      var end = offset + (lines[line - 1] ? lines[line - 1].length : 0)
      this._ta.focus()
      this._ta.setSelectionRange(offset, end)
      this._syncSourceHighlight()
    }

    _onMessage(ev) {
      var data = ev && ev.data
      if (!data || data.type !== 'clevos:open-file') return
      this.openFile(data)
    }

    _loadFromQuery() {
      try {
        var q = new URLSearchParams(location.search)
        var ticket = q.get('ticket')
        if (ticket && window.clevosAssoc && window.clevosAssoc.consumeOpenTicket) {
          var payload = window.clevosAssoc.consumeOpenTicket(ticket)
          if (payload) {
            this.openFile(payload)
            return true
          }
        }
        if (ticket) {
          try {
            var raw = sessionStorage.getItem('clevos.notepad.ticket.' + ticket)
            if (raw) {
              sessionStorage.removeItem('clevos.notepad.ticket.' + ticket)
              this.openFile(JSON.parse(raw))
              return true
            }
          } catch (e) {}
        }
        var name = q.get('name')
        var path = q.get('path')
        var mime = q.get('mime') || undefined
        var src = q.get('src')
        if (src && /^\/[A-Za-z0-9_./-]+$/.test(src)) {
          var self = this
          fetch(src)
            .then(function (r) {
              return r.ok ? r.text() : Promise.reject(r.status)
            })
            .then(function (text) {
              var base = src.split('/').pop() || 'document.md'
              self.openFile({
                name: name || base,
                path: path || src,
                mime: mime || (/\.md$/i.test(base) ? 'text/markdown' : 'text/plain'),
                text: text,
              })
            })
            .catch(function () {
              self.openFile({
                name: name || 'document.md',
                path: src,
                mime: mime || 'text/markdown',
                text: '# Could not load\n\nFailed to fetch `' + src + '`.\n',
              })
            })
          return true
        }
        if (name || path) {
          this.openFile({
            name: name || 'untitled.txt',
            path: path || '',
            mime: mime,
            text:
              '# ' +
              (name || 'untitled.txt') +
              '\n\nOpened from Finder (query stub).\nPath: ' +
              (path || '') +
              '\n',
          })
          return true
        }
      } catch (e) {}
      if (this._pendingOpen) {
        this.openFile(this._pendingOpen)
        this._pendingOpen = null
        return true
      }
      return false
    }

    _syncFromCore() {
      if (!this._core) return
      var t = this._core.getText()
      if (this._ta.value !== t) this._ta.value = t
      this._status.textContent = this._core.statusLine()
      if (this._isMarkdown && this._viewMode !== VIEW_MODES.source) {
        this._renderPreview(true)
      }
    }
  }

  if (!customElements.get('clevos-notepad')) {
    customElements.define('clevos-notepad', ClevosNotepad)
  }
})()
