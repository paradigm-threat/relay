# Day desk

`stop` is omitted. The next playlist's `play` stops whatever is already playing.

When a schedule has multiple `ct-playlist` children, the host picks one uniformly at fire (and at catch-up). Native nodes (Android ClevOS, NobiServ broadcast) first keep only natively playable children (CDN `.m3u`, SomaFM `.pls`, stream URLs), then pick. YouTube Music children stay for web / YouTube hosts.

Sleep (23:00) is **library only**: the Sleep playlist in `sleep.m3u`, the same local tracks as the Sleep library facet. No SomaFM, no YouTube Music child — those were randomly winning overnight.

<ct-schedule at="10:00" action="play" pick="random">
  <ct-playlist title="Ambient (library)" src="https://clevos-music.b-cdn.net/playlists/ambient.m3u"></ct-playlist>
  <ct-playlist title="Christmas (library)" src="https://clevos-music.b-cdn.net/playlists/christmas.m3u"></ct-playlist>
  <ct-playlist title="Winters (library)" src="https://clevos-music.b-cdn.net/playlists/winters.m3u"></ct-playlist>
  <ct-playlist title="Ambient" src="https://music.youtube.com/playlist?list=PLdYCrt6hIRKb7gSF8wd1sYdqcZN0As7Nz"></ct-playlist>
  <ct-playlist title="Deep Space One" src="https://somafm.com/deepspaceone.pls"></ct-playlist>
  <ct-playlist title="Drone Zone" src="https://somafm.com/dronezone.pls"></ct-playlist>
</ct-schedule>

<ct-schedule at="13:00" action="play" pick="random">
  <ct-playlist title="Casual (library)" src="https://clevos-music.b-cdn.net/playlists/casual.m3u"></ct-playlist>
  <ct-playlist title="Christmas (library)" src="https://clevos-music.b-cdn.net/playlists/christmas.m3u"></ct-playlist>
  <ct-playlist title="Winters (library)" src="https://clevos-music.b-cdn.net/playlists/winters.m3u"></ct-playlist>
  <ct-playlist title="Casual" src="https://music.youtube.com/playlist?list=PLdYCrt6hIRKaZUFPKC7JHDRRH0FcALzPe"></ct-playlist>
  <ct-playlist title="SomaFM (all channels)" src="https://clevos-music.b-cdn.net/playlists/somafm.m3u"></ct-playlist>
</ct-schedule>

<ct-schedule at="19:00" action="play" pick="random">
  <ct-playlist title="Ambient (library)" src="https://clevos-music.b-cdn.net/playlists/ambient.m3u"></ct-playlist>
  <ct-playlist title="Christmas (library)" src="https://clevos-music.b-cdn.net/playlists/christmas.m3u"></ct-playlist>
  <ct-playlist title="Winters (library)" src="https://clevos-music.b-cdn.net/playlists/winters.m3u"></ct-playlist>
  <ct-playlist title="Ambient" src="https://music.youtube.com/playlist?list=PLdYCrt6hIRKb7gSF8wd1sYdqcZN0As7Nz"></ct-playlist>
  <ct-playlist title="Deep Space One" src="https://somafm.com/deepspaceone.pls"></ct-playlist>
  <ct-playlist title="Drone Zone" src="https://somafm.com/dronezone.pls"></ct-playlist>
</ct-schedule>

<ct-schedule at="23:00" action="play">
  <ct-playlist title="Sleep (library)" src="https://clevos-music.b-cdn.net/playlists/sleep.m3u"></ct-playlist>
</ct-schedule>
