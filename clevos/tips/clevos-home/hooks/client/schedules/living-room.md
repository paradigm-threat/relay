# Living room movie desk

`stop` is omitted. The next playlist's `play` stops whatever is already playing.

The 15:00 slot is today's calendar-year stack from `recommended.json`. The Music player expands that catalog at fire time into the day's movie queue, skipping titles with no file and AVI files LAN receivers cannot follow.

<ct-schedule at="15:00" action="play">
  <ct-playlist title="Calendar movies" src="http://10.0.0.109:8201/media/house/clevos-movies/catalog/recommended.json"></ct-playlist>
</ct-schedule>
