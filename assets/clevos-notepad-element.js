/**
 * <clevos-notepad> — web custom element backed by WASM (clevos-notepad core).
 * Falls back to an in-JS buffer if WASM is unavailable.
 */
;(function () {
  var WASM_URL = '/assets/notepad-wasm/clevos_notepad.js'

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

  var css = [
    ':host{display:flex;flex-direction:column;min-height:100%;height:100%;',
    'font-family:var(--cv-font,system-ui,sans-serif);color:var(--cv-text,#eaf2f8);',
    'background:var(--cv-background,#0b141f);}',
    '.bar{display:flex;align-items:center;justify-content:space-between;gap:8px;',
    'padding:8px 12px;border-bottom:1px solid var(--cv-border,#344658);',
    'background:var(--cv-surface,#142130);flex-shrink:0;}',
    '.bar h1{margin:0;font-size:20px;font-weight:650;}',
    '.actions{display:flex;gap:8px;flex-wrap:wrap;}',
    'button{min-height:32px;padding:6px 12px;border-radius:8px;cursor:pointer;',
    'border:1px solid var(--cv-border,#344658);background:var(--cv-surface-raised,#1b2b3b);',
    'color:inherit;font:inherit;font-weight:600;}',
    'button.primary{background:var(--cv-accent,#83d1fa);color:var(--cv-on-accent,#102536);',
    'border-color:var(--cv-accent,#83d1fa);}',
    'textarea{flex:1;width:100%;border:0;resize:none;padding:16px 24px;',
    'font-family:var(--cv-font-mono,ui-monospace,monospace);font-size:15px;line-height:24px;',
    'background:var(--cv-surface-sunken,#101b27);color:inherit;outline:none;}',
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
    }

    connectedCallback() {
      this._root.innerHTML =
        '<style>' +
        css +
        '</style>' +
        '<div class="bar"><h1>Notepad</h1><div class="actions">' +
        '<button type="button" data-act="undo">Undo</button>' +
        '<button type="button" data-act="redo">Redo</button>' +
        '<button type="button" data-act="clear">Clear</button>' +
        '<button type="button" class="primary" data-act="save">Save</button>' +
        '</div></div>' +
        '<textarea spellcheck="true" placeholder="Type notes…"></textarea>' +
        '<div class="foot"><span data-status>Loading…</span>' +
        '<span class="engine" data-engine></span></div>'

      this._ta = this._root.querySelector('textarea')
      this._status = this._root.querySelector('[data-status]')
      this._engineEl = this._root.querySelector('[data-engine]')
      this._root.querySelector('.actions').addEventListener('click', (e) => {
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
      })

      createCore().then((core) => {
        this._core = core
        this._engine = core.constructor && core.constructor.name === 'NotepadWasm' ? 'WASM' : 'JS'
        this._engineEl.textContent = this._engine + ' core'
        try {
          var saved = localStorage.getItem('clevos-notepad-draft')
          if (saved) core.setText(saved)
        } catch (e) {}
        this._syncFromCore()
      })
    }

    _syncFromCore() {
      if (!this._core) return
      var t = this._core.getText()
      if (this._ta.value !== t) this._ta.value = t
      this._status.textContent = this._core.statusLine()
    }
  }

  if (!customElements.get('clevos-notepad')) {
    customElements.define('clevos-notepad', ClevosNotepad)
  }
})()
