/**
 * <clevos-finder-list> — native-ish virtualized file list scaffold (web CE).
 * Props: rows JSON [{ name, kind, git?, ipfs? }]
 * @see docs/NATIVE_COMPONENTS.md
 */
;(function () {
  var ROW_H = 28

  class ClevosFinderList extends HTMLElement {
    constructor() {
      super()
      this._rows = []
      this._scroll = 0
      this._root = this.attachShadow({ mode: 'open' })
    }

    static get observedAttributes() {
      return ['rows']
    }

    connectedCallback() {
      this._parseRows()
      this._render()
      this._root.addEventListener('scroll', (e) => {
        if (e.target === this._viewport) {
          this._scroll = this._viewport.scrollTop
          this._paint()
        }
      })
    }

    attributeChangedCallback() {
      this._parseRows()
      this._paint()
    }

    set rows(v) {
      this._rows = Array.isArray(v) ? v : []
      this.setAttribute('rows', JSON.stringify(this._rows))
      this._paint()
    }

    get rows() {
      return this._rows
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
        '.vp{height:100%;overflow:auto;position:relative;background:transparent}' +
        '.spacer{width:100%}' +
        '.win{position:absolute;left:0;right:0}' +
        '.row{display:flex;align-items:center;gap:8px;padding:0 10px;height:' +
        ROW_H +
        'px;border-bottom:1px solid color-mix(in srgb, currentColor 12%, transparent);cursor:default}' +
        '.row:hover{background:color-mix(in srgb, currentColor 8%, transparent)}' +
        '.badge{font-size:10px;text-transform:uppercase;opacity:.75;border:1px solid currentColor;border-radius:4px;padding:0 4px}' +
        '.name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '</style><div class="vp"><div class="spacer"></div><div class="win"></div></div>'
      this._viewport = this._root.querySelector('.vp')
      this._spacer = this._root.querySelector('.spacer')
      this._win = this._root.querySelector('.win')
      this._paint()
    }

    _paint() {
      if (!this._spacer) return
      var n = this._rows.length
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
        if (r.git) badges += '<span class="badge" title="git">' + r.git + '</span>'
        if (r.ipfs) badges += '<span class="badge" title="ipfs">ipfs</span>'
        html +=
          '<div class="row" data-i="' +
          i +
          '"><span class="name">' +
          escapeHtml(r.name || '') +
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
