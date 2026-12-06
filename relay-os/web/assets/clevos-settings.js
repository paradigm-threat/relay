/**
 * clevos Settings prefs — IPFS toggles (default on) + keyboard templates.
 * @see docs/IPFS.md · docs/KEYBOARD.md
 */
;(function (global) {
  var KEYS = {
    master: 'clevos.ipfs.enabled',
    local: 'clevos.ipfs.local',
    remote: 'clevos.ipfs.remote',
    live: 'clevos.live',
    clickMode: 'clevos.finder.clickMode',
    keyboardTemplate: 'clevos.keyboard.template',
  }

  function read(key, defaultOn) {
    try {
      var v = localStorage.getItem(key)
      if (v === null || v === undefined) return !!defaultOn
      return v === '1' || v === 'true'
    } catch (e) {
      return !!defaultOn
    }
  }

  function write(key, on) {
    try {
      localStorage.setItem(key, on ? '1' : '0')
    } catch (e) {}
  }

  function getIpfsPrefs() {
    var master = read(KEYS.master, true)
    return {
      enabled: master,
      local: master && read(KEYS.local, true),
      remote: master && read(KEYS.remote, true),
    }
  }

  function setIpfsPrefs(partial) {
    if (partial.enabled !== undefined) write(KEYS.master, !!partial.enabled)
    if (partial.local !== undefined) write(KEYS.local, !!partial.local)
    if (partial.remote !== undefined) write(KEYS.remote, !!partial.remote)
    global.dispatchEvent(new CustomEvent('clevos:ipfs-prefs', { detail: getIpfsPrefs() }))
  }

  function bindForm(root) {
    root = root || document
    var master = root.querySelector('[data-ipfs-master]')
    var local = root.querySelector('[data-ipfs-local]')
    var remote = root.querySelector('[data-ipfs-remote]')
    var prefs = getIpfsPrefs()
    if (master) {
      master.checked = prefs.enabled
      master.disabled = false
    }
    if (local) {
      local.checked = prefs.local
      local.disabled = !prefs.enabled
    }
    if (remote) {
      remote.checked = prefs.remote
      remote.disabled = !prefs.enabled
    }
    function sync() {
      setIpfsPrefs({
        enabled: master ? master.checked : true,
        local: local ? local.checked : true,
        remote: remote ? remote.checked : true,
      })
      var p = getIpfsPrefs()
      if (local) local.disabled = !p.enabled
      if (remote) remote.disabled = !p.enabled
      if (global.clevosHost && typeof global.clevosHost.setIpfsPrefs === 'function') {
        try {
          global.clevosHost.setIpfsPrefs(p)
        } catch (e) {}
      }
    }
    if (master) master.addEventListener('change', sync)
    if (local) local.addEventListener('change', sync)
    if (remote) remote.addEventListener('change', sync)
  }

  function mcpBase() {
    try {
      var q = new URLSearchParams(location.search).get('mcp')
      if (q) return q.replace(/\/$/, '')
      var ls = localStorage.getItem('clevosMcpBase')
      if (ls) return ls.replace(/\/$/, '')
    } catch (e) {}
    return 'http://127.0.0.1:8088'
  }

  function setChip(root, key, text, ok) {
    var el = root.querySelector('[data-si-chip="' + key + '"]')
    if (!el) return
    el.textContent = text
    el.classList.toggle('si-chip-hit', !!ok)
    el.classList.toggle('si-chip-miss', !ok)
  }

  function bindSiFleet(root) {
    root = root || document
    var host = root.querySelector('#si-fleet-chips')
    if (!host) return
    var base = mcpBase()
    fetch(base + '/api/mcp/clevos-os?health=1', { credentials: 'omit' })
      .then(function (r) {
        return r.json().then(function (j) {
          return { ok: r.ok, j: j }
        })
      })
      .then(function (res) {
        if (!res.ok || !res.j || res.j.mcpEnabled !== true) {
          setChip(root, 'mcp', 'SI MCP: unreachable', false)
          setChip(root, 'cache', 'SI cache: unknown', false)
          setChip(root, 'fleet', 'Fleet arm: unknown', false)
          return
        }
        setChip(root, 'mcp', 'SI MCP: ok', true)
        var armed = res.j.cacheArmed === true
        var seeds = res.j.seedCount != null ? res.j.seedCount : '?'
        setChip(
          root,
          'cache',
          armed ? 'SI cache: armed (' + seeds + ' seed)' : 'SI cache: off',
          armed
        )
        var fleet = res.j.fleetArmed === true
        setChip(root, 'fleet', fleet ? 'Fleet arm: on' : 'Fleet arm: local-only', fleet)
        // Mesh-history prefer probe (non-blocking follow-up)
        fetch(base + '/api/si-cache/mesh-history?limit=1', { credentials: 'omit' })
          .then(function (r) {
            return r.json()
          })
          .then(function (m) {
            if (!m || m.ok !== true) return
            var label = m.available
              ? 'Mesh hist: prefer-local'
              : 'Mesh hist: offline'
            setChip(root, 'fleet', fleet ? label + ' · fleet on' : label + ' · local-only', !!m.available || fleet)
          })
          .catch(function () {})
      })
      .catch(function () {
        setChip(root, 'mcp', 'SI MCP: unreachable', false)
        setChip(root, 'cache', 'SI cache: unknown', false)
        setChip(root, 'fleet', 'Fleet arm: unknown', false)
      })
  }

  function bindFinderPrefs(root) {
    root = root || document
    var radios = root.querySelectorAll('[data-finder-click]')
    if (!radios.length) return
    var mode =
      global.clevosAssoc && typeof global.clevosAssoc.getClickMode === 'function'
        ? global.clevosAssoc.getClickMode()
        : 'double'
    radios.forEach(function (r) {
      r.checked = r.value === mode
      r.addEventListener('change', function () {
        if (!r.checked) return
        if (global.clevosAssoc && global.clevosAssoc.setClickMode) {
          global.clevosAssoc.setClickMode(r.value)
        } else {
          try {
            localStorage.setItem(KEYS.clickMode, r.value)
          } catch (e) {}
        }
      })
    })
    var assocEl = root.querySelector('#assoc-text-plain')
    if (assocEl && global.clevosAssoc) {
      var def = global.clevosAssoc.defaultHandlerFor('text/plain', 'note.txt')
      assocEl.textContent = def ? def.title + ' (' + def.id + ')' : 'None'
    }
    var mdEl = root.querySelector('#assoc-text-markdown')
    if (mdEl && global.clevosAssoc) {
      var mdDef = global.clevosAssoc.defaultHandlerFor('text/markdown', 'readme.md')
      mdEl.textContent = mdDef ? mdDef.title + ' (' + mdDef.id + ')' : 'None'
    }
  }

  function formatChord(c) {
    var parts = []
    if (c.ctrl) parts.push('Ctrl')
    if (c.alt) parts.push('Alt')
    if (c.meta) parts.push('Meta')
    if (c.shift) parts.push('Shift')
    parts.push(c.key || c.code || '?')
    return parts.join('+')
  }

  function bindKeyboardPrefs(root) {
    root = root || document
    var select = root.querySelector('[data-keyboard-template]')
    var summary = root.querySelector('[data-keyboard-summary]')
    if (!select) return
    var kb = global.clevosKeyboard
    var templates =
      kb && typeof kb.listTemplates === 'function'
        ? kb.listTemplates()
        : [
            { id: 'clevos', label: 'clevos (default)', description: '', chords: [] },
            { id: 'windows', label: 'Windows-like', description: '', chords: [] },
            { id: 'ubuntu', label: 'Ubuntu / GNOME-inspired', description: '', chords: [] },
          ]
    var current =
      kb && typeof kb.getTemplateId === 'function'
        ? kb.getTemplateId()
        : (function () {
            try {
              return localStorage.getItem(KEYS.keyboardTemplate) || 'clevos'
            } catch (e) {
              return 'clevos'
            }
          })()

    select.innerHTML = ''
    templates.forEach(function (t) {
      var opt = document.createElement('option')
      opt.value = t.id
      opt.textContent = t.label
      if (t.id === current) opt.selected = true
      select.appendChild(opt)
    })

    function renderSummary(id) {
      if (!summary) return
      var t = null
      for (var i = 0; i < templates.length; i++) {
        if (templates[i].id === id) {
          t = templates[i]
          break
        }
      }
      if (!t) {
        summary.textContent = ''
        return
      }
      var lines = []
      if (t.description) lines.push(t.description)
      ;(t.chords || []).slice(0, 8).forEach(function (c) {
        lines.push(formatChord(c) + ' → ' + c.action)
      })
      if ((t.chords || []).length > 8) lines.push('… see docs/KEYBOARD.md')
      summary.textContent = lines.join('\n')
    }

    renderSummary(current)
    select.addEventListener('change', function () {
      var id = select.value
      if (kb && typeof kb.setTemplateId === 'function') {
        kb.setTemplateId(id)
      } else {
        try {
          localStorage.setItem(KEYS.keyboardTemplate, id)
        } catch (e) {}
      }
      renderSummary(id)
    })
  }

  global.clevosSettings = {
    keys: KEYS,
    getIpfsPrefs: getIpfsPrefs,
    setIpfsPrefs: setIpfsPrefs,
    bindForm: bindForm,
    bindSiFleet: bindSiFleet,
    bindFinderPrefs: bindFinderPrefs,
    bindKeyboardPrefs: bindKeyboardPrefs,
    mcpBase: mcpBase,
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      bindForm(document)
      bindSiFleet(document)
      bindFinderPrefs(document)
      bindKeyboardPrefs(document)
      if (global.clevosWallpaper && global.clevosWallpaper.bindForm) {
        global.clevosWallpaper.bindForm(document)
      }
      if (global.clevosReceiver && global.clevosReceiver.bindForm) {
        global.clevosReceiver.bindForm(document)
      }
      if (global.clevosHostBridge && global.clevosHostBridge.bindForm) {
        global.clevosHostBridge.bindForm(document)
      }
    })
  }
})(typeof window !== 'undefined' ? window : globalThis)
