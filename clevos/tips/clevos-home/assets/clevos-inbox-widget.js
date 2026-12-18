/**
 * Compact Inbox widget — unread count + latest subject.
 * Click opens the full Inbox app via WM / CustomEvent.
 * Used by clevos-fleet-hook and desktop embeds.
 */
;(function (global) {
  'use strict'

  var DEFAULT_OPS = 'http://127.0.0.1:7780'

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
      if (global.clevosMcpSession && global.clevosMcpSession.readToken) {
        var t = global.clevosMcpSession.readToken()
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

  function openInboxApp(detail) {
    detail = detail || { id: 'inbox', href: '/inbox/', title: 'Inbox' }
    try {
      if (global.clevosWm && typeof global.clevosWm.openApp === 'function') {
        global.clevosWm.openApp(detail)
        return true
      }
    } catch (_) {}
    try {
      if (global.clevosWM && typeof global.clevosWM.open === 'function') {
        global.clevosWM.open(detail)
        return true
      }
    } catch (_) {}
    try {
      global.dispatchEvent(new CustomEvent('clevos:open-app', { detail: detail }))
      return true
    } catch (_) {}
    try {
      location.href = detail.href || '/inbox/'
    } catch (_) {}
    return false
  }

  async function fetchMailSummary() {
    var M = global.ClevertreeMcp
    if (M && typeof M.call === 'function') {
      if (M.hasToken && !M.hasToken() && M.refresh) {
        try {
          await M.refresh()
        } catch (_) {}
      }
      if (!M.hasToken || M.hasToken()) {
        var data = await M.call('mail_list', {})
        if (data && data.ok !== false) {
          var msgs =
            (data.mail && data.mail.messages) ||
            data.messages ||
            (Array.isArray(data.mail) ? data.mail : []) ||
            []
          if (!Array.isArray(msgs)) msgs = []
          return { ok: true, messages: msgs, auth: true }
        }
        return {
          ok: false,
          auth: false,
          error: (data && (data.hint || data.error)) || 'locked',
        }
      }
    }
    if (!opsBase()) return { ok: false, auth: false, error: 'sign in to read mail' }
    var tok = storedToken()
    var headers = { Accept: 'application/json' }
    if (tok) headers.Authorization = 'Bearer ' + tok
    try {
      var res = await fetch(opsBase() + '/api/mail/list', {
        credentials: 'include',
        headers: headers,
      })
      var j = await res.json().catch(function () {
        return {}
      })
      if (!res.ok) {
        return {
          ok: false,
          auth: res.status !== 401 && res.status !== 403,
          error: j.error || 'HTTP ' + res.status,
        }
      }
      return { ok: true, messages: j.messages || [], auth: true }
    } catch (e) {
      return { ok: false, auth: false, error: 'unreachable' }
    }
  }

  function paint(el, state) {
    var unread = state.unread || 0
    var latest = state.latest || ''
    var locked = !!state.locked
    el.innerHTML =
      '<button type="button" class="clevos-inbox-widget" style="' +
      'display:flex;flex-direction:column;align-items:flex-start;gap:4px;' +
      'width:100%;text-align:left;padding:10px 12px;border-radius:10px;cursor:pointer;' +
      'border:1px solid var(--cv-border,#344658);background:var(--cv-surface,#142130);' +
      'color:inherit;font:inherit;">' +
      '<span style="display:flex;align-items:center;gap:8px;font-weight:650;">' +
      'Inbox' +
      (locked
        ? '<span style="font-size:11px;font-weight:500;opacity:0.75;">locked</span>'
        : '<span style="min-width:1.5em;padding:1px 6px;border-radius:999px;font-size:12px;' +
          'background:' +
          (unread ? 'var(--cv-accent,#83d1fa)' : 'var(--cv-border,#344658)') +
          ';color:' +
          (unread ? 'var(--cv-on-accent,#102536)' : 'inherit') +
          ';">' +
          unread +
          '</span>') +
      '</span>' +
      '<span style="font-size:12px;color:var(--cv-muted,#a4b6c7);overflow:hidden;' +
      'text-overflow:ellipsis;white-space:nowrap;max-width:100%;">' +
      esc(
        locked
          ? 'Sign in with your ClevOS account'
          : latest || (unread ? 'Unread mail' : 'All caught up')
      ) +
      '</span></button>'
  }

  /**
   * @param {HTMLElement} el
   * @param {{ onOpen?: function, pollMs?: number }} opts
   */
  function mount(el, opts) {
    opts = opts || {}
    if (!el) return { refresh: function () {}, destroy: function () {} }

    var timer = null
    var onTok = function () {
      void refresh()
    }

    function open() {
      if (typeof opts.onOpen === 'function') {
        opts.onOpen()
        return
      }
      openInboxApp({ id: 'inbox', href: '/inbox/', title: 'Inbox' })
    }

    async function refresh() {
      var summary = await fetchMailSummary()
      if (!summary.ok) {
        paint(el, { unread: 0, latest: '', locked: !summary.auth })
        return
      }
      var msgs = summary.messages || []
      var unread = 0
      var latest = ''
      for (var i = 0; i < msgs.length; i++) {
        if (msgs[i].unread) unread++
      }
      if (msgs.length) {
        var top =
          msgs.find(function (m) {
            return m.unread
          }) || msgs[0]
        latest = String((top && top.subject) || '(no subject)')
      }
      paint(el, { unread: unread, latest: latest, locked: false })
    }

    el.onclick = function (e) {
      e.preventDefault()
      open()
    }
    window.addEventListener('clevertree-mcp-token', onTok)
    void refresh()
    var pollMs = opts.pollMs != null ? opts.pollMs : 60000
    if (pollMs > 0) {
      timer = setInterval(function () {
        void refresh()
      }, pollMs)
    }

    return {
      refresh: refresh,
      destroy: function () {
        if (timer) clearInterval(timer)
        window.removeEventListener('clevertree-mcp-token', onTok)
        el.onclick = null
      },
      open: open,
    }
  }

  if (!customElements.get('clevos-inbox-widget')) {
    class ClevosInboxWidgetEl extends HTMLElement {
      connectedCallback() {
        if (this._api) return
        this._api = mount(this, {
          onOpen: function () {
            openInboxApp({ id: 'inbox', href: '/inbox/', title: 'Inbox' })
          },
        })
      }
      disconnectedCallback() {
        if (this._api && this._api.destroy) this._api.destroy()
        this._api = null
      }
    }
    customElements.define('clevos-inbox-widget', ClevosInboxWidgetEl)
  }

  global.clevosInboxWidget = {
    mount: mount,
    openInboxApp: openInboxApp,
  }
})(typeof window !== 'undefined' ? window : globalThis)
