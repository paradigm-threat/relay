/**
 * Shell wallpaper / root surface wrapper.
 */
import React from 'react'

export default function Wallpaper(props) {
  var children = props && props.children ? props.children : null
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">{children}</div>
  )
}
