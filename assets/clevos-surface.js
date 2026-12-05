/**
 * Profile C surface deep links — one clevos app, Chat as SI mode.
 * ?surface=chat → fullscreen Chat inside the SPA shell (no document navigation).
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

  /**
   * On shell home: request fullscreen Chat without unloading the desktop document.
   * Listeners: static index.html openApp, or CS get.jsx.
   */
  function requestHomeChatSurface() {
    if (surface() !== 'chat') return false
    var path = (global.location.pathname || '/').replace(/\/$/, '') || '/'
    if (path !== '/' && path !== '') return false
    try {
      document.documentElement.classList.add('cv-surface-chat-pending')
      // Attribute bridge for CleverScript (addEventListener on CS document is a stub).
      document.documentElement.setAttribute('data-clevos-surface-pending', 'chat')
      document.dispatchEvent(
        new CustomEvent('clevos:surface', { detail: { surface: 'chat' } })
      )
    } catch (e) {}
    return true
  }

  /** On /si-chat/ (and legacy /chat/): enable fullscreen SI chrome. */
  function applyChatSurface() {
    if (surface() !== 'chat') return false
    try {
      document.documentElement.classList.add('cv-surface-chat')
      document.title = 'Clevertree Chat · clevos'
    } catch (e) {}
    return true
  }

  function boot() {
    if (requestHomeChatSurface()) return
    applyChatSurface()
  }

  global.clevosSurface = {
    surface: surface,
    requestHomeChatSurface: requestHomeChatSurface,
    /** @deprecated use requestHomeChatSurface — kept for callers */
    redirectHomeToChatIfNeeded: requestHomeChatSurface,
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
