/**
 * SI console status strip — MCP reachability only.
 * Room composer (CleverTreeRoom) is the sole ask input. Product language: SI, never "AI".
 *
 * Endpoint default: http://127.0.0.1:8088/api/mcp/clevos-os
 * Override: ?mcp=URL  or  localStorage clevos.si.mcpUrl / clevosMcpBase
 */
;(function () {
  'use strict'

  var DEFAULT_MCP = 'http://127.0.0.1:8088/api/mcp/clevos-os'

  function normalizeMcp(url) {
    var u = String(url || '').replace(/\/$/, '')
    if (!u) return DEFAULT_MCP
    if (/\/api\/mcp\/clevos-os$/i.test(u)) return u
    return u + '/api/mcp/clevos-os'
  }

  function mcpUrl() {
    try {
      var q = new URLSearchParams(location.search).get('mcp')
      if (q) return normalizeMcp(q)
    } catch (_) {}
    try {
      var stored =
        localStorage.getItem('clevosMcpBase') || localStorage.getItem('clevos.si.mcpUrl')
      if (stored) return normalizeMcp(stored)
    } catch (_) {}
    return DEFAULT_MCP
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag)
    if (cls) n.className = cls
    if (html != null) n.innerHTML = html
    return n
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function mount() {
    if (document.getElementById('si-console')) return
    var host = document.querySelector('[data-si-console]')
    if (!host) return
    var root = el('section', 'si-console si-console-status')
    root.id = 'si-console'
    root.setAttribute('aria-label', 'SI MCP status')
    root.innerHTML =
      '<div class="si-console-bar">' +
      '<span class="cv-chip">SI</span>' +
      '<span class="si-console-hint">Room composer above · MCP status · non-blocking</span>' +
      '<span class="si-console-mcp" title="MCP endpoint">' +
      escapeHtml(mcpUrl()) +
      '</span>' +
      '</div>'

    var style = document.createElement('style')
    style.textContent =
      '.si-console{display:flex;flex-direction:column;gap:6px;padding:8px 12px;' +
      'border-top:1px solid var(--cv-border,#334155);background:var(--cv-surface,#0f172a);' +
      'color:var(--cv-text,#e2e8f0);flex:0 0 auto}' +
      '.si-console-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12px}' +
      '.si-console-hint{opacity:.75}.si-console-mcp{opacity:.55;font-family:ui-monospace,monospace;font-size:11px}'
    document.head.appendChild(style)
    host.appendChild(root)

    fetch(mcpUrl() + '?health=1')
      .then(function (r) {
        return r.json()
      })
      .then(function (h) {
        var mcp = root.querySelector('.si-console-mcp')
        if (mcp && h && h.mcpEnabled) {
          mcp.textContent =
            mcpUrl() + ' · ' + (h.seedCount || '?') + ' seeds · tools ' + (h.toolCount || '?')
        }
      })
      .catch(function () {
        var mcp = root.querySelector('.si-console-mcp')
        if (mcp) mcp.textContent = mcpUrl() + ' · offline'
      })
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount)
  } else {
    mount()
  }

  window.clevosSiConsole = { mount: mount, mcpUrl: mcpUrl }
})()
