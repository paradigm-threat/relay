/**
 * clevos Settings prefs — IPFS toggles (default on).
 * @see docs/IPFS.md
 */
;(function (global) {
  var KEYS = {
    master: 'clevos.ipfs.enabled',
    local: 'clevos.ipfs.local',
    remote: 'clevos.ipfs.remote',
    live: 'clevos.live',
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

  global.clevosSettings = {
    keys: KEYS,
    getIpfsPrefs: getIpfsPrefs,
    setIpfsPrefs: setIpfsPrefs,
    bindForm: bindForm,
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      bindForm(document)
    })
  }
})(typeof window !== 'undefined' ? window : globalThis)
