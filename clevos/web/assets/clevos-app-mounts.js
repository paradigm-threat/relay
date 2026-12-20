/**
 * In-document app mounts for the WM — no iframes.
 * Console/Chat → CleverTreeRoom; Notepad → <clevos-notepad>; Inbox → <clevos-inbox>;
 * others → fetched page body.
 */
;(function () {
  'use strict'

  var scriptCache = {}

  function dbg(level, msg, data) {
    var api = typeof window !== 'undefined' ? window.clevosDebug : null
    if (!api) return
    if (level === 'error' && api.error) api.error('mounts', msg, data)
    else if (level === 'warn' && api.warn) api.warn('mounts', msg, data)
    else if (api.log) api.log('mounts', msg, data)
  }

  var CONTAIN_SRC = '/assets/clevos-contain.js'
  var containReady = null

  function rawLoad(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[src="' + src + '"]')
      if (existing) {
        // Present but maybe still downloading (e.g. injected by the hook shell).
        if (src !== CONTAIN_SRC || window.ClevosContain) return resolve()
        existing.addEventListener('load', function () {
          resolve()
        })
        existing.addEventListener('error', reject)
        return
      }
      var s = document.createElement('script')
      s.src = src
      s.onload = function () {
        resolve()
      }
      s.onerror = function () {
        reject(new Error('Failed to load ' + src))
      }
      document.head.appendChild(s)
    })
  }

  /** Element scripts must run after clevos-contain.js patches customElements.define. */
  function ensureContain() {
    if (window.ClevosContain) return Promise.resolve()
    if (!containReady) {
      containReady = rawLoad(CONTAIN_SRC).catch(function (err) {
        dbg('warn', 'error containment unavailable', { error: String(err) })
      })
    }
    return containReady
  }

  function loadScript(src) {
    if (src === CONTAIN_SRC) return ensureContain()
    if (!scriptCache[src]) {
      scriptCache[src] = ensureContain().then(function () {
        return rawLoad(src)
      })
    }
    return scriptCache[src]
  }

  function loadCss(href, id) {
    if (id && document.getElementById(id)) return
    if (document.querySelector('link[href="' + href + '"]')) return
    var link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    if (id) link.id = id
    document.head.appendChild(link)
  }

  function parseHref(href) {
    try {
      return new URL(href, location.origin)
    } catch (_) {
      return null
    }
  }

  function queryFromHref(href) {
    var u = parseHref(href)
    return u ? u.searchParams : new URLSearchParams()
  }

  function resolveAppId(opts) {
    if (opts && opts.id) return opts.id
    var href = (opts && opts.href) || ''
    if (/\/console\/?/.test(href)) return 'console'
    if (/\/si-chat\/?/.test(href) || /\/chat\/?/.test(href)) return 'chat'
    if (/\/fleet\/?/.test(href) || /\/ops\/?/.test(href)) return 'fleet'
    if (/\/notepad\/?/.test(href)) return 'notepad'
    if (/\/inbox\/?/.test(href)) return 'inbox'
    if (/\/finder\/?/.test(href)) return 'finder'
    if (/\/settings\/?/.test(href)) return 'settings'
    if (/install-desktop/.test(href)) return 'install-desktop'
    if (/Install-OS/.test(href)) return 'install-os'
    return null
  }

  function mountConsole(body, opts) {
    body.innerHTML =
      '<div class="clevos-app-console" data-clevos-room-context="local" style="display:flex;flex-direction:column;height:100%;min-height:0">' +
      '<div class="console-layout" style="flex:1;min-height:0;display:flex">' +
      '<aside class="console-si-panel" id="wm-si-panel" aria-label="SI panel" ' +
      'style="flex:0 0 clamp(240px,28%,360px);overflow:auto;padding:12px 16px;border-right:1px solid var(--cv-border);background:var(--cv-surface)">' +
      '<div id="wm-si-panel-body">Loading…</div></aside>' +
      '<nav id="wm-topic-rail" class="console-topics" aria-label="Console topics" ' +
      'style="flex:0 0 clamp(160px,18%,220px);min-width:0;min-height:0;display:flex;flex-direction:column"></nav>' +
      '<div class="console-main" style="flex:1;min-width:0;display:flex;flex-direction:column;min-height:0">' +
      '<div id="wm-room-root" class="clevos-room-root" role="region" aria-label="Console room" ' +
      'style="flex:1;min-height:0;overflow:hidden"></div>' +
      '<div class="si-console-host" data-si-console data-room-context="local" data-si-status-only></div>' +
      '</div></div></div>'

    var q = queryFromHref((opts && opts.href) || '')
    var topicQ = q.get('topic') || q.get('topicId')

    return Promise.all([
      loadScript('/assets/clevos-sysinfo.js'),
      loadScript('/assets/clevos-topics.js'),
      loadScript('/assets/clevos-room-mount.js'),
      loadScript('/assets/clevos-si-console.js'),
    ]).then(function () {
      if (window.clevosSysinfo) {
        window.clevosSysinfo.loadAndMount(body.querySelector('#wm-si-panel-body'))
      }
      if (window.clevosSiConsole && window.clevosSiConsole.mount) {
        window.clevosSiConsole.mount()
      }
      return window.clevosRoomMount.mountWithTopics({
        context: 'local',
        id: 'wm-console-' + ((opts && opts.id) || 'console'),
        title: 'This computer',
        channel: '#console',
        topicId: topicQ,
        roomEl: body.querySelector('#wm-room-root'),
        railEl: body.querySelector('#wm-topic-rail'),
      })
    })
  }

  function mountChat(body, opts) {
    // Native ClevOS room — never iframe Fleet HTML / clevertree.chat.
    body.innerHTML =
      '<div class="clevos-app-chat" data-clevos-room-context="fleet" style="display:flex;flex-direction:column;height:100%;min-height:0">' +
      '<div class="chat-layout" style="flex:1;min-height:0;display:flex">' +
      '<nav id="wm-topic-rail" class="chat-topics" aria-label="Fleet topics" ' +
      'style="flex:0 0 clamp(160px,18%,220px);min-width:0;min-height:0;display:flex;flex-direction:column"></nav>' +
      '<div style="flex:1;min-width:0;display:flex;flex-direction:column;min-height:0">' +
      '<div id="wm-room-root" class="clevos-room-root" role="region" aria-label="Fleet chat room" ' +
      'style="flex:1;min-height:0;overflow:hidden"></div>' +
      '<div class="si-console-host" data-si-console data-room-context="fleet" data-si-status-only></div>' +
      '</div></div></div>'

    var q = queryFromHref((opts && opts.href) || '')
    var topicQ = q.get('topic') || q.get('topicId')
    var channelQ = q.get('channel') || '#clevos-fleet'
    var apiBaseQ = q.get('apiBase') || q.get('server') || ''

    return Promise.all([
      loadScript('/assets/clevos-topics.js'),
      loadScript('/assets/clevos-room-mount.js'),
      loadScript('/assets/clevos-si-console.js'),
      loadScript('/assets/clevos-chat-prefer.js'),
    ]).then(function () {
      if (window.clevosSiConsole && window.clevosSiConsole.mount) {
        window.clevosSiConsole.mount()
      }
      return window.clevosRoomMount.mountWithTopics({
        context: 'fleet',
        id: 'wm-chat-' + ((opts && opts.id) || 'chat'),
        title: 'Chat',
        channel: channelQ,
        apiBase: apiBaseQ || undefined,
        lockChannel: false,
        topicId: topicQ,
        roomEl: body.querySelector('#wm-room-root'),
        railEl: body.querySelector('#wm-topic-rail'),
      })
    })
  }

  function mountFleet(body, opts) {
    body.innerHTML =
      '<div class="clevos-app-fleet" style="display:flex;flex-direction:column;height:100%;min-height:0">' +
      '<clevos-signin></clevos-signin>' +
      '<div data-role="fleet-hook-root" style="flex:1;min-height:0;overflow:auto"></div></div>'
    return Promise.all([
      loadScript('/assets/clevos-room-mount.js'),
      loadScript('/assets/clevos-mcp-session.js').catch(function () {}),
      loadScript('/assets/clevos-signin.js').catch(function () {}),
      loadScript('/assets/clevos-fleet-hook.js'),
    ]).then(function () {
      var root = body.querySelector('[data-role="fleet-hook-root"]')
      if (window.clevosFleetHook && window.clevosFleetHook.mount) {
        return window.clevosFleetHook.mount(root, { showMeshLog: true })
      }
      root.innerHTML = '<p class="cv-muted" style="padding:16px">Fleet hook unavailable</p>'
    })
  }

  function mountNotepad(body, opts) {
    loadCss('/assets/clevos-shell.css')
    body.innerHTML =
      '<div class="np-shell" style="display:flex;flex-direction:column;height:100%;min-height:0">' +
      '<clevos-notepad style="flex:1;min-height:0"></clevos-notepad></div>'

    return Promise.all([
      loadScript('/assets/clevos-associations.js'),
      loadScript('/assets/clevos-markdown.js'),
      loadScript('/assets/components/notepad/clevos-notepad-element.js'),
    ]).then(function () {
      var np = body.querySelector('clevos-notepad')
      var q = queryFromHref((opts && opts.href) || '')
      ;['src', 'name', 'mime'].forEach(function (k) {
        var v = q.get(k)
        if (v && np) np.setAttribute(k, v)
      })
      return np
    })
  }

  function mountInbox(body, opts) {
    loadCss('/assets/clevos-shell.css')
    body.innerHTML =
      '<div class="inbox-shell" style="display:flex;flex-direction:column;height:100%;min-height:0">' +
      '<clevos-signin></clevos-signin>' +
      '<clevos-inbox style="flex:1;min-height:0"></clevos-inbox></div>'

    return loadScript('/assets/clevos-mcp-session.js')
      .catch(function () {})
      .then(function () {
        return Promise.all([
          loadScript('/assets/clevos-signin.js').catch(function () {}),
          loadScript('/assets/components/inbox/clevos-inbox-element.js'),
        ])
      })
      .then(function () {
        return body.querySelector('clevos-inbox')
      })
  }

  function runInlineScripts(scripts) {
    var chain = Promise.resolve()
    scripts.forEach(function (old) {
      chain = chain.then(function () {
        if (old.src) {
          return loadScript(old.src)
        }
        var code = old.textContent || ''
        if (!code.trim()) return
        try {
          // Page inits expect DOMContentLoaded may have already fired.
          var wrapped =
            '(function(){var __run=function(){' +
            code +
            '};' +
            'if(document.readyState==="loading"){' +
            'document.addEventListener("DOMContentLoaded",__run);' +
            '}else{__run();}' +
            '})();'
          // eslint-disable-next-line no-new-func
          new Function(wrapped)()
        } catch (e) {
          console.warn('clevosAppMounts: inline script failed', e)
        }
      })
    })
    return chain
  }

  /**
   * Fetch a same-origin tip page and mount its body (minus status chrome) in the WM.
   */
  function looksLikeTipDirJson(text) {
    var t = String(text || '').trim()
    if (!t || t.charAt(0) !== '{') return false
    try {
      var j = JSON.parse(t)
      return !!(j && typeof j === 'object' && (j['index.html'] || j.index))
    } catch (_) {
      return false
    }
  }

  function mountFetchedPage(body, opts) {
    var href = (opts && opts.href) || '/'
    var u = parseHref(href)
    if (!u || u.origin !== location.origin) {
      body.innerHTML =
        '<div class="cv-panel" style="padding:16px"><p class="cv-muted">Cannot mount cross-origin page in-window.</p></div>'
      return Promise.resolve()
    }
    var path = u.pathname
    // Tip park serves directory JSON for trailing-slash paths; always prefer index.html.
    if (path.charAt(path.length - 1) === '/') path += 'index.html'
    else if (!/\.[a-zA-Z0-9]+$/.test(path)) path += '/index.html'
    var fetchUrl = path + (u.search || '')

    body.innerHTML = '<div class="cv-panel" style="padding:16px"><p class="cv-muted">Loading…</p></div>'
    dbg('debug', 'fetch page', { fetchUrl: fetchUrl, href: href })

    return fetch(fetchUrl, { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status)
        return r.text()
      })
      .then(function (html) {
        if (looksLikeTipDirJson(html)) {
          dbg('warn', 'tip directory JSON for app path; expected HTML index', { fetchUrl: fetchUrl })
          throw new Error('tip directory JSON (missing index.html content)')
        }
        var doc = new DOMParser().parseFromString(html, 'text/html')
        var host = document.createElement('div')
        host.className = 'clevos-fetched-app'
        host.style.cssText = 'height:100%;min-height:0;overflow:auto;display:flex;flex-direction:column'

        // Prefer main panel; drop standalone page status header.
        var panel = doc.querySelector('.cv-panel') || doc.querySelector('main') || doc.body
        var nodes = panel === doc.body ? Array.prototype.slice.call(doc.body.childNodes) : [panel]
        var scripts = []
        nodes.forEach(function (node) {
          if (node.nodeType !== 1) {
            if (node.nodeType === 3 && String(node.textContent).trim()) {
              host.appendChild(document.createTextNode(node.textContent))
            }
            return
          }
          if (node.matches && node.matches('header.cv-status, .cv-status')) return
          if (node.tagName === 'SCRIPT') {
            scripts.push(node)
            return
          }
          // Nested scripts inside panel
          var clone = document.importNode(node, true)
          Array.prototype.slice.call(clone.querySelectorAll('script')).forEach(function (s) {
            scripts.push(s)
            s.parentNode.removeChild(s)
          })
          host.appendChild(clone)
        })
        // Also collect head/body-level scripts from the page (external deps).
        Array.prototype.slice.call(doc.querySelectorAll('script')).forEach(function (s) {
          if (scripts.indexOf(s) >= 0) return
          if (s.src && /clevos-wm\.js|clevos-theme\.js|clevos-surface\.js/.test(s.src)) return
          scripts.push(s)
        })

        body.innerHTML = ''
        body.appendChild(host)
        return runInlineScripts(scripts)
      })
      .catch(function (e) {
        body.innerHTML =
          '<div class="cv-panel" style="padding:16px"><p>Failed to load app: ' +
          String(e) +
          '</p><p><a class="cv-btn" href="' +
          href +
          '" target="_blank" rel="noopener">Open in tab</a></p></div>'
      })
  }

  function mountExternalNotice(body, opts) {
    var href = (opts && opts.href) || '#'
    body.innerHTML =
      '<div class="cv-panel" style="padding:24px;display:flex;flex-direction:column;gap:12px;align-items:flex-start">' +
      '<p style="margin:0">This app opens outside CleverTree OS (native players / external site).</p>' +
      '<a class="cv-btn cv-btn-primary" href="' +
      href +
      '" target="_blank" rel="noopener noreferrer">Open in browser</a>' +
      '</div>'
    try {
      window.open(href, '_blank', 'noopener,noreferrer')
    } catch (_) {}
    return Promise.resolve()
  }

  var mounts = {
    console: mountConsole,
    chat: mountChat,
    fleet: mountFleet,
    notepad: mountNotepad,
    inbox: mountInbox,
    'install-os': mountNotepad,
    finder: function (body, opts) {
      return Promise.all([
        loadScript('/assets/clevos-associations.js'),
        loadScript('/assets/clevos-finder-index.js'),
        loadScript('/assets/clevos-finder-list-element.js'),
      ]).then(function () {
        return mountFetchedPage(body, opts)
      })
    },
    settings: function (body, opts) {
      return Promise.all([
        loadScript('/assets/clevos-keyboard-templates.js'),
        loadScript('/assets/clevos-settings.js'),
        loadScript('/assets/clevos-associations.js'),
      ]).then(function () {
        return mountFetchedPage(body, opts)
      })
    },
    'install-desktop': mountFetchedPage,
    movies: mountExternalNotice,
  }

  function mount(body, opts) {
    opts = opts || {}
    var id = resolveAppId(opts)
    dbg('debug', 'mount', { id: id, href: opts.href, external: !!opts.external })
    if (opts.external || (opts.href && /^https?:/i.test(opts.href) && opts.href.indexOf(location.origin) !== 0)) {
      return mountExternalNotice(body, opts)
    }
    var fn = (id && mounts[id]) || mountFetchedPage
    var run
    try {
      run = Promise.resolve(fn(body, opts))
    } catch (e) {
      run = Promise.reject(e)
    }
    return run.then(
      function (v) {
        dbg('debug', 'mount ok', { id: id })
        return v
      },
      function (e) {
        dbg('error', 'mount failed', { id: id, href: opts.href, error: String(e && e.message ? e.message : e) })
        // Contained to this app's window: the rest of the OS keeps running.
        var name = 'app ' + (id || opts.href || 'unknown')
        if (window.ClevosContain) {
          var box = window.ClevosContain.boundary(name, e)
          if (opts.href) {
            var where = document.createElement('div')
            where.textContent = 'while opening ' + opts.href
            box.appendChild(where)
          }
          body.replaceChildren(box)
        } else {
          body.textContent = '[' + name + '] ' + String(e && e.message ? e.message : e)
        }
      }
    )
  }

  window.clevosAppMounts = {
    mounts: mounts,
    mount: mount,
    resolveAppId: resolveAppId,
    loadScript: loadScript,
  }
  dbg('debug', 'clevosAppMounts ready', { keys: Object.keys(mounts) })
})()
