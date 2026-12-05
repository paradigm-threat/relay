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

  function render(theme) {
    root.setAttribute('data-theme', theme)
    document.querySelectorAll('[data-theme-label]').forEach(function (el) {
      el.textContent = theme === 'dark' ? 'Light' : 'Dark'
    })
  }

  function apply(theme) {
    render(theme)
    try {
      localStorage.setItem(KEY, theme)
    } catch (e) {}
  }

  apply(preferred())

  // Shell and same-origin app iframes share one theme: `storage` fires in every other document.
  window.addEventListener('storage', function (e) {
    if (e.key === KEY && (e.newValue === 'light' || e.newValue === 'dark')) render(e.newValue)
  })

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
