/**
 * Shell taskbar (UX v2) — pins + running tasks (incl. minimized) + notifications.
 * SPA: buttons only (no <a href> document navigations).
 */
import React, { useState } from 'react'

function str(v) {
  if (v === null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return '' + v
  if (typeof v === 'boolean') {
    if (v) return 'true'
    return 'false'
  }
  return '' + v
}

function field(o, key) {
  if (!o || typeof o !== 'object') return ''
  if (Object.keys(o).find((k) => k === key)) return str(o[key])
  return ''
}

function isMin(w) {
  var m = field(w, 'minimized')
  return m === 'true' || m === true
}

function isFocused(w) {
  var f = field(w, 'focused')
  return f === 'true' || f === true
}

export default function Taskbar(props) {
  var pins = props && props.pins ? props.pins : []
  var windows = props && props.windows ? props.windows : []
  var notifications = props && props.notifications ? props.notifications : []
  var onOpen = props && props.onOpen ? props.onOpen : null
  var onWin = props && props.onWin ? props.onWin : null
  var onDismissNotif = props && props.onDismissNotif ? props.onDismissNotif : null
  var onRefreshNotifs = props && props.onRefreshNotifs ? props.onRefreshNotifs : null
  var onOpenNotif = props && props.onOpenNotif ? props.onOpenNotif : null

  var openState = useState(false)
  var open = openState[0]
  var setOpen = openState[1]

  var unread = 0
  for (var i = 0; i < notifications.length; i++) {
    if (!notifications[i].read) unread++
  }

  var pinButtons = pins.map((it) => {
    var running = null
    for (var j = 0; j < windows.length; j++) {
      if (field(windows[j], 'id') === field(it, 'id')) {
        running = windows[j]
        break
      }
    }
    var cls =
      'cv-taskbar-btn cv-taskbar-pin inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-slate-100 bg-transparent border-0 cursor-pointer'
    if (running) {
      if (isFocused(running) && !isMin(running)) cls += ' is-focused'
      else if (isMin(running)) cls += ' is-min'
      else cls += ' is-open'
    }
    return (
      <button
        key={'pin-' + field(it, 'id')}
        type="button"
        className={cls}
        title={field(it, 'title')}
        aria-label={field(it, 'title')}
        onClick={() => {
          if (running && onWin) {
            onWin(running)
            return
          }
          if (onOpen) onOpen(it)
        }}
      >
        <img src={field(it, 'icon')} alt="" width={28} height={28} />
        <span>{field(it, 'title')}</span>
      </button>
    )
  })

  var winButtons = []
  for (var wi = 0; wi < windows.length; wi++) {
    var w = windows[wi]
    var pinned = false
    for (var k = 0; k < pins.length; k++) {
      if (field(pins[k], 'id') === field(w, 'id')) {
        pinned = true
        break
      }
    }
    if (pinned) continue
    var min = isMin(w)
    var focused = isFocused(w) && !min
    var stateLabel = min ? 'Minimized' : focused ? 'Active' : 'Open'
    var cls =
      'cv-taskbar-btn cv-taskbar-task inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-slate-100 bg-transparent border-0 cursor-pointer'
    if (focused) cls += ' is-focused'
    else if (min) cls += ' is-min'
    else cls += ' is-open'
    winButtons.push(
      <button
        key={'win-' + field(w, 'id')}
        type="button"
        className={cls}
        title={stateLabel + ' — ' + field(w, 'title')}
        aria-label={field(w, 'title') + ', ' + stateLabel}
        onClick={() => {
          if (onWin) onWin(w)
        }}
      >
        {field(w, 'icon') ? <img src={field(w, 'icon')} alt="" width={28} height={28} /> : null}
        <span>{field(w, 'title')}</span>
        <span className="cv-taskbar-state text-xs text-slate-400">{stateLabel}</span>
      </button>
    )
  }

  return (
    <footer className="cv-taskbar cv-dock" role="toolbar" aria-label="Taskbar">
      <div className="cv-taskbar-pins flex flex-wrap gap-2 items-center">{pinButtons}</div>
      <div
        className="cv-taskbar-running flex flex-wrap gap-2 items-center flex-1 min-w-0"
        aria-label={'Open apps (' + windows.length + ')'}
      >
        {winButtons}
      </div>
      <div className="cv-taskbar-tray relative flex items-center gap-2">
        <button
          type="button"
          className="cv-taskbar-btn inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-slate-100 bg-transparent border-0 cursor-pointer"
          title="Notifications"
          aria-expanded={open ? 'true' : 'false'}
          aria-label={unread > 0 ? 'Notifications, ' + unread + ' new' : 'Notifications'}
          onClick={() => {
            setOpen(!open)
            if (onRefreshNotifs) onRefreshNotifs()
          }}
        >
          <img src="/assets/ux-kit/assets/icons/notifications.svg" alt="" width={28} height={28} />
          <span>Notifications</span>
          {unread > 0 ? (
            <span className="cv-taskbar-badge text-xs px-1.5 py-0.5 rounded-full bg-sky-700 text-sky-100">
              {unread}
            </span>
          ) : null}
        </button>
        {open ? (
          <div
            className="cv-notif-panel absolute right-0 bottom-14 z-50 w-96 max-h-96 overflow-auto rounded-lg border border-slate-700 bg-slate-900 shadow-xl p-2"
            role="dialog"
            aria-label="Notifications"
          >
            <div className="flex justify-between items-center px-2 py-1 mb-1">
              <span className="text-sm font-semibold text-slate-100">Notifications</span>
              <button
                type="button"
                className="text-sm text-slate-400 bg-transparent border-0 cursor-pointer"
                onClick={() => {
                  setOpen(false)
                }}
              >
                Close
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="text-sm text-slate-400 px-2 py-4">You&apos;re all caught up.</p>
            ) : (
              notifications.map((n) => {
                return (
                  <div
                    key={str(n.id)}
                    className="px-2 py-2 mb-1 rounded border border-slate-800 hover:bg-slate-800/60"
                  >
                    <div className="text-sm font-medium text-slate-100">
                      {str(n.title)}
                      {!n.read ? <span className="ml-2 text-xs text-sky-300">New</span> : null}
                    </div>
                    <div className="text-sm text-slate-400 mt-0.5">{str(n.body)}</div>
                    <div className="flex gap-3 mt-2">
                      {n.href || onOpenNotif ? (
                        <button
                          type="button"
                          className="text-sm text-sky-400 bg-transparent border-0 cursor-pointer p-0"
                          onClick={() => {
                            if (onOpenNotif) onOpenNotif(n)
                            else if (n.href) {
                              try {
                                globalThis.open(str(n.href), '_blank', 'noopener,noreferrer')
                              } catch (e) {}
                            }
                            setOpen(false)
                          }}
                        >
                          Open
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="text-sm text-slate-400 bg-transparent border-0 cursor-pointer p-0"
                        onClick={() => {
                          if (onDismissNotif) onDismissNotif(str(n.id))
                        }}
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        ) : null}
      </div>
    </footer>
  )
}
