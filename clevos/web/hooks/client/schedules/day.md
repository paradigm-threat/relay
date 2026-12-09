# Day desk

`stop` is omitted. The next playlist's `play` stops whatever is already playing.

When a schedule has multiple `ct-playlist` children, the host picks one uniformly at fire (and at catch-up). NobiServ broadcast mode re-rolls to a playable source (SomaFM / local) if YouTube Music is not available.

<ct-schedule at="07:00" action="play" pick="random">
  <ct-playlist title="Ambient" src="https://music.youtube.com/playlist?list=PLdYCrt6hIRKb7gSF8wd1sYdqcZN0As7Nz"></ct-playlist>
  <ct-playlist title="Deep Space One" src="https://somafm.com/deepspaceone.pls"></ct-playlist>
  <ct-playlist title="Drone Zone" src="https://somafm.com/dronezone.pls"></ct-playlist>
</ct-schedule>

<ct-schedule at="10:00" action="play" pick="random">
  <ct-playlist title="Casual" src="https://music.youtube.com/playlist?list=PLdYCrt6hIRKaZUFPKC7JHDRRH0FcALzPe"></ct-playlist>
  <ct-playlist title="Groove Salad" src="https://somafm.com/groovesalad.pls"></ct-playlist>
</ct-schedule>

<ct-schedule at="19:00" action="play" pick="random">
  <ct-playlist title="Ambient" src="https://music.youtube.com/playlist?list=PLdYCrt6hIRKb7gSF8wd1sYdqcZN0As7Nz"></ct-playlist>
  <ct-playlist title="Deep Space One" src="https://somafm.com/deepspaceone.pls"></ct-playlist>
  <ct-playlist title="Drone Zone" src="https://somafm.com/dronezone.pls"></ct-playlist>
</ct-schedule>

<ct-schedule at="23:00" action="play">
  <ct-playlist title="Sleep" src="https://music.youtube.com/playlist?list=PLdYCrt6hIRKaYNUylan-JUWyNX4eC-lXI"></ct-playlist>
</ct-schedule>
