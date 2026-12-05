/**
 * Profile C surface deep links — one clevos app, Chat as SI mode.
 * ?surface=chat → fullscreen Chat (/chat/?surface=chat)
 * @see docs/CHAT.md
 */
;(function (global) {
  function params() {
    try {
      return new URLSearchParams(global.location.search)
    } catch (e) {
      return new URLSearchParams()
    }
  }

  function surface() {
    return (params().get('surface') || '').toLowerCase()
  }

  /** On shell home: bounce chat-first deep links to fullscreen Chat. */
  function redirectHomeToChatIfNeeded() {
    if (surface() !== 'chat') return false
    var path = (global.location.pathname || '/').replace(/\/$/, '') || '/'
    if (path !== '/' && path !== '') return false
    global.location.replace('/chat/?surface=chat')
    return true
  }

  /** On /chat/: enable fullscreen SI chrome. */
  function applyChatSurface() {
    if (surface() !== 'chat') return false
    try {
      document.documentElement.classList.add('cv-surface-chat')
      document.title = 'Clevertree Chat · clevos'
    } catch (e) {}
    return true
  }

  function boot() {
    if (redirectHomeToChatIfNeeded()) return
    applyChatSurface()
  }

  global.clevosSurface = {
    surface: surface,
    redirectHomeToChatIfNeeded: redirectHomeToChatIfNeeded,
    applyChatSurface: applyChatSurface,
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot)
    } else {
      boot()
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
