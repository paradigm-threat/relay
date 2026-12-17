/* Render SPC/NSF/etc via libgme: intro + N loops, then fade. */
#include <gme/gme.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

static void die(const char *m) { fprintf(stderr, "spc_render: %s\n", m); exit(1); }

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
    if (force_ms > 0) {
        play_ms = force_ms;
    } else if (info->length > 0 && info->loop_length <= 0) {
        /* non-looping: play tagged length */
        play_ms = info->length;
    } else if (info->intro_length >= 0 || info->loop_length > 0) {
        int intro = info->intro_length > 0 ? info->intro_length : 0;
        int loop = info->loop_length > 0 ? info->loop_length : 0;
        if (loop > 0)
            play_ms = intro + loop * (loops > 0 ? loops : 1);
        else if (info->length > 0)
            play_ms = info->length;
        else
            play_ms = default_ms;
    } else if (info->length > 0) {
        play_ms = info->length;
    } else {
        play_ms = default_ms;
    }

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

    /* Fade begins at play_ms; track ends after fade_ms more. */
    gme_set_fade_msecs(emu, play_ms, fade_ms);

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
    while (!gme_track_ended(emu)) {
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
