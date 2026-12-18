/**
 * <clevos-inbox> — web custom element backed by WASM (clevos-inbox core).
 * Falls back to an in-JS InboxState if WASM is unavailable.
 * Lists mail via ClevertreeMcp.call('mail_*') or relay-ops /api/mail/*.
 */
;(function () {
  'use strict'

  var WASM_URL = '/assets/components/inbox/wasm/clevos_inbox.js'
  var DEFAULT_OPS = 'http://127.0.0.1:7780'

  function recipientDomain(to) {
    var s = String(to || '').trim()
    var at = s.lastIndexOf('@')
    if (at < 0) return '(other)'
    var host = s
      .slice(at + 1)
      .replace(/[>,;\s].*$/, '')
      .toLowerCase()
    if (host.indexOf('.') >= 0 && host.length >= 3) return host
    return '(other)'
  }

  function boxKey(m) {
    if (!m) return '(other)'
    if (m.origin) return String(m.origin)
    if (m.box) return String(m.box)
    if (m.host) return String(m.host)
    return recipientDomain(m.to)
  }

  function JsInbox() {
    this._messages = []
    this._status = 'all'
    this._box = 'all'
    this._selected = null
    this._dirty = false
    this._readerDirty = false
    this._host = ''
  }
  JsInbox.prototype.setMessagesJson = function (json) {
    try {
      var parsed = typeof json === 'string' ? JSON.parse(json) : json
      var mail = (parsed && parsed.mail) || parsed || {}
      var msgs = mail.messages || (Array.isArray(mail) ? mail : []) || []
      if (!Array.isArray(msgs)) msgs = []
      this._host = String((parsed && (parsed.host || parsed.mx)) || mail.host || '') || this._host
      this._messages = msgs
        .map(function (m) {
          return {
            id: String(m.id || ''),
            subject: String(m.subject || ''),
            from: String(m.from || ''),
            to: String(m.to || ''),
            date: String(m.date || ''),
            unread: !!m.unread,
            body: String(m.body || ''),
            origin: String(m.origin || ''),
            box: String(m.box || ''),
            host: String(m.host || ''),
          }
        })
        .filter(function (m) {
          return !!m.id
        })
      var sel = this._selected
      if (
        sel &&
        !this._messages.some(function (m) {
          return m.id === sel
        })
      ) {
        this._selected = null
        this._readerDirty = true
      }
      this._dirty = true
      return true
    } catch (e) {
      return false
    }
  }
  JsInbox.prototype.getMessagesJson = function () {
    return JSON.stringify(this._messages)
  }
  JsInbox.prototype.getFilteredJson = function () {
    var status = this._status
    var box = this._box
    var rows = this._messages.filter(function (m) {
      if (status === 'unread' && !m.unread) return false
      if (status === 'read' && m.unread) return false
      if (box !== 'all' && boxKey(m) !== box) return false
      return true
    })
    return JSON.stringify(rows)
  }
  JsInbox.prototype.getBoxKeysJson = function () {
    var keys = []
    var seen = {}
    this._messages.forEach(function (m) {
      var k = boxKey(m)
      if (k && !seen[k]) {
        seen[k] = true
        keys.push(k)
      }
    })
    keys.sort()
    return JSON.stringify(keys)
  }
  JsInbox.prototype.setStatusFilter = function (f) {
    this._status = String(f || 'all')
    this._dirty = true
  }
  JsInbox.prototype.getStatusFilter = function () {
    return this._status
  }
  JsInbox.prototype.setBoxFilter = function (b) {
    this._box = String(b || 'all')
    this._dirty = true
  }
  JsInbox.prototype.getBoxFilter = function () {
    return this._box
  }
  JsInbox.prototype.setSelectedId = function (id) {
    this._selected = id || null
    this._readerDirty = true
    this._dirty = true
  }
  JsInbox.prototype.getSelectedId = function () {
    return this._selected
  }
  JsInbox.prototype.getSelectedJson = function () {
    var id = this._selected
    if (!id) return 'null'
    for (var i = 0; i < this._messages.length; i++) {
      if (this._messages[i].id === id) return JSON.stringify(this._messages[i])
    }
    return 'null'
  }
  JsInbox.prototype.setSelectedBody = function (body) {
    var id = this._selected
    if (!id) return
    for (var i = 0; i < this._messages.length; i++) {
      if (this._messages[i].id === id) {
        this._messages[i].body = String(body || '')
        this._readerDirty = true
        this._dirty = true
        return
      }
    }
  }
  JsInbox.prototype.markReadLocal = function (id) {
    for (var i = 0; i < this._messages.length; i++) {
      if (this._messages[i].id === id) {
        if (this._messages[i].unread) {
          this._messages[i].unread = false
          this._dirty = true
        }
        return true
      }
    }
    return false
  }
  JsInbox.prototype.markAllReadLocal = function () {
    var any = false
    for (var i = 0; i < this._messages.length; i++) {
      if (this._messages[i].unread) {
        this._messages[i].unread = false
        any = true
      }
    }
    if (any) this._dirty = true
  }
  JsInbox.prototype.unreadCount = function () {
    var n = 0
    for (var i = 0; i < this._messages.length; i++) if (this._messages[i].unread) n++
    return n
  }
  JsInbox.prototype.isDirty = function () {
    return this._dirty
  }
  JsInbox.prototype.isReaderDirty = function () {
    return this._readerDirty
  }
  JsInbox.prototype.markClean = function () {
    this._dirty = false
    this._readerDirty = false
  }
  JsInbox.prototype.getHost = function () {
    return this._host
  }
  JsInbox.prototype.setHost = function (h) {
    this._host = String(h || '')
  }
  JsInbox.prototype.statusLine = function () {
    var n = this._messages.length
    var u = this.unreadCount()
    var filt = JSON.parse(this.getFilteredJson()).length
    return (
      (this._dirty ? 'Updated' : 'Ready') +
      ' · ' +
      n +
      ' msg · ' +
      u +
      ' unread · showing ' +
      filt +
      (this._host ? ' · ' + this._host : '')
    )
  }

  async function createCore() {
    try {
      var mod = await import(WASM_URL)
      if (mod.default) await mod.default()
      if (mod.InboxWasm) return new mod.InboxWasm()
    } catch (e) {
      console.warn('clevos-inbox: WASM unavailable, using JS core', e)
    }
    return new JsInbox()
  }

  // relay-ops is a local service: loopback only in OS app mode (clevos-host/1 user agent).
  function allowOps(u) {
    if (!u) return ''
    var host = false
    try {
      host = /clevos-host\//.test(navigator.userAgent || '')
    } catch (_) {}
    if (!host && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(u)) return ''
    return u
  }

  function opsBase() {
    try {
      var q = new URLSearchParams(location.search).get('ops')
      if (q) return allowOps(q.replace(/\/$/, ''))
      var ls = localStorage.getItem('clevos.fleet.opsUrl')
      if (ls) return allowOps(ls.replace(/\/$/, ''))
    } catch (_) {}
    return allowOps(DEFAULT_OPS)
  }

  function storedToken() {
    try {
      if (typeof window !== 'undefined' && window.clevosMcpSession && window.clevosMcpSession.readToken) {
        var t = window.clevosMcpSession.readToken()
        if (t) return t
      }
      return (
        sessionStorage.getItem('clevos.mcp.bearer.v1') ||
        localStorage.getItem('clevertree.mcp.token') ||
        sessionStorage.getItem('clevertree.mcp.token') ||
        ''
      )
    } catch (_) {
      return ''
    }
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  async function mailCall(tool, args) {
    var M = typeof window !== 'undefined' ? window.ClevertreeMcp : null
    if (M && typeof M.call === 'function') {
      if (M.hasToken && !M.hasToken() && M.refresh) {
        try {
          await M.refresh()
        } catch (_) {}
      }
      if (!M.hasToken || M.hasToken()) {
        return M.call(tool, args || {})
      }
    }
    // Fallback: relay-ops loopback HTTP (+ optional Bearer), OS app mode only.
    var tok = storedToken()
    var base = opsBase()
    if (!base) {
      return { ok: false, error: 'mail_unavailable', hint: 'Sign in to read mail.' }
    }
    var headers = { Accept: 'application/json' }
    if (tok) headers.Authorization = 'Bearer ' + tok
    try {
      if (tool === 'mail_list') {
        var lr = await fetch(base + '/api/mail/list', {
          credentials: 'include',
          headers: headers,
        })
        var lj = await lr.json().catch(function () {
          return {}
        })
        if (!lr.ok) {
          return {
            ok: false,
            error: lj.error || 'mail_list_failed',
            hint: tok
              ? String(lj.error || 'HTTP ' + lr.status)
              : 'Sign in with your ClevOS account (Passkey, TOTP, or IRC DM) — then refresh.',
            http_status: lr.status,
          }
        }
        return { ok: true, mail: lj, host: lj.host || lj.mx, messages: lj.messages }
      }
      if (tool === 'mail_read') {
        var id = args && args.id
        var rr = await fetch(base + '/api/mail/message?id=' + encodeURIComponent(id), {
          credentials: 'include',
          headers: headers,
        })
        var rj = await rr.json().catch(function () {
          return {}
        })
        if (!rr.ok) {
          return { ok: false, error: rj.error || 'mail_read_failed', http_status: rr.status }
        }
        return { ok: true, message: rj }
      }
      if (tool === 'mail_mark_read') {
        var mr = await fetch(base + '/api/mail/mark-read', {
          method: 'POST',
          credentials: 'include',
          headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
          body: JSON.stringify({ id: (args && args.id) || '' }),
        })
        var mj = await mr.json().catch(function () {
          return {}
        })
        if (!mr.ok) {
          return { ok: false, error: mj.error || 'mail_mark_read_failed' }
        }
        return { ok: true, message: mj }
      }
      if (tool === 'mail_mark_all_read') {
        var ar = await fetch(base + '/api/mail/mark-read-all', {
          method: 'POST',
          credentials: 'include',
          headers: headers,
        })
        var aj = await ar.json().catch(function () {
          return {}
        })
        if (!ar.ok) {
          return { ok: false, error: aj.error || 'mail_mark_all_failed' }
        }
        return { ok: true, result: aj }
      }
    } catch (eNet) {
      return {
        ok: false,
        error: 'network_error',
        hint:
          'MCP unavailable and relay-ops unreachable (' +
          base +
          '). Unlock Identity in Console/Chat or start relay-ops.',
        detail: String(eNet && eNet.message ? eNet.message : eNet),
      }
    }
    return { ok: false, error: 'unknown_tool' }
  }

  var css = [
    ':host{display:flex;flex-direction:column;min-height:100%;height:100%;',
    'font-family:var(--cv-font,system-ui,sans-serif);color:var(--cv-text,#eaf2f8);',
    'background:var(--cv-background,#0b141f);}',
    '.bar{display:flex;align-items:center;justify-content:space-between;gap:8px;',
    'padding:8px 12px;border-bottom:1px solid var(--cv-border,#344658);',
    'background:var(--cv-surface-raised,#233247);flex-shrink:0;}',
    '.bar h1{margin:0;font-size:20px;font-weight:650;}',
    '.actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}',
    'button{min-height:32px;padding:6px 12px;border-radius:8px;cursor:pointer;',
    'border:1px solid var(--cv-border,#344658);background:var(--cv-surface-raised,#1b2b3b);',
    'color:inherit;font:inherit;font-weight:600;}',
    'button.primary{background:var(--cv-accent,#83d1fa);color:var(--cv-on-accent,#102536);',
    'border-color:var(--cv-accent,#83d1fa);}',
    'button.on,button[aria-pressed="true"]{outline:2px solid var(--cv-accent,#83d1fa);outline-offset:1px;}',
    '.chips{display:flex;gap:6px;flex-wrap:wrap;padding:8px 12px;',
    'border-bottom:1px solid var(--cv-border,#344658);background:var(--cv-surface,#142130);',
    'flex-shrink:0;}',
    '.chips button{min-height:28px;padding:4px 10px;font-size:13px;font-weight:550;}',
    '.chip-badge{margin-left:6px;opacity:0.85;font-size:11px;}',
    '.body{flex:1;display:flex;min-height:0;}',
    '.list{flex:0 0 min(42%,320px);overflow:auto;border-right:1px solid var(--cv-border,#344658);',
    'background:var(--cv-surface-sunken,#101b27);}',
    '.list button.row{display:block;width:100%;text-align:left;border:0;border-radius:0;',
    'border-bottom:1px solid var(--cv-border,#344658);background:transparent;padding:10px 12px;',
    'font-weight:500;}',
    '.list button.row:hover{background:rgba(131,209,250,0.08);}',
    '.list button.row.on{background:rgba(131,209,250,0.14);}',
    '.list button.row.unread .subj{font-weight:700;}',
    '.subj{font-size:14px;line-height:1.3;}',
    '.from{font-size:12px;color:var(--cv-muted,#a4b6c7);margin-top:4px;}',
    '.reader{flex:1;min-width:0;display:flex;flex-direction:column;padding:12px 16px;overflow:auto;}',
    '.reader-meta{font-size:13px;color:var(--cv-muted,#a4b6c7);margin:0 0 8px;}',
    '.reader-subj{margin:0 0 12px;font-size:18px;font-weight:650;}',
    '.reader-body{margin:0;white-space:pre-wrap;font-family:var(--cv-font-mono,ui-monospace,monospace);',
    'font-size:13px;line-height:1.45;flex:1;}',
    '.auth,.empty{padding:24px 16px;color:var(--cv-muted,#a4b6c7);}',
    '.auth code{font-size:12px;}',
    '.err{color:#fca5a5;padding:8px 12px;margin:0;font-size:13px;}',
    '.foot{display:flex;justify-content:space-between;padding:8px 12px;',
    'border-top:1px solid var(--cv-border,#344658);background:var(--cv-surface,#142130);',
    'font-size:12px;color:var(--cv-muted,#a4b6c7);flex-shrink:0;}',
  ].join('')

  class ClevosInbox extends HTMLElement {
    constructor() {
      super()
      this._root = this.attachShadow({ mode: 'open' })
      this._core = null
      this._engine = '…'
      this._authNeeded = false
      this._err = ''
      this._onTok = this._onTok.bind(this)
    }

    connectedCallback() {
      this._root.innerHTML =
        '<style>' +
        css +
        '</style>' +
        '<div class="bar"><h1>Inbox</h1><div class="actions">' +
        '<button type="button" data-act="refresh">Refresh</button>' +
        '<button type="button" data-act="markall">Mark all read</button>' +
        '</div></div>' +
        '<div class="chips" data-status-chips></div>' +
        '<div class="chips" data-box-chips></div>' +
        '<p class="err" data-err hidden></p>' +
        '<div class="body">' +
        '<div class="list" data-list></div>' +
        '<div class="reader" data-reader>' +
        '<p class="empty">Select a message</p></div></div>' +
        '<div class="foot"><span data-status>Loading…</span>' +
        '<span data-engine></span></div>'

      this._statusChips = this._root.querySelector('[data-status-chips]')
      this._boxChips = this._root.querySelector('[data-box-chips]')
      this._list = this._root.querySelector('[data-list]')
      this._reader = this._root.querySelector('[data-reader]')
      this._status = this._root.querySelector('[data-status]')
      this._engineEl = this._root.querySelector('[data-engine]')
      this._errEl = this._root.querySelector('[data-err]')

      this._root.querySelector('.actions').addEventListener('click', (e) => {
        var btn = e.target.closest('[data-act]')
        if (!btn) return
        var act = btn.getAttribute('data-act')
        if (act === 'refresh') void this.refresh()
        if (act === 'markall') void this.markAllRead()
      })
      this._statusChips.addEventListener('click', (e) => {
        var btn = e.target.closest('[data-status]')
        if (!btn || !this._core) return
        this._core.setStatusFilter(btn.getAttribute('data-status'))
        this._paint()
      })
      this._boxChips.addEventListener('click', (e) => {
        var btn = e.target.closest('[data-box]')
        if (!btn || !this._core) return
        this._core.setBoxFilter(btn.getAttribute('data-box'))
        this._paint()
      })
      this._list.addEventListener('click', (e) => {
        var row = e.target.closest('[data-id]')
        if (!row) return
        void this.openMessage(row.getAttribute('data-id'))
      })

      window.addEventListener('clevertree-mcp-token', this._onTok)

      createCore().then((core) => {
        this._core = core
        this._engine =
          core.constructor && core.constructor.name === 'InboxWasm' ? 'WASM' : 'JS'
        this._engineEl.textContent = this._engine + ' core'
        void this.refresh()
      })
    }

    disconnectedCallback() {
      window.removeEventListener('clevertree-mcp-token', this._onTok)
    }

    _onTok() {
      void this.refresh()
    }

    _setErr(msg) {
      this._err = msg || ''
      if (!this._errEl) return
      if (!msg) {
        this._errEl.hidden = true
        this._errEl.textContent = ''
        return
      }
      this._errEl.hidden = false
      this._errEl.textContent = msg
    }

    async refresh() {
      if (!this._core) return
      if (this._status) this._status.textContent = 'Loading…'
      var data = await mailCall('mail_list', {})
      if (!data || data.ok === false) {
        this._authNeeded =
          !data ||
          data.error === 'authentication_required' ||
          data.error === 'mcp_unavailable' ||
          data.http_status === 401 ||
          data.http_status === 403
        this._core.setMessagesJson(JSON.stringify({ messages: [] }))
        this._setErr(
          String(
            (data && (data.hint || data.error)) ||
              'Sign in above (Passkey, authenticator code, or IRC approval) to open Inbox.'
          )
        )
        this._paint()
        return
      }
      this._authNeeded = false
      this._setErr('')
      var payload = {
        host: data.host || (data.mail && data.mail.host) || '',
        mx: data.mx || (data.mail && data.mail.mx) || '',
        messages: (data.mail && data.mail.messages) || data.messages || [],
      }
      if (!Array.isArray(payload.messages) && data.mail && Array.isArray(data.mail)) {
        payload.messages = data.mail
      }
      this._core.setMessagesJson(JSON.stringify(payload))
      if (payload.host) this._core.setHost(String(payload.host))
      this._paint()
    }

    async openMessage(id) {
      if (!this._core || !id) return
      this._core.setSelectedId(id)
      this._paint()
      var data = await mailCall('mail_read', { id: id })
      if (!data || data.ok === false) {
        this._setErr(String((data && (data.hint || data.error)) || 'read_failed'))
        return
      }
      this._setErr('')
      var msg = data.message || {}
      if (msg.body != null) this._core.setSelectedBody(String(msg.body))
      this._core.markReadLocal(id)
      void mailCall('mail_mark_read', { id: id })
      this._paint()
    }

    async markAllRead() {
      var data = await mailCall('mail_mark_all_read', {})
      if (!data || data.ok === false) {
        this._setErr(String((data && (data.hint || data.error)) || 'mark_all_failed'))
        return
      }
      if (this._core) this._core.markAllReadLocal()
      void this.refresh()
    }

    _paint() {
      if (!this._core) return
      var status = this._core.getStatusFilter()
      var box = this._core.getBoxFilter()
      var statusDefs = [
        { id: 'all', label: 'All' },
        { id: 'unread', label: 'Unread' },
        { id: 'read', label: 'Read' },
      ]
      this._statusChips.innerHTML = statusDefs
        .map(function (c) {
          return (
            '<button type="button" data-status="' +
            c.id +
            '" class="' +
            (status === c.id ? 'on' : '') +
            '" aria-pressed="' +
            (status === c.id ? 'true' : 'false') +
            '">' +
            c.label +
            '</button>'
          )
        })
        .join('')

      var boxKeys = []
      try {
        boxKeys = JSON.parse(this._core.getBoxKeysJson()) || []
      } catch (_) {}
      var boxChips = [{ id: 'all', label: 'All boxes' }].concat(
        boxKeys.map(function (k) {
          return { id: k, label: k }
        })
      )
      var msgsAll = []
      try {
        msgsAll = JSON.parse(this._core.getMessagesJson()) || []
      } catch (_) {}
      var self = this
      this._boxChips.innerHTML = boxChips
        .map(function (c) {
          var unread = 0
          if (c.id === 'all') unread = self._core.unreadCount()
          else {
            msgsAll.forEach(function (m) {
              if (m.unread && boxKey(m) === c.id) unread++
            })
          }
          return (
            '<button type="button" data-box="' +
            esc(c.id) +
            '" class="' +
            (box === c.id ? 'on' : '') +
            '" aria-pressed="' +
            (box === c.id ? 'true' : 'false') +
            '">' +
            esc(c.label) +
            (unread
              ? '<span class="chip-badge">' + unread + '</span>'
              : '') +
            '</button>'
          )
        })
        .join('')

      if (this._authNeeded) {
        this._list.innerHTML =
          '<div class="auth"><p><strong>Authentication required</strong></p>' +
          '<p>Sign in with the panel above: Passkey, a 6-digit authenticator code, or ' +
          '<strong>Approve via IRC</strong> (send the shown <code>!auth approve</code> line to relay-ops).</p>' +
          '<p>The inbox loads once you are signed in.</p></div>'
        this._reader.innerHTML = ''
        this._status.textContent = this._core.statusLine()
        return
      }

      var filtered = []
      try {
        filtered = JSON.parse(this._core.getFilteredJson()) || []
      } catch (_) {}
      var selected = this._core.getSelectedId()
      if (!filtered.length) {
        this._list.innerHTML = '<div class="empty">No messages in this filter.</div>'
      } else {
        this._list.innerHTML = filtered
          .map(function (m) {
            return (
              '<button type="button" class="row' +
              (m.unread ? ' unread' : '') +
              (selected === m.id ? ' on' : '') +
              '" data-id="' +
              esc(m.id) +
              '"><div class="subj">' +
              esc(m.subject || '(no subject)') +
              '</div><div class="from">' +
              esc(m.from || '') +
              (m.date ? ' · ' + esc(m.date) : '') +
              (boxKey(m) ? ' · ' + esc(boxKey(m)) : '') +
              '</div></button>'
            )
          })
          .join('')
      }

      var sel = null
      try {
        sel = JSON.parse(this._core.getSelectedJson())
      } catch (_) {}
      if (!sel) {
        this._reader.innerHTML = '<p class="empty">Select a message</p>'
      } else {
        this._reader.innerHTML =
          '<h2 class="reader-subj">' +
          esc(sel.subject || '(no subject)') +
          '</h2>' +
          '<p class="reader-meta">' +
          esc(sel.from || '') +
          (sel.date ? ' · ' + esc(sel.date) : '') +
          (sel.to ? ' → ' + esc(sel.to) : '') +
          '</p>' +
          '<pre class="reader-body">' +
          esc(sel.body || '…') +
          '</pre>'
      }

      this._status.textContent = this._core.statusLine()
      this._core.markClean()
    }
  }

  if (!customElements.get('clevos-inbox')) {
    customElements.define('clevos-inbox', ClevosInbox)
  }
})()
