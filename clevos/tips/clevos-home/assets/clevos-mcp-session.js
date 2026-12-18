/**
 * ClevOS Shared SSO & MCP session.
 * - Checks shared parent-domain HttpOnly cookie (/api/auth/me -> /api/auth/token)
 * - Device session: the 30-day relay-ops session token (localStorage) mints short-lived
 *   access tokens when the cookie is not sent (clevos.app → 127.0.0.1 is cross-site);
 *   relay-ops on loopback is only used in OS app mode
 * - Falls back to clevosHostBridge (desktop/Android) or in-tab sessionStorage
 * - Broadcasts login/logout across all ClevOS app tabs via BroadcastChannel
 */
;(function (global) {
  'use strict'

  var TOKEN_KEY = 'clevos.mcp.bearer.v1'
  var META_KEY = 'clevos.mcp.meta.v1'
  var DEVICE_KEY = 'clevos.auth.device.v1'
  var renewTimer = null
  var DEFAULT_AUTH_BASE = 'http://127.0.0.1:7780'
  var bc = null
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('clevos-sso-v1')
    }
  } catch (_) {}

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

  function authBase(override) {
    if (override) return allowOps(String(override).replace(/\/$/, ''))
    try {
      var ls = localStorage.getItem('clevos.auth.baseUrl') || localStorage.getItem('clevos.fleet.opsUrl')
      if (ls) return allowOps(ls.replace(/\/$/, ''))
    } catch (_) {}
    return allowOps(DEFAULT_AUTH_BASE)
  }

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

  function dispatchTokenEvent(token, meta) {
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
  }

  function setSession(opts, fromBroadcast) {
    opts = opts || {}
    var token = String(opts.token || opts.accessToken || '').trim()
    var meta = {
      subject: opts.subject || opts.irc_account || opts.nick || '',
      role: opts.role || '',
      api_base: opts.apiBase || opts.api_base || '',
      updated_at: Date.now(),
    }
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token)
      else sessionStorage.removeItem(TOKEN_KEY)
      sessionStorage.setItem(META_KEY, JSON.stringify(meta))
    } catch (_) {}
    dispatchTokenEvent(token, meta)
    if (!fromBroadcast && bc) {
      try {
        bc.postMessage({ type: 'session', token: token, meta: meta })
      } catch (_) {}
    }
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

  if (bc) {
    bc.onmessage = function (ev) {
      var d = ev && ev.data
      if (d && d.type === 'session') {
        setSession(
          {
            token: d.token || '',
            subject: d.meta && d.meta.subject,
            role: d.meta && d.meta.role,
            apiBase: d.meta && d.meta.api_base,
          },
          true
        )
      }
    }
  }

  function readDevice() {
    try {
      var j = JSON.parse(localStorage.getItem(DEVICE_KEY) || 'null')
      return j && j.token ? j : null
    } catch (_) {
      return null
    }
  }

  /** Remember a relay-ops sign-in on this device (response of any /api/auth/* login). */
  function rememberDevice(loginResponse, baseOverride) {
    var tok = loginResponse && loginResponse.access_token
    if (!tok) return null
    try {
      localStorage.setItem(
        DEVICE_KEY,
        JSON.stringify({ token: tok, irc_account: loginResponse.irc_account || '', base: authBase(baseOverride) })
      )
    } catch (_) {}
    return syncFromSso(baseOverride)
  }

  function forgetDevice() {
    try {
      localStorage.removeItem(DEVICE_KEY)
    } catch (_) {}
  }

  function clear() {
    return setSession({ token: '' })
  }

  async function logout(baseOverride) {
    var base = authBase(baseOverride)
    try {
      if (base) await fetch(base + '/api/auth/logout', { method: 'POST', credentials: 'include' })
    } catch (_) {}
    forgetDevice()
    return clear()
  }

  async function syncFromSso(baseOverride) {
    var base = authBase(baseOverride)
    if (!base) return { token: readToken(), meta: readMeta() }
    try {
      var headers = { Accept: 'application/json' }
      var dev = readDevice()
      if (dev) headers.Authorization = 'Bearer ' + dev.token
      var res = await fetch(base + '/api/auth/token', {
        method: 'POST',
        credentials: 'include',
        headers: headers,
      })
      if (res.status === 401 && dev) forgetDevice()
      if (res.ok) {
        var j = await res.json().catch(function () { return {} })
        if (j && j.access_token) {
          clearTimeout(renewTimer)
          renewTimer = setTimeout(function () {
            void syncFromSso(baseOverride)
          }, Math.max(60, (j.expires_in || 900) - 120) * 1000)
          return setSession({
            token: j.access_token,
            subject: j.irc_account || '',
            role: 'user',
            apiBase: base,
          })
        }
      }
    } catch (_) {}
    return { token: readToken(), meta: readMeta() }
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
    logout: logout,
    syncFromSso: syncFromSso,
    rememberDevice: rememberDevice,
    readDevice: readDevice,
    authBase: authBase,
    authorizationHeader: authorizationHeader,
    restoreIntoRoom: restoreIntoRoom,
  }
})(typeof window !== 'undefined' ? window : globalThis)
