/* Theme helper: dark default, persist, sync [data-theme] */
;(function () {
  var KEY = 'clevos-theme'
  var root = document.documentElement

  function preferred() {
    try {
      var saved = localStorage.getItem(KEY)
      if (saved === 'light' || saved === 'dark') return saved
    } catch (e) {}
    return 'dark'
  }

  function apply(theme) {
    root.setAttribute('data-theme', theme)
    try {
      localStorage.setItem(KEY, theme)
    } catch (e) {}
    document.querySelectorAll('[data-theme-label]').forEach(function (el) {
      el.textContent = theme === 'dark' ? 'Light' : 'Dark'
    })
  }

  apply(preferred())

  window.clevosTheme = {
    current: function () {
      return root.getAttribute('data-theme') || 'dark'
    },
    set: apply,
    toggle: function () {
      apply(window.clevosTheme.current() === 'dark' ? 'light' : 'dark')
    },
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-theme-toggle]')
    if (t) {
      e.preventDefault()
      window.clevosTheme.toggle()
    }
  })
})()
