/**
 * clevos shell wallpaper prefs (client-hook / Settings).
 * Keys: localStorage `clevos.wallpaper` = slate | horizon | mesh
 */
;(function (global) {
  var KEY = 'clevos.wallpaper'
  var THEME_KEY = 'clevos.theme' // light | dark | system — optional

  function formFactor() {
    try {
      var form = document.documentElement.getAttribute('data-clevos-form')
      if (form === 'tv' || form === 'mobile' || form === 'desktop') return form
      var profile = document.documentElement.getAttribute('data-clevos-profile')
      if (profile === 'android-tv') return 'tv'
      if (profile === 'android-device') return 'mobile'
    } catch (e) {}
    return 'desktop'
  }

  function packFor(id, ff) {
    if (id === 'slate') return null
    var base = '/assets/ux-kit/assets/wallpapers/' + id + '-'
    var suffix = ff === 'tv' ? 'tv.svg' : ff === 'mobile' ? 'mobile.svg' : 'desktop.svg'
    return {
      dark: base + 'dark-' + suffix,
      light: base + 'light-' + suffix,
    }
  }

  var WALLPAPERS = {
    slate: null,
    horizon: {
      dark: '/assets/ux-kit/assets/wallpapers/horizon-dark-desktop.svg',
      light: '/assets/ux-kit/assets/wallpapers/horizon-light-desktop.svg',
    },
    mesh: {
      dark: '/assets/ux-kit/assets/wallpapers/mesh-dark-desktop.svg',
      light: '/assets/ux-kit/assets/wallpapers/mesh-light-desktop.svg',
    },
  }

  function getId() {
    try {
      var v = localStorage.getItem(KEY)
      if (v && WALLPAPERS[v] !== undefined) return v
    } catch (e) {}
    return 'horizon'
  }

  function setId(id) {
    if (WALLPAPERS[id] === undefined) id = 'horizon'
    try {
      localStorage.setItem(KEY, id)
    } catch (e) {}
    apply()
    try {
      global.dispatchEvent(new CustomEvent('clevos:wallpaper', { detail: { id: id } }))
    } catch (e2) {}
  }

  function isDark() {
    try {
      var t = document.documentElement.getAttribute('data-theme')
      if (t === 'light') return false
      if (t === 'dark') return true
      if (global.matchMedia) return !!global.matchMedia('(prefers-color-scheme: dark)').matches
    } catch (e) {}
    return true
  }

  function apply(root) {
    var id = getId()
    var el =
      root ||
      document.getElementById('clevos-wallpaper-root') ||
      document.querySelector('.clevos-wallpaper') ||
      document.body
    if (!el) return
    var ff = formFactor()
    var pack = packFor(id, ff) || WALLPAPERS[id]
    el.setAttribute('data-wallpaper', id)
    el.setAttribute('data-wallpaper-form', ff)
    if (!pack) {
      el.style.backgroundImage = ''
      el.style.backgroundColor = ''
      el.classList.add('clevos-wallpaper-slate')
      el.classList.remove('clevos-wallpaper-image')
      return
    }
    var url = isDark() ? pack.dark : pack.light
    el.classList.remove('clevos-wallpaper-slate')
    el.classList.add('clevos-wallpaper-image')
    el.style.backgroundImage = 'url("' + url + '")'
    el.style.backgroundSize = 'cover'
    el.style.backgroundPosition = 'center'
    el.style.backgroundRepeat = 'no-repeat'
    el.style.backgroundAttachment = 'fixed'
  }

  function bindForm(root) {
    root = root || document
    var nodes = root.querySelectorAll('[data-wallpaper-choice]')
    var cur = getId()
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i]
      if (n.type === 'radio') {
        n.checked = n.value === cur
        n.addEventListener('change', function () {
          if (this.checked) setId(this.value)
        })
      }
    }
  }

  global.clevosWallpaper = {
    KEY: KEY,
    getId: getId,
    setId: setId,
    apply: apply,
    bindForm: bindForm,
  }

  function boot() {
    apply()
    bindForm()
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot)
  } else {
    boot()
  }
  global.addEventListener('clevos:theme', function () {
    apply()
  })
})(typeof window !== 'undefined' ? window : globalThis)
