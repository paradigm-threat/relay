/**
 * Shell wallpaper root — image from ux-kit via clevos-wallpaper.js (client hook).
 */
import React from 'react'

export default function Wallpaper(props) {
  var children = props && props.children ? props.children : null
  return (
    <div
      id="clevos-wallpaper-root"
      className="clevos-wallpaper min-h-screen text-slate-100 flex flex-col"
      data-wallpaper="horizon"
    >
      {children}
    </div>
  )
}
