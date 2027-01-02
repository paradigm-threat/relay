/**
 * In-shell notifications + forge-only desktop update check (GitHub/GitLab clevos).
 */
;(function (global) {
  var GH = 'https://api.github.com/repos/paradigm-threat/clevos/releases/latest'
  var GL = 'https://gitlab.com/api/v4/projects/clevertree%2Fclevos/releases'
  var LOCAL = '0.1.0'
  var KEY = 'clevos.notifications.v1'

  function stripV(t) {
    return String(t || '').replace(/^v/i, '').trim()
  }

  function parseVer(t) {
    var p = stripV(t).split('.').map(function (n) {
      return parseInt(n, 10) || 0
    })
    while (p.length < 3) p.push(0)
    return p
  }

  function newer(a, b) {
    var A = parseVer(a)
    var B = parseVer(b)
    for (var i = 0; i < 3; i++) {
      if (A[i] > B[i]) return true
      if (A[i] < B[i]) return false
    }
    return false
  }

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '{"items":[]}')
    } catch (e) {
      return { items: [] }
    }
  }

  function save(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch (e) {}
  }

  function push(item) {
    var s = load()
    s.items = s.items || []
    s.items.unshift(
      Object.assign({ id: String(Date.now()), ts: Date.now(), read: false }, item)
    )
    s.items = s.items.slice(0, 40)
    save(s)
    return s
  }

  function list() {
    return load().items || []
  }

  function dismiss(id) {
    var s = load()
    s.items = (s.items || []).filter(function (x) {
      return x.id !== id
    })
    save(s)
    return s
  }

  function checkDesktopUpdate() {
    var ua = { 'User-Agent': 'clevos-shell/' + LOCAL }
    return Promise.all([
      fetch(GH, { headers: ua }).then(function (r) {
        return r.ok ? r.json() : null
      }),
      fetch(GL, { headers: ua }).then(function (r) {
        return r.ok ? r.json() : null
      }),
    ]).then(function (pair) {
      var best = null
      var gh = pair[0]
      if (gh && gh.tag_name && newer(gh.tag_name, LOCAL)) {
        best = {
          version: stripV(gh.tag_name),
          source: 'GitHub',
          page: gh.html_url || 'https://github.com/paradigm-threat/clevos/releases/latest',
        }
      }
      var gl = pair[1]
      if (gl && gl.length && gl[0].tag_name && newer(gl[0].tag_name, LOCAL)) {
        var cand = {
          version: stripV(gl[0].tag_name),
          source: 'GitLab',
          page: 'https://gitlab.com/clevertree/clevos/-/releases',
        }
        if (!best || newer(cand.version, best.version)) best = cand
      }
      if (!best) return null
      var dup = list().some(function (n) {
        return n.kind === 'desktop-update' && n.version === best.version
      })
      if (!dup) {
        push({
          kind: 'desktop-update',
          title: 'Desktop update available',
          body: 'clevos ' + best.version + ' on ' + best.source,
          href: best.page,
          version: best.version,
        })
      }
      return best
    })
  }

  global.clevosNotifications = {
    list: list,
    push: push,
    dismiss: dismiss,
    checkDesktopUpdate: checkDesktopUpdate,
    localVersion: LOCAL,
  }
})(typeof window !== 'undefined' ? window : globalThis)
