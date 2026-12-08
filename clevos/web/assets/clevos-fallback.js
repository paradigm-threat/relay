/**
 * Shell hook fallback contract — last-good + static recovered shell.
 * @see docs/SHELL_HOOK.md
 */
;(function (global) {
  var KEY = 'clevos.shell.lastGood'
  var bannerId = 'clevos-recovered-banner'

  function showBanner(msg) {
    if (typeof document === 'undefined') return
    var el = document.getElementById(bannerId)
    if (!el) {
      el = document.createElement('div')
      el.id = bannerId
      el.setAttribute('role', 'status')
      el.className = 'cv-banner-stub'
      el.style.cssText =
        'position:fixed;top:48px;left:12px;right:12px;z-index:9999;display:flex;gap:12px;align-items:flex-start'
      document.body.appendChild(el)
    }
    el.innerHTML =
      '<span class="cv-chip">Recovered shell</span><div><strong>Shell script error.</strong> ' +
      String(msg || 'Hook failed — using static shell.') +
      '</div>'
  }

  function saveLastGood(htmlOrMarker) {
    try {
      localStorage.setItem(KEY, String(htmlOrMarker || 'ok'))
      localStorage.setItem(KEY + '.at', String(Date.now()))
    } catch (e) {}
  }

  function hasLastGood() {
    try {
      return !!localStorage.getItem(KEY)
    } catch (e) {
      return false
    }
  }

  /**
   * @param {{ message?: string, path?: string, hard?: boolean }} opts
   */
  function reportHookFailure(opts) {
    opts = opts || {}
    var msg = (opts.path ? opts.path + ': ' : '') + (opts.message || 'hook failed')
    console.warn('[clevos-fallback]', msg)
    showBanner(msg)
    if (opts.hard && !hasLastGood()) {
      // Already on static shell in Profile C; hard navigate only if elsewhere
      try {
        if (location.pathname.indexOf('/hooks/') === 0) {
          location.href = '/'
        }
      } catch (e) {}
    }
    global.dispatchEvent(
      new CustomEvent('clevos:hook-failure', { detail: { message: msg, path: opts.path } })
    )
  }

  function markHookOk() {
    saveLastGood('ok')
    var el = document.getElementById(bannerId)
    if (el && el.parentNode) el.parentNode.removeChild(el)
  }

  global.clevosShell = global.clevosShell || {}
  global.clevosShell.reportHookFailure = reportHookFailure
  global.clevosShell.markHookOk = markHookOk
  global.clevosShell.saveLastGood = saveLastGood
  global.clevosShell.hasLastGood = hasLastGood
})(typeof window !== 'undefined' ? window : globalThis)
