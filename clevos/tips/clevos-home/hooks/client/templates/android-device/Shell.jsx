/**
 * android-device — Nova-like launcher: weather widget, icon grid, hotseat.
 * Apps open as fullscreen tasks (maximize after open).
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

function WeatherCard(props) {
  var openWeather = props && props.onOpen ? props.onOpen : () => {}
  return (
    <section className="cv-weather-widget surfacebox mb-4 p-4 rounded-xl border border-slate-700 bg-slate-900/70">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-slate-400 m-0">Weather</p>
          <p className="text-xl font-semibold m-0 mt-1">72° · Partly cloudy</p>
          <p className="text-xs text-slate-400 m-0 mt-1">Example city · High 76° / Low 58°</p>
          <button
            type="button"
            className="mt-3 text-xs px-3 py-1 rounded-lg border border-slate-600 bg-slate-800"
            onClick={openWeather}
          >
            Forecast
          </button>
        </div>
        <img src="/assets/ux-kit/assets/icons/weather.svg" alt="" width={48} height={48} />
      </div>
      <p className="text-[10px] text-slate-500 m-0 mt-2">Stub until clevosHost.weather</p>
    </section>
  )
}

export default function AndroidDeviceShell(props) {
  var apps = props && props.apps ? props.apps : []
  var live = props && props.live ? true : false
  var host = props && props.host ? true : false
  var hostOs = props && props.hostOs ? props.hostOs : ''
  var clock = props && props.clock ? props.clock : ''
  var openApp = props && props.openApp ? props.openApp : () => {}
  var openFullscreen = props && props.openFullscreen ? props.openFullscreen : openApp

  var grid = apps.map((app) => {
    var aid = field(app, 'id')
    return (
      <button
        key={aid}
        type="button"
        className="cv-nova-tile flex flex-col items-center gap-1 p-2 bg-transparent border-0 text-inherit cursor-pointer"
        onClick={() => {
          openFullscreen(app)
        }}
      >
        <img
          src={field(app, 'icon')}
          alt=""
          width={56}
          height={56}
          className="rounded-2xl"
          style={{ borderRadius: '22%' }}
        />
        <span className="text-[11px] font-medium text-center">{field(app, 'title')}</span>
      </button>
    )
  })

  var hotseat = [
    {
      id: 'console',
      title: 'Console',
      href: '/console/',
      icon: '/assets/ux-kit/assets/icons/console.svg',
    },
    {
      id: 'chat',
      title: 'Chat',
      href: '/si-chat/',
      icon: '/assets/ux-kit/assets/app-tiles/chat-dark.svg',
    },
    {
      id: 'apps',
      title: 'All apps',
      href: '/apps/index.html',
      icon: '/assets/ux-kit/assets/icons/apps.svg',
    },
    {
      id: 'settings',
      title: 'Settings',
      href: '/settings/',
      icon: '/assets/ux-kit/assets/app-tiles/settings-dark.svg',
    },
  ].map((item) => (
    <button
      key={item.id}
      type="button"
      className="cv-hotseat-item flex flex-col items-center gap-1 px-2 py-1 bg-transparent border-0 text-inherit cursor-pointer min-w-[56px]"
      onClick={() => {
        openFullscreen(item)
      }}
    >
      <img src={item.icon} alt="" width={40} height={40} className="rounded-xl" />
      <span className="text-[10px]">{item.title}</span>
    </button>
  ))

  return (
    <Wallpaper>
      <div className="cv-nova-shell flex flex-col min-h-full">
        <Status title="ClevOS" live={live} clock={clock} host={host} hostOs={hostOs} />
        <section data-clevos-day-schedule="1" data-src="/hooks/client/schedules/day.md" className="px-4 pt-3"></section>
        <main className="flex-1 px-4 pt-4 pb-28 overflow-y-auto">
          <WeatherCard
            onOpen={() => {
              openFullscreen({
                id: 'weather',
                title: 'Weather',
                href: '/settings/',
                icon: '/assets/ux-kit/assets/icons/weather.svg',
              })
            }}
          />
          <h2 className="text-sm uppercase tracking-widest text-slate-400 mb-3">Workspace</h2>
          <div className="cv-nova-grid grid grid-cols-4 gap-3">{grid}</div>
          <p className="text-xs text-slate-500 mt-4">Tap All apps to browse installed apps.</p>
        </main>
        <nav
          className="cv-hotseat fixed bottom-0 left-0 right-0 flex justify-around items-center px-2 py-2 border-t border-slate-700 bg-slate-950/90"
          aria-label="Hotseat"
        >
          {hotseat}
        </nav>
      </div>
    </Wallpaper>
  )
}
