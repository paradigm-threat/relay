/**
 * web-default — Profile C desktop + in-page WM (tiles + taskbar).
 */
import React from 'react'
import Status from 'hooks/client/chrome/Status.jsx'
import Taskbar from 'hooks/client/chrome/Taskbar.jsx'
import Wallpaper from 'hooks/client/chrome/Wallpaper.jsx'

function field(o, key) {
  if (!o || typeof o !== 'object') return ''
  if (Object.keys(o).find((k) => k === key)) {
    var v = o[key]
    if (v === null) return ''
    if (typeof v === 'string') return v
    if (typeof v === 'number') return '' + v
    if (typeof v === 'boolean') {
      if (v) return 'true'
      return 'false'
    }
    return ''
  }
  return ''
}

export default function WebDefaultShell(props) {
  var apps = props && props.apps ? props.apps : []
  var wins = props && props.windows ? props.windows : []
  var notifs = props && props.notifications ? props.notifications : []
  var live = props && props.live ? true : false
  var host = props && props.host ? true : false
  var hostOs = props && props.hostOs ? props.hostOs : ''
  var clock = props && props.clock ? props.clock : ''
  var loadErr = props && props.loadErr ? props.loadErr : ''
  var openApp = props && props.openApp ? props.openApp : () => {}
  var onTaskbarOpen = props && props.onTaskbarOpen ? props.onTaskbarOpen : () => {}
  var onTaskbarWin = props && props.onTaskbarWin ? props.onTaskbarWin : () => {}
  var dismissNotif = props && props.dismissNotif ? props.dismissNotif : () => {}
  var refreshNotifs = props && props.refreshNotifs ? props.refreshNotifs : () => {}
  var openNotif = props && props.openNotif ? props.openNotif : () => {}

  var tiles = apps.map((app) => {
    var stub = field(app, 'status') === 'stub'
    var aid = field(app, 'id')
    var fleetDot = field(app, 'live_status') === 'fleet'
    return (
      <button
        key={aid}
        type="button"
        onClick={() => {
          openApp(app)
        }}
        className={
          'relative flex flex-col items-center gap-2 p-3 rounded-xl text-inherit w-28 border border-transparent hover:border-slate-500 hover:bg-slate-800/60 bg-transparent cursor-pointer' +
          (stub ? ' opacity-90' : '')
        }
      >
        {stub ? (
          <span className="absolute top-1 right-1 text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full bg-sky-900 text-sky-300">
            Soon
          </span>
        ) : null}
        {fleetDot ? (
          <span data-fleet-dot="1" className="cv-fleet-dot absolute top-2 right-2" title="Fleet status" />
        ) : null}
        <img
          src={field(app, 'icon')}
          alt=""
          width={72}
          height={72}
          className="rounded-2xl shadow"
          style={{ borderRadius: '22%' }}
        />
        <span className="text-xs font-semibold text-center text-slate-100">{field(app, 'title')}</span>
        <span className="text-xs text-center text-slate-400">
          {stub ? 'Stub — ' : ''}
          {field(app, 'subtitle')}
        </span>
      </button>
    )
  })

  var taskbarPins = [
    {
      id: 'console',
      title: 'Console',
      href: '/console/',
      icon: '/assets/ux-kit/assets/icons/console.svg',
    },
    {
      id: 'home',
      title: 'Desktop',
      icon: '/assets/ux-kit/assets/brand/mark-dark.svg',
      role: 'home',
    },
    {
      id: 'apps',
      title: 'All apps',
      // Tip dirs return JSON listings; index.html is the real drawer document.
      href: '/apps/index.html',
      icon: '/assets/ux-kit/assets/icons/apps.svg',
    },
  ]

  return (
    <Wallpaper>
      <Status title="ClevOS" live={live} clock={clock} host={host} hostOs={hostOs} />
      <div className="px-8 pt-8 pb-2">
        <p className="text-sky-400 text-xs tracking-widest uppercase mb-1">CleverTree OS</p>
        <h1 className="text-3xl font-bold tracking-tight m-0">ClevOS</h1>
        <p className="mt-2 text-slate-400 max-w-xl text-sm">
          Talk to this computer with Console. Open apps stay on the taskbar — including when
          minimized.
        </p>
        {loadErr ? (
          <p className="mt-2 text-amber-400 text-xs">Using built-in apps list ({loadErr})</p>
        ) : null}
      </div>
      <section data-clevos-day-schedule="1" data-src="/hooks/client/schedules/day.md" className="px-8 pt-4"></section>
      <main className="flex-1 px-8 py-6">
        <div className="flex flex-wrap gap-6">{tiles}</div>
      </main>
      <Taskbar
        pins={taskbarPins}
        windows={wins}
        notifications={notifs}
        onOpen={onTaskbarOpen}
        onWin={onTaskbarWin}
        onDismissNotif={dismissNotif}
        onRefreshNotifs={refreshNotifs}
        onOpenNotif={openNotif}
      />
    </Wallpaper>
  )
}
