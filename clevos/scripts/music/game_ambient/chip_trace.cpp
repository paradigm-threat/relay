// Exact note-on log for GBS and VGM, the counterpart of note_trace.cpp (SPC, NSF).
// usage: chip_trace FILE TRACK SECONDS   -> lines "time_s voice level semitone"
// Voices, GBS: 0-1 pulse, 2 wave, 3 noise. VGM: 0-5 FM, 6 sample, 7-9 PSG tone, 10 PSG noise.
#include <zlib.h>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
static unsigned char g_reg[0x30]; static bool g_hit[0x30];
static inline void gb_hook(int r, int d) { if (r >= 0 && r < 0x30) { g_reg[r] = (unsigned char)d; g_hit[r] = true; } }
#define GME_APU_HOOK(emu, reg, data) gb_hook((int)(reg), (int)(data))
#include "Gbs_Emu.cpp"
#include "Gb_Cpu.cpp"
#include "gme.h"

// One voice sampled 60 times a second, by the same rules as the NES log.
struct Chan {
  double note = -99, cand = -99, vol = 0; int held = 0, since = 99; bool on = false;
  void step(double t, int v, double level, double pitch, bool restart) {
    bool hit = false, sounding = level > 0;
    if (sounding && !on) hit = true;
    else if (sounding && level - vol >= 4 / 15.0 - 1e-9) hit = true;
    // Some drivers retrigger on every frame to set the volume; only a retrigger after a pause is a note.
    else if (sounding && restart && since >= 3) hit = true;
    since = restart ? 0 : since + 1;
    if (sounding && fabs(pitch - cand) < 0.5) ++held; else { cand = pitch; held = 1; }
    // A new pitch must hold three frames, so 60 Hz chord arpeggios are one note.
    if (sounding && !hit && held == 3 && fabs(pitch - note) >= 0.8) hit = true;
    if (hit) { printf("%.3f %d %.4f %d\n", t, v, level, (int)lround(pitch)); note = pitch; }
    on = sounding; vol = level;
  }
};

static void gbs(Music_Emu* e, double secs) {
  short buf[1470]; Chan c[4]; int env[4] = {0};
  for (long f = 0; f < (long)(secs * 60); ++f) {
    memset(g_hit, 0, sizeof g_hit);
    if (gme_play(e, 1470, buf)) return;
    for (int v = 0; v < 4; ++v) {
      unsigned char* p = g_reg + v * 5; bool trig = g_hit[v * 5 + 4] && (p[4] & 0x80);
      double level, pitch = 0; int freq = p[3] | (p[4] & 7) << 8;
      if (v == 2) { static const double k[4] = {0, 1, .5, .25}; level = (p[0] & 0x80) ? k[p[2] >> 5 & 3] : 0; }
      else { level = (p[2] >> 4) / 15.0; if (!(p[2] >> 4) && (p[2] & 8) && (p[2] & 7)) level = 0.5; }
      if (!(g_reg[0x16] & 0x80) || !((g_reg[0x15] >> v | g_reg[0x15] >> (v + 4)) & 1)) level = 0;
      if (v != 3) pitch = 12 * log2((v == 2 ? 65536.0 : 131072.0) / (2048 - freq));
      bool fades = v == 2 || (p[2] & 7) || (p[4] & 0x40);
      if (trig) env[v] = 1;
      c[v].step(f / 60.0, v, env[v] ? level : 0, pitch, trig && fades);
    }
  }
}

static void vgm(const std::vector<unsigned char>& d, double secs) {
  auto u32 = [&](size_t i) { return i + 4 <= d.size() ? (unsigned)(d[i] | d[i + 1] << 8 | d[i + 2] << 16 | (unsigned)d[i + 3] << 24) : 0u; };
  size_t pos = 0x40; if (u32(8) >= 0x150 && u32(0x34)) pos = 0x34 + u32(0x34);
  size_t loop = u32(0x1c) ? 0x1c + u32(0x1c) : 0;
  double psg_clk = u32(0x0c) & 0x3fffffff ? u32(0x0c) & 0x3fffffff : 3579545, fm_clk = u32(0x2c) & 0x3fffffff; if (!fm_clk) fm_clk = 7670454;
  unsigned char ym[2][256]; memset(ym, 0, sizeof ym); for (int p = 0; p < 2; ++p) { for (int r = 0x40; r < 0x50; ++r) ym[p][r] = 127; for (int r = 0xb4; r < 0xb8; ++r) ym[p][r] = 0xc0; }
  int psg_tone[4] = {0}, psg_att[4] = {15, 15, 15, 15}, latch = 0, keys[6] = {0}; bool rekey[6] = {0}, noise_hit = false;
  Chan c[11]; double dac_last = -9; std::vector<unsigned char> pcm; size_t pcm_at = 0; long t = 0, frame = 0, end = (long)(secs * 44100); long loop_t = -1;
  auto dac = [&](int v) { if (abs(v - 128) > 10) { double now = t / 44100.0; if (now - dac_last > 0.03) printf("%.3f 6 1.0000 0\n", now); dac_last = now; } };
  auto frames = [&]() {
    for (; frame * 735 <= t && frame * 735 < end; ++frame) {
      double now = frame / 60.0;
      for (int v = 0; v < 6; ++v) {
        int p = v / 3, ch = v % 3, alg = ym[p][0xb0 + ch] & 7, tl = 127;
        static const int slot[4] = {0, 8, 4, 12}; static const int carriers[8] = {8, 8, 8, 8, 10, 14, 14, 15};
        for (int o = 0; o < 4; ++o) if (carriers[alg] >> o & 1) tl = std::min(tl, ym[p][0x40 + slot[o] + ch] & 127);
        bool heard = keys[v] && (ym[p][0xb4 + ch] & 0xc0) && !(v == 5 && ym[0][0x2b] & 0x80);
        int hi = ym[p][0xa4 + ch], fnum = ym[p][0xa0 + ch] | (hi & 7) << 8, block = hi >> 3 & 7;
        double hz = fnum * fm_clk / 144.0 * pow(2, block - 21);
        c[v].step(now, v, heard ? pow(10, -tl * 0.75 / 20) : 0, hz > 0 ? 12 * log2(hz) : -99, rekey[v]); rekey[v] = false;
      }
      for (int v = 0; v < 4; ++v) {
        double level = psg_att[v] < 15 ? 0.5 * pow(10, -psg_att[v] / 10.0) : 0, pitch = 0;
        if (v < 3) { if (psg_tone[v] < 4) level = 0; else pitch = 12 * log2(psg_clk / 32 / psg_tone[v]); }
        c[7 + v].step(now, 7 + v, level, pitch, v == 3 && noise_hit);
      }
      noise_hit = false;
    }
  };
  while (pos < d.size() && t < end) {
    int op = d[pos], a = pos + 1 < d.size() ? d[pos + 1] : 0, b = pos + 2 < d.size() ? d[pos + 2] : 0; long wait = 0;
    if (op == 0x50) {
      if (a & 0x80) latch = a >> 4 & 7;
      int v = latch >> 1;
      if (latch & 1) psg_att[v] = a & 15;
      else if (v == 3) { psg_tone[3] = a & 7; noise_hit = true; }
      else psg_tone[v] = a & 0x80 ? (psg_tone[v] & 0x3f0) | (a & 15) : (psg_tone[v] & 15) | (a & 0x3f) << 4;
      pos += 2;
    } else if (op == 0x52 || op == 0x53) {
      if (op == 0x52 && a == 0x28) { int k = b & 3, v = k + (b & 4 ? 3 : 0); if (k < 3) { if ((b >> 4) && !keys[v]) rekey[v] = true; keys[v] = b >> 4; } }
      else if (op == 0x52 && a == 0x2a) dac(b);
      else ym[op - 0x52][a] = (unsigned char)b;
      pos += 3;
    } else if (op == 0x61) { wait = a | b << 8; pos += 3; }
    else if (op == 0x62) { wait = 735; ++pos; } else if (op == 0x63) { wait = 882; ++pos; }
    else if (op == 0x66) { if (!loop || loop >= d.size() || t == loop_t) break; loop_t = t; pos = loop; }
    else if (op == 0x67) { size_t size = u32(pos + 3) & 0x7fffffff; if (b == 0 && loop_t < 0 && pos + 7 + size <= d.size()) pcm.insert(pcm.end(), d.begin() + pos + 7, d.begin() + pos + 7 + size); pos += 7 + size; }
    else if (op == 0xe0) { pcm_at = u32(pos + 1); pos += 5; }
    else if (op >= 0x70 && op < 0x80) { wait = (op & 15) + 1; ++pos; }
    else if (op >= 0x80 && op < 0x90) { wait = op & 15; if (pcm_at < pcm.size()) dac(pcm[pcm_at]); ++pcm_at; ++pos; }
    else if (op == 0x93) { printf("%.3f 6 1.0000 0\n", t / 44100.0); pos += 11; } else if (op == 0x95) { printf("%.3f 6 1.0000 0\n", t / 44100.0); pos += 5; }
    else if (op == 0x90 || op == 0x91) pos += 5; else if (op == 0x92) pos += 6; else if (op == 0x94) pos += 2;
    else if (op < 0x40 || op == 0x4f) pos += 2; else if (op < 0xc0) pos += 3; else if (op < 0xe0) pos += 4; else pos += 5;
    t += wait; frames();
  }
}

int main(int argc, char** argv) {
  if (argc < 4) return 1;
  gzFile f = gzopen(argv[1], "rb"); if (!f) return 1;
  std::vector<unsigned char> d; unsigned char b[65536]; int n; while ((n = gzread(f, b, sizeof b)) > 0) d.insert(d.end(), b, b + n); gzclose(f);
  if (d.size() > 0x40 && !memcmp(d.data(), "Vgm ", 4)) { vgm(d, atof(argv[3])); return 0; }
  Music_Emu* e = 0; if (gme_err_t er = gme_open_file(argv[1], &e, 44100)) { fprintf(stderr, "%s\n", er); return 1; }
  g_reg[0x15] = 0xff; g_reg[0x16] = 0x80; // the player sets these itself, without the hook
  if (gme_err_t er = gme_start_track(e, atoi(argv[2]))) { fprintf(stderr, "%s\n", er); return 1; }
  gbs(e, atof(argv[3])); gme_delete(e); return 0;
}
