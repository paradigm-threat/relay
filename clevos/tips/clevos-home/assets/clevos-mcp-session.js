/**
 * Desktop MCP session — IRC-gated Bearer + remote login chrome.
 * Bearer stays in sessionStorage (tab lifetime); host bridge only gets subject/role.
 */
;(function (global) {
  'use strict'

  var TOKEN_KEY = 'clevos.mcp.bearer.v1'
  var META_KEY = 'clevos.mcp.meta.v1'

  function readToken() {
    try {
      return String(sessionStorage.getItem(TOKEN_KEY) || '').trim()
    } catch (_) {
      return ''
    }
  }

  function readMeta() {
    try {
      var raw = sessionStorage.getItem(META_KEY)
      var j = raw ? JSON.parse(raw) : {}
      return j && typeof j === 'object' ? j : {}
    } catch (_) {
      return {}
    }
  }

  function setSession(opts) {
    opts = opts || {}
    var token = String(opts.token || opts.accessToken || '').trim()
    var meta = {
      subject: opts.subject || opts.nick || '',
      role: opts.role || '',
      api_base: opts.apiBase || opts.api_base || '',
      updated_at: Date.now(),
    }
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token)
      else sessionStorage.removeItem(TOKEN_KEY)
      sessionStorage.setItem(META_KEY, JSON.stringify(meta))
    } catch (_) {}
    try {
      global.dispatchEvent(
        new CustomEvent('clevertree-mcp-token', {
          detail: {
            token: token || null,
            accessToken: token || null,
            subject: meta.subject,
            role: meta.role,
            apiBase: meta.api_base,
            cleared: !token,
          },
        })
      )
    } catch (_) {}
    if (global.clevosHostBridge && typeof global.clevosHostBridge.setRemoteLogin === 'function') {
      void global.clevosHostBridge.setRemoteLogin({
        logged_in: !!token,
        subject: meta.subject,
        role: meta.role,
        api_base: meta.api_base,
      })
    }
    return { token: token, meta: meta }
  }

  function clear() {
    return setSession({ token: '' })
  }

  function authorizationHeader() {
    var t = readToken()
    return t ? 'Bearer ' + t : ''
  }

  function restoreIntoRoom() {
    var t = readToken()
    if (!t) return false
    try {
      if (global.ClevertreeMcp && typeof global.ClevertreeMcp.setAccessToken === 'function') {
        global.ClevertreeMcp.setAccessToken(t)
        return true
      }
    } catch (_) {}
    return !!t
  }

  global.clevosMcpSession = {
    readToken: readToken,
    readMeta: readMeta,
    setSession: setSession,
    clear: clear,
    authorizationHeader: authorizationHeader,
    restoreIntoRoom: restoreIntoRoom,
  }
})(typeof window !== 'undefined' ? window : globalThis)
