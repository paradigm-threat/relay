/**
 * Thin top status bar (UX v2) — brand, clock, live, receiver; host bridge and
 * Exit to <OS> only in OS app mode.
 */
import React from 'react'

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

export default function Status(props) {
  var title = str(props && props.title ? props.title : 'ClevOS')
  var live = props && props.live ? true : false
  var clock = str(props && props.clock ? props.clock : '')
  // OS app mode only (launcher user-agent token); never set in a web tab.
  var host = props && props.host ? true : false
  var hostOs = str(props && props.hostOs ? props.hostOs : '')

  return (
    <header className="cv-status flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900 relative">
      <div className="flex items-center gap-2">
        <img
          data-clevos-mark="1"
          src="/assets/ux-kit/assets/brand/mark-dark.svg"
          alt=""
          width={28}
          height={28}
        />
        <span className="font-semibold">{title}</span>
        {live ? (
          <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-900 text-emerald-300">
            Live
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        {host ? (
          <span
            className="cv-chip text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full"
            data-host-bridge-chip
          >
            Host bridge: …
          </span>
        ) : null}
        <span
          className="cv-chip text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full"
          data-receiver-chip
        >
          Receiver: …
        </span>
        {host && hostOs ? (
          <button
            type="button"
            data-exit-ubuntu
            className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full border border-slate-600 bg-slate-800 text-slate-200 cursor-pointer"
            title={'Close ClevOS and return to ' + hostOs}
          >
            {'Exit to ' + hostOs}
          </button>
        ) : null}
        {clock ? <span className="text-sm text-slate-400">{clock}</span> : null}
      </div>
    </header>
  )
}
