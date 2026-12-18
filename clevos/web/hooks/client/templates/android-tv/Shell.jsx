/**
 * android-tv — leanback home: vertical scroll + horizontal icon rows.
 * Console is a built-in hero entry; remote-first focus targets.
 */
import React from 'react'
import Status from 'hooks/client/chrome/Status.jsx'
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

function Row(props) {
  var title = props && props.title ? props.title : ''
  var children = props && props.children ? props.children : null
  return (
    <section className="cv-tv-row mb-8">
      <h2 className="text-lg font-semibold mb-3 px-1">{title}</h2>
      <div
        className="cv-tv-row-scroller flex gap-4 overflow-x-auto pb-2"
        style={{ scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch' }}
      >
        {children}
      </div>
      <p className="text-[11px] text-slate-500 mt-1 px-1">Left / right · more apps in this row</p>
    </section>
  )
}

function Tile(props) {
  var app = props && props.app ? props.app : {}
  var onOpen = props && props.onOpen ? props.onOpen : () => {}
  var large = props && props.large ? true : false
  var size = large ? 96 : 72
  return (
    <button
      type="button"
      className="cv-tv-tile flex-shrink-0 flex flex-col items-center gap-2 p-3 rounded-xl border border-transparent bg-slate-900/50 text-inherit cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
      style={{ scrollSnapAlign: 'start', minWidth: large ? '140px' : '110px' }}
      onClick={() => {
        onOpen(app)
      }}
    >
      <img
        src={field(app, 'icon')}
        alt=""
        width={size}
        height={size}
        className="rounded-2xl"
        style={{ borderRadius: '22%' }}
      />
      <span className="text-sm font-semibold text-center">{field(app, 'title')}</span>
    </button>
  )
}

export default function AndroidTvShell(props) {
  var apps = props && props.apps ? props.apps : []
  var live = props && props.live ? true : false
  var host = props && props.host ? true : false
  var hostOs = props && props.hostOs ? props.hostOs : ''
  var clock = props && props.clock ? props.clock : ''
  var openFullscreen = props && props.openFullscreen ? props.openFullscreen : () => {}

  var consoleApp = {
    id: 'console',
    title: 'Console',
    subtitle: 'Talk to this computer',
    href: '/console/',
    icon: '/assets/ux-kit/assets/icons/console.svg',
  }

  var workspace = apps.filter((a) => field(a, 'id') !== 'console')

  return (
    <Wallpaper>
      <div className="cv-tv-shell flex flex-col min-h-full">
        <Status title="ClevOS" live={live} clock={clock} host={host} hostOs={hostOs} />
        <section data-clevos-day-schedule="1" data-src="/hooks/client/schedules/day.md" className="px-8 pt-4"></section>
        <main
          className="flex-1 px-8 py-6 overflow-y-auto"
          style={{ paddingBottom: '48px' }}
          tabIndex={0}
          aria-label="TV home, scrollable"
        >
          <section className="cv-tv-hero mb-8 p-6 rounded-2xl border border-slate-700 bg-slate-900/60 flex flex-wrap items-center gap-6">
            <div className="flex-1 min-w-[220px]">
              <p className="text-sky-400 text-xs tracking-widest uppercase m-0">CleverTree OS</p>
              <h1 className="text-4xl font-bold m-0 mt-1">ClevOS</h1>
              <p className="text-slate-400 mt-2 mb-4">Talk to this computer · remote-friendly Console</p>
              <button
                type="button"
                className="console-entry px-5 py-3 rounded-xl bg-sky-600 text-white font-semibold border-0 cursor-pointer focus:ring-2 focus:ring-sky-300"
                onClick={() => {
                  openFullscreen(consoleApp)
                }}
              >
                Open Console
              </button>
            </div>
            <div className="cv-tv-weather p-4 rounded-xl border border-slate-600 bg-slate-950/50 min-w-[200px]">
              <p className="text-[10px] uppercase tracking-widest text-slate-400 m-0">Weather</p>
              <p className="text-2xl font-semibold m-0 mt-1">72°</p>
              <p className="text-sm text-slate-400 m-0">Partly cloudy · stub</p>
              <img
                className="mt-2"
                src="/assets/ux-kit/assets/icons/weather.svg"
                alt=""
                width={40}
                height={40}
              />
            </div>
          </section>

          <Row title="Workspace">
            <Tile large={true} app={consoleApp} onOpen={openFullscreen} />
            {workspace.map((app) => (
              <Tile key={field(app, 'id')} app={app} onOpen={openFullscreen} />
            ))}
          </Row>

          <Row title="Device">
            <Tile
              app={{
                id: 'apps',
                title: 'All apps',
                href: '/apps/index.html',
                icon: '/assets/ux-kit/assets/icons/apps.svg',
              }}
              onOpen={openFullscreen}
            />
            <Tile
              app={{
                id: 'settings',
                title: 'Settings',
                href: '/settings/',
                icon: '/assets/ux-kit/assets/app-tiles/settings-dark.svg',
              }}
              onOpen={openFullscreen}
            />
            <Tile
              app={{
                id: 'weather',
                title: 'Weather',
                href: '/settings/',
                icon: '/assets/ux-kit/assets/icons/weather.svg',
              }}
              onOpen={openFullscreen}
            />
          </Row>
        </main>
      </div>
    </Wallpaper>
  )
}
