/**
 * Profile C surface deep links — one clevos app, Chat/Fleet/Inbox as SI modes.
 * ?surface=chat → fullscreen Chat inside the SPA shell (no document navigation).
 * ?open=fleet|inbox|chat|… → open that app in the WM after shell boot.
 * ?fs=1 → maximize the opened app.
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

  function openId() {
    return (params().get('open') || params().get('app') || '').toLowerCase()
  }

  function wantFullscreen() {
    var p = params()
    return p.get('fs') === '1' || p.get('fullscreen') === '1'
  }

  var OPEN_HREF = {
    fleet: { id: 'fleet', title: 'Fleet', href: '/inbox/index.html?view=fleet', icon: '/assets/ux-kit/assets/app-tiles/inbox-dark.svg' },
    inbox: { id: 'inbox', title: 'Inbox', href: '/inbox/index.html', icon: '/assets/ux-kit/assets/app-tiles/inbox-dark.svg' },
    chat: { id: 'chat', title: 'Chat', href: '/si-chat/', icon: '/assets/ux-kit/assets/app-tiles/chat-dark.svg' },
    console: {
      id: 'console',
      title: 'Console',
      href: '/console/',
      icon: '/assets/ux-kit/assets/icons/console.svg',
    },
    finder: {
      id: 'finder',
      title: 'Finder',
      href: '/finder/',
      icon: '/assets/ux-kit/assets/app-tiles/finder-dark.svg',
    },
    notepad: {
      id: 'notepad',
      title: 'Notepad',
      href: '/notepad/',
      icon: '/assets/ux-kit/assets/app-tiles/notepad-dark.svg',
    },
    settings: {
      id: 'settings',
      title: 'Settings',
      href: '/settings/',
      icon: '/assets/ux-kit/assets/app-tiles/settings-dark.svg',
    },
    apps: {
      id: 'apps',
      title: 'All apps',
      href: '/apps/index.html',
      icon: '/assets/ux-kit/assets/icons/apps.svg',
    },
  }

  function openSpec() {
    var id = openId()
    if (!id) return null
    var base = OPEN_HREF[id]
    if (!base) return null
    var href = base.href
    try {
      var q = params()
      var u = new URL(href, global.location.origin)
      ;['box', 'channel', 'topic', 'topicId', 'src', 'name', 'mime'].forEach(function (k) {
        var v = q.get(k)
        if (v) u.searchParams.set(k, v)
      })
      href = u.pathname + u.search
    } catch (_) {}
    return {
      id: base.id,
      title: base.title,
      href: href,
      icon: base.icon,
      maximize: wantFullscreen() || surface() === id || (id === 'chat' && surface() === 'chat'),
    }
  }

  /**
   * On shell home: request fullscreen Chat without unloading the desktop document.
   * Listeners: static index.html openApp, or CS get.jsx.
   */
  function requestHomeChatSurface() {
    if (surface() !== 'chat' && openId() !== 'chat') return false
    var path = (global.location.pathname || '/').replace(/\/$/, '') || '/'
    if (path !== '/' && path !== '') return false
    try {
      document.documentElement.classList.add('cv-surface-chat-pending')
      document.documentElement.setAttribute('data-clevos-surface-pending', 'chat')
      var spec = openSpec() || OPEN_HREF.chat
      document.documentElement.setAttribute('data-clevos-open-pending', JSON.stringify(spec))
      document.dispatchEvent(new CustomEvent('clevos:surface', { detail: { surface: 'chat' } }))
      document.dispatchEvent(new CustomEvent('clevos:open-app', { detail: spec }))
    } catch (e) {}
    return true
  }

  function requestHomeOpen() {
    var spec = openSpec()
    if (!spec) return false
    var path = (global.location.pathname || '/').replace(/\/$/, '') || '/'
    if (path !== '/' && path !== '') return false
    try {
      document.documentElement.setAttribute('data-clevos-open-pending', JSON.stringify(spec))
      if (spec.id === 'chat') {
        document.documentElement.classList.add('cv-surface-chat-pending')
        document.documentElement.setAttribute('data-clevos-surface-pending', 'chat')
      }
      document.dispatchEvent(
        new CustomEvent('clevos:open-app', { detail: spec })
      )
      document.dispatchEvent(
        new CustomEvent('clevos:surface', { detail: { surface: spec.id, open: spec } })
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
    if (requestHomeOpen()) return
    if (requestHomeChatSurface()) return
    applyChatSurface()
  }

  global.clevosSurface = {
    surface: surface,
    openId: openId,
    openSpec: openSpec,
    wantFullscreen: wantFullscreen,
    requestHomeChatSurface: requestHomeChatSurface,
    requestHomeOpen: requestHomeOpen,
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
