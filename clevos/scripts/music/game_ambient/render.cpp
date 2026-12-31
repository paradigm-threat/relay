// usage: render FILE TRACK SECONDS OUT.wav   One chip song through the player's own Game Music Emu build.
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include "gme.h"
int main(int argc, char** argv) {
  if (argc < 5) return 1;
  Music_Emu* e = 0; int track = atoi(argv[2]); const int rate = 44100;
  if (gme_err_t er = gme_open_file(argv[1], &e, rate)) { fprintf(stderr, "%s\n", er); return 1; }
  long ms = atol(argv[3]) * 1000; // looping songs loop to the cap, as in the NSF run; others end by themselves
  if (gme_err_t er = gme_start_track(e, track)) { fprintf(stderr, "%s\n", er); return 1; }
  long left = ms * rate / 1000; std::vector<short> pcm; short b[4096];
  while (left > 0 && !gme_track_ended(e)) { if (gme_play(e, 4096, b)) break; long n = left < 2048 ? left : 2048; pcm.insert(pcm.end(), b, b + n * 2); left -= n; }
  FILE* f = fopen(argv[4], "wb"); if (!f) return 1; unsigned bytes = pcm.size() * 2;
  unsigned h[11] = {0x46464952, bytes + 36, 0x45564157, 0x20746d66, 16, 1 | 2 << 16, (unsigned)rate, (unsigned)rate * 4, 4 | 16 << 16, 0x61746164, bytes};
  fwrite(h, 4, 11, f); fwrite(pcm.data(), 2, pcm.size(), f); fclose(f); gme_delete(e); return 0;
}
