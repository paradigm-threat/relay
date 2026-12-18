/**
 * <clevos-notepad> — web custom element backed by WASM (ct-notepad-core,
 * the same Rust core the desktop app uses). Falls back to an in-JS buffer
 * if WASM is unavailable. Markdown files use shared `clevosMarkdown`
 * (singleton) for preview. The `form` attribute (desktop|mobile|tv) —
 * or the clevosProfile detector — drives the shared view policy.
 */
;(function () {
  var WASM_URL = '/assets/components/notepad/wasm/ct_notepad_core.js'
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
      if (mod.NotepadWasm) {
        var core = new mod.NotepadWasm()
        // View policy statics live on the class in the wasm-bindgen glue.
        if (typeof mod.NotepadWasm.initialView === 'function') {
          core._wasmInitialView = function (f, m, n) {
            return mod.NotepadWasm.initialView(f, m, n)
          }
        }
        if (typeof mod.NotepadWasm.isEditableForm === 'function') {
          core._wasmEditable = function (f, m, n) {
            return mod.NotepadWasm.isEditableForm(f, m, n)
          }
        }
        return core
      }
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
    '.md-preview img{max-width:100%;height:auto;border-radius:8px;}',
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
      this._filePath = ''
      this._fileHandle = null
      this._mime = 'text/plain'
      this._isMarkdown = false
      this._viewMode = VIEW_MODES.source
      this._lastBlocks = null
      this._onMessage = this._onMessage.bind(this)
      this._schedulePreview = null
      this._onBeforeUnload = (e) => {
        if (this._core && this._core.isDirty()) {
          e.preventDefault()
          e.returnValue = ''
        }
      }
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
        '<button type="button" data-act="open">Open</button>' +
        '<button type="button" data-act="undo">Undo</button>' +
        '<button type="button" data-act="redo">Redo</button>' +
        '<button type="button" data-act="clear">Clear</button>' +
        '<button type="button" data-act="saveas">Save As</button>' +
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
        if (act === 'open') {
          this._openFromPicker().catch(function (e) {
            if (e && e.name !== 'AbortError') {
              console.warn('clevos-notepad: open failed', e)
            }
          })
          return
        }
        if (act === 'undo') this._core.undo()
        if (act === 'redo') this._core.redo()
        if (act === 'clear') this._core.clear()
        if (act === 'save') this._saveToFile(false)
        if (act === 'saveas') this._saveToFile(true)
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
      window.addEventListener('beforeunload', this._onBeforeUnload)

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
      window.removeEventListener('beforeunload', this._onBeforeUnload)
      if (this._previewTimer) clearTimeout(this._previewTimer)
    }

    /** Form factor: `form` attribute wins, then the web detector. */
    _form() {
      var f = this.getAttribute('form')
      if (f === 'desktop' || f === 'mobile' || f === 'tv') return f
      try {
        var prof = window.clevosProfile
        if (prof && prof.formFactor && prof.detect) {
          var ff = prof.formFactor(prof.detect())
          if (ff === 'mobile' || ff === 'tv') return ff
        }
      } catch (e) {}
      return 'desktop'
    }

    /** JS mirror of ct-notepad-core ViewPolicy::for_form allowed modes. */
    _allowedViews(form, markdown) {
      if (!markdown) return ['source']
      if (form === 'tv') return ['preview']
      if (form === 'mobile') return ['preview', 'source']
      return ['preview', 'split', 'source']
    }

    _initialView(form, markdown) {
      if (this._core && typeof this._core._wasmInitialView === 'function') {
        try {
          var v = this._core._wasmInitialView(
            form,
            markdown ? 'text/markdown' : 'text/plain',
            this._fileName || ''
          )
          if (VIEW_MODES[v]) return v
        } catch (e) {}
      }
      return markdown ? 'preview' : 'source'
    }

    /** Directory part of the opened path, for resolving relative images. */
    _docBaseUrl() {
      var p = String(this._filePath || '')
      if (!p) return ''
      try {
        if (/^https?:\/\//i.test(p)) return new URL('.', p).toString()
        if (p.charAt(0) === '/') {
          return location.origin + p.slice(0, p.lastIndexOf('/') + 1)
        }
      } catch (e) {}
      return ''
    }

    async _openFromPicker() {
      var self = this
      function acceptFile(file, handle) {
        return file.text().then(function (text) {
          self._fileHandle = handle || null
          self.openFile({
            name: file.name,
            path: file.name,
            text: text,
            mime: file.type || self._guessMime(file.name),
          })
          self._fileHandle = handle || null
        })
      }
      if (window.showOpenFilePicker) {
        var handles = await window.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'Markdown / text',
              accept: {
                'text/markdown': ['.md', '.markdown'],
                'text/plain': ['.txt', '.md', '.markdown'],
              },
            },
          ],
        })
        var file = await handles[0].getFile()
        await acceptFile(file, handles[0])
        return
      }
      var input = document.createElement('input')
      input.type = 'file'
      input.accept = '.md,.markdown,.txt,text/markdown,text/plain'
      input.addEventListener('change', function () {
        var f = input.files && input.files[0]
        if (f) acceptFile(f, null)
      })
      input.click()
    }

    async _saveToFile(asNew) {
      var text = this._core ? this._core.getText() : this._ta.value
      var pickerTypes = [
        {
          description: 'Markdown / text',
          accept: {
            'text/markdown': ['.md', '.markdown'],
            'text/plain': ['.txt'],
          },
        },
      ]
      if (window.showSaveFilePicker) {
        try {
          var handle = (!asNew && this._fileHandle) || null
          if (!handle) {
            handle = await window.showSaveFilePicker({
              suggestedName: this._fileName || 'untitled.md',
              types: pickerTypes,
            })
          }
          var writable = await handle.createWritable()
          await writable.write(text)
          await writable.close()
          this._fileHandle = handle
          this._fileName = handle.name
          this._filePath = handle.name
          if (this._titleEl) {
            this._titleEl.textContent = 'Notepad — ' + handle.name
          }
          if (this._core) this._core.markSaved()
          this._status.textContent = 'Saved ' + handle.name
          return
        } catch (e) {
          if (e && e.name === 'AbortError') {
            this._status.textContent = 'Save cancelled'
            return
          }
          console.warn('clevos-notepad: file save failed, downloading instead', e)
        }
      }
      try {
        localStorage.setItem('clevos-notepad-draft', text)
      } catch (err) {}
      var blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
      var url = URL.createObjectURL(blob)
      var a = document.createElement('a')
      a.href = url
      a.download = this._fileName || 'untitled.md'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(function () {
        URL.revokeObjectURL(url)
      }, 1000)
      if (this._core) this._core.markSaved()
      this._status.textContent = 'Downloaded ' + (this._fileName || 'untitled.md')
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
      this._filePath = payload.path || ''
      if (!payload.handle) this._fileHandle = null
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
      var allowed = this._allowedViews(this._form(), this._isMarkdown)
      if (allowed.indexOf(mode) < 0) mode = allowed[0]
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
      var form = this._form()
      var allowed = this._allowedViews(form, this._isMarkdown)
      var editable = form !== 'tv'
      if (this._core && typeof this._core._wasmEditable === 'function') {
        try {
          editable = !!this._core._wasmEditable(form, this._mime, this._fileName || '')
        } catch (e) {}
      }
      if (this._ta) this._ta.readOnly = !editable
      if (this._mdToggle) {
        this._mdToggle.classList.toggle(
          'on',
          this._isMarkdown && allowed.length > 1
        )
        var btns = this._mdToggle.querySelectorAll('[data-view]')
        for (var i = 0; i < btns.length; i++) {
          var m = btns[i].getAttribute('data-view')
          btns[i].style.display = allowed.indexOf(m) >= 0 ? '' : 'none'
        }
      }
      this.setViewMode(this._initialView(form, this._isMarkdown))
    }

    _renderPreview(immediate) {
      if (!this._preview || !this._isMarkdown) return
      var md = mdApi()
      if (!md) {
        this._previewFault(new Error('Markdown engine unavailable: /assets/clevos-markdown.js did not load (window.clevosMarkdown is missing)'))
        return
      }
      // Reuse singleton engine — never remount / re-import per keystroke
      var text = this._core ? this._core.getText() : this._ta.value
      var base = this._docBaseUrl()
      var result
      try {
        result = md.renderInto(this._preview, text, base ? { baseUrl: base } : undefined)
      } catch (err) {
        // Contained to the preview pane: the source editor keeps working.
        this._previewFault(err)
        return
      }
      this._lastBlocks = result && result.blocks
      if (immediate) this._syncSourceHighlight()
    }

    _previewFault(err) {
      this._lastBlocks = null
      var C = window.ClevosContain
      if (C) {
        var box = C.boundary('clevos-notepad preview', err)
        box.setAttribute('data-source-line', '1')
        this._preview.replaceChildren(box)
      } else {
        this._preview.textContent = '[clevos-notepad preview] ' + String(err && err.message ? err.message : err)
      }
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
