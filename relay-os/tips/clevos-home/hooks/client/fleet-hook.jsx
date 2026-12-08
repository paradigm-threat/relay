/**
 * Fleet wallpaper / desktop hook stub — mesh log = IRC #relay.
 * Prefer loading /assets/clevos-fleet-hook.js from the WM Fleet app.
 * User home tip may overlay this path via ~/.clevos/home/hooks/client/.
 */
export default function FleetHook(props) {
  var el = props && props.host
  if (typeof window !== 'undefined' && window.clevosFleetHook && el) {
    window.clevosFleetHook.mount(el, { showInboxWidget: true, showMeshLog: true })
  }
  return null
}
