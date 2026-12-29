/* Render SPC/NSF/etc via libgme: intro + N loops, then fade. */
#include "gme.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

static void die(const char *m) { fprintf(stderr, "spc_render: %s\n", m); exit(1); }

static int peak_of(const short *buf, int n) {
    int best = 0;
    for (int i = 0; i < n; i++) {
        int v = buf[i] < 0 ? -buf[i] : buf[i];
        if (v > best) best = v;
    }
    return best;
}

static unsigned long long pcm_hash(const short *buf, int n) {
    unsigned long long h = 1469598103934665603ULL;
    for (int i = 0; i < n; i += 8) {
        unsigned char q = (unsigned char)(buf[i] / 512);
        h ^= q;
        h *= 1099511628211ULL;
    }
    return h;
}

/* Detect a loop or natural end. intro/loop are 0 when the song ends instead. */
static void scan_length(Music_Emu *emu, int rate, int *intro_ms, int *loop_ms, int *end_ms) {
    const int step_ms = 16;
    const int step = rate * step_ms / 1000;
    short *buf = (short *)malloc((size_t)step * 2 * sizeof(short));
    unsigned long long *hashes = NULL;
    int count = 0, cap = 0, heard = 0, silent = 0, elapsed = 0;
    *intro_ms = 0;
    *loop_ms = 0;
    *end_ms = 0;
    if (!buf) return;
    gme_set_autoload_playback_limit(emu, 0);
    gme_ignore_silence(emu, 1);
    while (elapsed < 600000) {
        if (gme_track_ended(emu)) { *end_ms = elapsed > 0 ? elapsed : 1; break; }
        if (gme_play(emu, step * 2, buf)) { *end_ms = elapsed > 0 ? elapsed : 1; break; }
        if (peak_of(buf, step * 2) > 180) { heard = 1; silent = 0; }
        else if (heard) {
            silent += step_ms;
            if (silent >= 3000) { *end_ms = elapsed - silent + step_ms; if (*end_ms < 1) *end_ms = 1; break; }
        }
        if (count == cap) {
            int next = cap ? cap * 2 : 256;
            unsigned long long *grown = (unsigned long long *)realloc(hashes, (size_t)next * sizeof(*hashes));
            if (!grown) break;
            hashes = grown;
            cap = next;
        }
        hashes[count++] = pcm_hash(buf, step * 2);
        elapsed += step_ms;
        if (count > 32 && heard) {
            int latest = count - 1;
            int found = 0;
            for (int period = 1000 / step_ms; period <= latest / 2; period++) {
                int confirm = period > 16 ? period : 16;
                if (latest + 1 < confirm + period) continue;
                int matched = 1;
                for (int k = 0; k < confirm; k++) {
                    unsigned long long now = hashes[latest - k];
                    unsigned long long then = hashes[latest - k - period];
                    int near = now == then
                        || (k + 1 < confirm && now == hashes[latest - k - period - 1])
                        || (period + k + 1 < count && now == hashes[latest - k - period + 1]);
                    if (!near) { matched = 0; break; }
                }
                if (matched) {
                    *loop_ms = period * step_ms;
                    *intro_ms = (latest + 1 - confirm - period) * step_ms;
                    found = 1;
                    break;
                }
            }
            if (found) break;
        }
    }
    free(buf);
    free(hashes);
}

static void apply_loop_plan(int intro, int loop, int *play_ms, int *fade_ms) {
    int pass = intro + loop;
    if (pass >= 240000) {
        *play_ms = pass;
        *fade_ms = 0;
        return;
    }
    int end = intro + loop * 2;
    int fade = *fade_ms > 0 ? *fade_ms : 8000;
    if (fade > end - pass) fade = end - pass;
    if (fade < 1) fade = 1;
    *fade_ms = fade;
    *play_ms = end - fade;
}

int main(int argc, char **argv) {
    const char *in = NULL, *out = NULL;
    int loops = 1;
    int fade_ms = 8000;
    int rate = 44100;
    int track = 0;
    int default_ms = 150000;
    int force_ms = 0; /* if >0, ignore tag lengths */

    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "--loops") && i+1 < argc) loops = atoi(argv[++i]);
        else if (!strcmp(argv[i], "--fade-ms") && i+1 < argc) fade_ms = atoi(argv[++i]);
        else if (!strcmp(argv[i], "--rate") && i+1 < argc) rate = atoi(argv[++i]);
        else if (!strcmp(argv[i], "--track") && i+1 < argc) track = atoi(argv[++i]);
        else if (!strcmp(argv[i], "--default-ms") && i+1 < argc) default_ms = atoi(argv[++i]);
        else if (!strcmp(argv[i], "--force-ms") && i+1 < argc) force_ms = atoi(argv[++i]);
        else if (!strcmp(argv[i], "--info")) { /* print tags only */ force_ms = -2; }
        else if (!strcmp(argv[i], "-h") || !strcmp(argv[i], "--help")) {
            fprintf(stderr,
                "usage: spc_render [opts] input.spc output.wav\n"
                "  --loops N       full loops after intro (default 1)\n"
                "  --fade-ms N     fade length (default 8000)\n"
                "  --rate N        sample rate (default 44100)\n"
                "  --track N       track index (default 0)\n"
                "  --default-ms N  when no length/loop tags (default 150000)\n"
                "  --force-ms N    ignore tags; play N ms then fade\n"
                "  --info          print game/song/length tags and exit\n");
            return 0;
        } else if (!in) in = argv[i];
        else if (!out) out = argv[i];
        else die("extra args");
    }
    if (!in) die("need input");
    if (force_ms != -2 && !out) die("need output (or --info)");

    Music_Emu *emu = NULL;
    gme_err_t err = gme_open_file(in, &emu, rate);
    if (err) { fprintf(stderr, "spc_render: open: %s\n", err); return 1; }

    gme_info_t *info = NULL;
    err = gme_track_info(emu, &info, track);
    if (err) { gme_delete(emu); fprintf(stderr, "spc_render: info: %s\n", err); return 1; }

    int play_ms;
    int tagged_ms = info->length;
    int intro = info->intro_length > 0 ? info->intro_length : 0;
    int loop = info->loop_length > 0 ? info->loop_length : 0;
    if (force_ms > 0) {
        play_ms = force_ms;
    } else if (loop > 0) {
        int pass = intro + loop;
        if (pass >= 240000) {
            play_ms = pass;
            fade_ms = 0;
        } else {
            int loops_n = loops > 0 ? loops : 2;
            if (loops_n < 2) loops_n = 2;
            play_ms = intro + loop * loops_n;
            if (play_ms > intro + loop)
                ; /* fade occupies the tail of the second loop */
            if (fade_ms > play_ms - pass)
                fade_ms = play_ms - pass;
            if (fade_ms < 1) fade_ms = 1;
            play_ms = play_ms - fade_ms; /* fade starts here and ends before the third loop */
        }
    } else if (info->length > 0 && info->loop_length == 0) {
        play_ms = info->length;
        fade_ms = 0;
    } else {
        /* Missing SPC loop tags are not treated as a natural end. Scan later. */
        play_ms = -1;
    }
    (void)default_ms;

    if (force_ms == -2) {
        printf("game=%s\nsong=%s\nauthor=%s\nlength=%d\nintro=%d\nloop=%d\n",
            info->game ? info->game : "",
            info->song ? info->song : "",
            info->author ? info->author : "",
            info->length, info->intro_length, info->loop_length);
        gme_free_info(info);
        gme_delete(emu);
        return 0;
    }

    fprintf(stderr,
        "spc_render: game=%s song=%s length=%d intro=%d loop=%d -> play_ms=%d fade_ms=%d\n",
        info->game ? info->game : "?",
        info->song ? info->song : "?",
        info->length, info->intro_length, info->loop_length, play_ms, fade_ms);

    gme_free_info(info);

    err = gme_start_track(emu, track);
    if (err) { gme_delete(emu); fprintf(stderr, "spc_render: start: %s\n", err); return 1; }

    if (play_ms < 0) {
        int found_intro = 0, found_loop = 0, found_end = 0;
        scan_length(emu, rate, &found_intro, &found_loop, &found_end);
        if (found_loop > 0) apply_loop_plan(found_intro, found_loop, &play_ms, &fade_ms);
        else if (found_end > 0) { play_ms = found_end; fade_ms = 0; }
        else if (tagged_ms > 0) { play_ms = tagged_ms; fade_ms = 0; }
        else { play_ms = 600000 - fade_ms; }
        err = gme_start_track(emu, track);
        if (err) { gme_delete(emu); fprintf(stderr, "spc_render: restart: %s\n", err); return 1; }
        fprintf(stderr, "spc_render: scanned intro=%d loop=%d end=%d -> fade_start=%d fade_ms=%d\n",
            found_intro, found_loop, found_end, play_ms, fade_ms);
    }

    /* Fade begins at play_ms; track ends after fade_ms more. */
    if (fade_ms > 0) gme_set_fade(emu, play_ms);

    FILE *fp = fopen(out, "wb");
    if (!fp) { gme_delete(emu); die("cannot write output"); }

    /* Write WAV header placeholder; patch sizes at end. */
    uint32_t data_bytes = 0;
    fwrite("RIFF", 1, 4, fp);
    uint32_t riff_size = 0; fwrite(&riff_size, 4, 1, fp);
    fwrite("WAVEfmt ", 1, 8, fp);
    uint32_t fmt_size = 16; fwrite(&fmt_size, 4, 1, fp);
    uint16_t audio_fmt = 1, channels = 2, bps = 16;
    uint32_t byte_rate = rate * channels * bps / 8;
    uint16_t block_align = channels * bps / 8;
    fwrite(&audio_fmt, 2, 1, fp);
    fwrite(&channels, 2, 1, fp);
    fwrite(&rate, 4, 1, fp);
    fwrite(&byte_rate, 4, 1, fp);
    fwrite(&block_align, 2, 1, fp);
    fwrite(&bps, 2, 1, fp);
    fwrite("data", 1, 4, fp);
    uint32_t data_size_pos = (uint32_t)ftell(fp);
    fwrite(&data_bytes, 4, 1, fp);

    enum { CHUNK = 2048 };
    short buf[CHUNK * 2];
    int limit_ms = play_ms + (fade_ms > 0 ? fade_ms : 0);
    while (!gme_track_ended(emu) && gme_tell(emu) < limit_ms) {
        err = gme_play(emu, CHUNK * 2, buf);
        if (err) { fprintf(stderr, "spc_render: play: %s\n", err); break; }
        size_t n = fwrite(buf, 2, CHUNK * 2, fp);
        data_bytes += (uint32_t)(n * 2);
    }

    riff_size = 36 + data_bytes;
    fseek(fp, 4, SEEK_SET); fwrite(&riff_size, 4, 1, fp);
    fseek(fp, data_size_pos, SEEK_SET); fwrite(&data_bytes, 4, 1, fp);
    fclose(fp);
    gme_delete(emu);
    fprintf(stderr, "spc_render: wrote %s (%.1fs)\n", out, data_bytes / (double)(rate * 4));
    return 0;
}
