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

  function hostMode() {
    try {
      if (window.clevosProfile && typeof window.clevosProfile.hostMode === 'function') {
        return window.clevosProfile.hostMode()
      }
      return String(navigator.userAgent || '').toLowerCase().indexOf('clevos-host/') >= 0
    } catch (e) {
      return false
    }
  }

  /** Same-origin gateway on web; local gateway (or ?mcp= / stored override) in OS app mode. */
  function mcpBase() {
    if (!hostMode()) return location.origin
    try {
      var q = new URLSearchParams(location.search).get('mcp')
      if (q) return q.replace(/\/$/, '').replace(/\/api\/mcp\/clevos-os$/i, '')
      var ls = localStorage.getItem('clevosMcpBase')
      if (ls) return ls.replace(/\/$/, '').replace(/\/api\/mcp\/clevos-os$/i, '')
    } catch (e) {}
    return 'http://127.0.0.1:8088'
  }

  /** Onboard SI agent runs on the device itself: OS app mode only ('' on web). */
  function onboardHealthUrl() {
    if (!hostMode()) return ''
    try {
      var q = new URLSearchParams(location.search).get('onboard')
      if (q) return String(q).replace(/\/$/, '') + '/health'
      var ls = localStorage.getItem('clevosOnboardSiUrl')
      if (ls) return String(ls).replace(/\/$/, '') + (String(ls).endsWith('/health') ? '' : '/health')
    } catch (e) {}
    return 'http://127.0.0.1:18087/health'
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
        // HIT-rate / offline-ready from si_cache_stats
        mcpCall('si_cache_stats', {})
          .then(function (stats) {
            if (!stats) return
            var rate =
              stats.hit_rate != null
                ? Math.round(Number(stats.hit_rate) * 1000) / 10 + '%'
                : 'n/a'
            var offline = stats.offline_ready === true
            setChip(
              root,
              'hitrate',
              offline ? 'HIT rate: ' + rate + ' · offline-ready' : 'HIT rate: ' + rate,
              offline || Number(stats.hit_rate) >= 0.95
            )
          })
          .catch(function () {})
        // Onboard SI stopgap planner (loopback agent --serve)
        var onboardUrl = onboardHealthUrl()
        if (!onboardUrl) {
          setChip(root, 'onboard', 'Onboard SI: off', false)
          return
        }
        fetch(onboardUrl, { credentials: 'omit' })
          .then(function (r) {
            return r.json().then(function (j) {
              return { ok: r.ok, j: j }
            })
          })
          .then(function (res) {
            if (!res.ok || !res.j || res.j.onboard !== true) {
              setChip(root, 'onboard', 'Onboard SI: off', false)
              return
            }
            var tick = res.j.last_tick_at ? ' · tick ok' : ''
            setChip(
              root,
              'onboard',
              res.j.last_ok === false ? 'Onboard SI: degraded' : 'Onboard SI: armed' + tick,
              res.j.last_ok !== false
            )
          })
          .catch(function () {
            setChip(root, 'onboard', 'Onboard SI: off', false)
          })
      })
      .catch(function () {
        setChip(root, 'mcp', 'SI MCP: unreachable', false)
        setChip(root, 'cache', 'SI cache: unknown', false)
        setChip(root, 'fleet', 'Fleet arm: unknown', false)
        setChip(root, 'hitrate', 'HIT rate: …', false)
        setChip(root, 'onboard', 'Onboard SI: off', false)
      })
  }

  function mcpCall(name, argumentsObj) {
    var base = mcpBase()
    return fetch(base + '/api/mcp/clevos-os', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: name, arguments: argumentsObj || {} },
      }),
    }).then(function (r) {
      return r.json().then(function (body) {
        var text = body && body.result && body.result.content && body.result.content[0]
          ? body.result.content[0].text
          : null
        if (!text) return null
        try {
          return JSON.parse(text)
        } catch (e) {
          return { raw: text }
        }
      })
    })
  }

  function linesToList(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map(function (s) {
        return s.trim()
      })
      .filter(Boolean)
  }

  function listToLines(arr) {
    return (arr || []).join('\n')
  }

  function setCurationStatus(root, text, ok) {
    var el = root.querySelector('[data-curation-status]')
    if (!el) return
    el.textContent = text
    el.classList.toggle('si-chip-hit', !!ok)
    el.classList.toggle('si-chip-miss', ok === false)
  }

  function bindCuration(root) {
    root = root || document
    if (!root.querySelector('[data-curation-save]')) return
    var enabled = root.querySelector('[data-curation-enabled]')
    var cadence = root.querySelector('[data-curation-cadence]')
    var hour = root.querySelector('[data-curation-hour]')
    var idle = root.querySelector('[data-curation-idle]')
    var allow = root.querySelector('[data-curation-allow]')
    var deny = root.querySelector('[data-curation-deny]')
    var quiet = root.querySelector('[data-curation-quiet]')
    var reasoned = root.querySelector('[data-curation-reasoned]')
    var branches = root.querySelector('[data-curation-branches]')
    var saveBtn = root.querySelector('[data-curation-save]')
    var runBtn = root.querySelector('[data-curation-run]')

    function applyRules(rules) {
      if (!rules) return
      if (enabled) enabled.checked = rules.enabled !== false
      if (cadence) cadence.value = rules.cadence || 'daily'
      if (hour) hour.value = rules.daily_hour_local != null ? rules.daily_hour_local : 2
      if (idle) idle.value = rules.idle_debounce_sec != null ? rules.idle_debounce_sec : 120
      if (allow) allow.value = listToLines(rules.path_allow)
      if (deny) deny.value = listToLines(rules.path_deny)
      if (quiet) quiet.value = rules.quiet_hours || ''
      if (reasoned) reasoned.checked = rules.reasoned_messages !== false
      if (branches) branches.checked = rules.use_branches_for_topics !== false
    }

    function collectRules() {
      var q = quiet && quiet.value ? String(quiet.value).trim() : ''
      return {
        enabled: enabled ? enabled.checked : true,
        cadence: cadence ? cadence.value : 'daily',
        daily_hour_local: hour ? Number(hour.value) || 2 : 2,
        idle_debounce_sec: idle ? Number(idle.value) || 120 : 120,
        path_allow: allow
          ? linesToList(allow.value)
          : ['~/.clevos/shell/**', '~/Desktop/**'],
        path_deny: deny ? linesToList(deny.value) : [],
        quiet_hours: q || null,
        reasoned_messages: reasoned ? reasoned.checked : true,
        use_branches_for_topics: branches ? branches.checked : true,
        topic_batch: true,
      }
    }

    setCurationStatus(root, 'Curation: loading…', null)
    mcpCall('si_curation_get_rules', {})
      .then(function (res) {
        if (!res || !res.rules) {
          setCurationStatus(root, 'Curation: MCP offline', false)
          return
        }
        applyRules(res.rules)
        var last = res.last_run_at ? ' · last run ' + res.last_run_at : ''
        setCurationStatus(
          root,
          (res.rules.enabled === false ? 'Curation: off' : 'Curation: ' + (res.rules.cadence || 'daily')) +
            last,
          res.rules.enabled !== false
        )
      })
      .catch(function () {
        setCurationStatus(root, 'Curation: MCP offline', false)
      })

    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        setCurationStatus(root, 'Curation: saving…', null)
        mcpCall('si_curation_put_rules', { rules: collectRules(), confirm: true })
          .then(function (res) {
            if (!res || res.ok !== true) {
              setCurationStatus(root, 'Curation: save failed', false)
              return
            }
            applyRules(res.rules)
            setCurationStatus(root, 'Curation: saved (' + (res.rules.cadence || 'daily') + ')', true)
          })
          .catch(function () {
            setCurationStatus(root, 'Curation: save failed', false)
          })
      })
    }

    if (runBtn) {
      runBtn.addEventListener('click', function () {
        setCurationStatus(root, 'Curation: running…', null)
        mcpCall('si_curation_run_once', {
          message: 'curation: settings run once',
          confirm: true,
        })
          .then(function (res) {
            if (!res || res.ok !== true) {
              setCurationStatus(root, 'Curation: ' + (res && res.error ? res.error : 'run failed'), false)
              return
            }
            var label = res.committed
              ? 'Curation: committed ' + (res.sha || '')
              : res.skipped
                ? 'Curation: skipped (' + (res.reason || 'clean') + ')'
                : 'Curation: ran'
            setCurationStatus(root, label, true)
          })
          .catch(function () {
            setCurationStatus(root, 'Curation: run failed', false)
          })
      })
    }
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
    bindCuration: bindCuration,
    bindFinderPrefs: bindFinderPrefs,
    bindKeyboardPrefs: bindKeyboardPrefs,
    mcpBase: mcpBase,
    onboardHealthUrl: onboardHealthUrl,
    mcpCall: mcpCall,
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      bindForm(document)
      bindSiFleet(document)
      bindCuration(document)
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
