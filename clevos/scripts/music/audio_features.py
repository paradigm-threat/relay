"""Whole-track audio stats and filter words (beat, bass, vocals, energy, ambient_fit).

Signal features come from librosa over 30 s blocks of the full track; vocals/speech/drum
evidence comes from the AudioSet AST classifier on a 10 s chunk per block. Words are
derived from the stored stats only, so thresholds can be retuned without re-analysis.
"""
from __future__ import annotations

import math
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

import numpy as np

# Decoded stats (librosa / AST). Word-only retunes bump WORDS_VERSION instead.
SIGNAL_VERSION = 3
WORDS_VERSION = 4
# Loudness gain formula only (recomputed from stored lufs_i / true_peak_dbtp).
LOUDNESS_VERSION = 2
ANALYSIS_VERSION = SIGNAL_VERSION
# Match toward this integrated level. Prefer turning hot masters down; boosts are capped
# and never used without a measured true peak plus safety margin (clipping is worse than quiet).
TARGET_LUFS = -16.0
MAX_BOOST_DB = 3.0
# Leave true-peak headroom under digital full scale after gain (decoder / resample / crossfade).
PEAK_CEILING_DBTP = -3.0
PEAK_SAFETY_DB = 2.0
SR = 16000
BLOCK_S = 30
CHUNK_S = 10
# AST costs ~1 s of CPU per chunk: score one chunk every 4 blocks (2 min), at most 40 per track.
AST_EVERY_BLOCKS = 4
MAX_CHUNKS = 40
N_FFT = 1024
HOP = 256
BASS_HZ = 150
SILENT_DB = -60.0
# Beat periods considered for pulse clarity: 40-200 bpm.
MIN_BPM, MAX_BPM = 40.0, 200.0

AST_MODEL = "MIT/ast-finetuned-audioset-10-10-0.4593"
AST_GROUPS = {
    # Not "Percussion": AST fires it for marimba/vibraphone/glockenspiel, which are not a beat.
    "drums": ["Drum kit", "Drum machine", "Drum", "Snare drum", "Bass drum", "Drum and bass"],
    "bass": ["Bass guitar", "Electronic dance music", "Dance music", "Techno", "Hip hop music", "Drum and bass"],
    "vocals": ["Singing", "Male singing", "Female singing", "Synthetic singing", "Choir", "Rapping", "Vocal music"],
    "speech": ["Speech", "Narration, monologue", "Whispering", "Conversation",
               "Male speech, man speaking", "Female speech, woman speaking"],
    "ambient": ["Ambient music", "New-age music"],
}
# A chunk "has" the group when its best label in the group reaches this sigmoid score. AST scores
# secondary labels low: on the Ambient playlist the per-chunk 95th percentile is 0.01-0.03, while
# known vocals (Go Slowly 0.12, Codex 0.09) and drums (Mangrove Cove 0.22) sit well above.
AST_HIT = {"drums": 0.06, "bass": 0.05, "vocals": 0.05, "speech": 0.15, "ambient": 0.1}

# Word thresholds (tuned on the Ambient playlist).
STEADY_PULSE = 0.45  # block pulse clarity for a steady beat
STEADY_PERC = 0.20  # block percussive energy share for a steady beat
BEAT_NONE_STEADY, BEAT_NONE_DRUMS = 0.10, 0.15
BEAT_STEADY_STEADY, BEAT_STEADY_DRUMS = 0.25, 0.35
BEAT_DRIVING_STEADY, BEAT_DRIVING_BPM, BEAT_DRIVING_PERC = 0.50, 100.0, 0.25
BASS_NONE_LOW = 0.05
BASS_RHYTHMIC_PULSE, BASS_RHYTHMIC_LOW = 0.40, 0.12
BASS_HEAVY_LOW = 0.35
VOCALS_FRAC = 0.20
SPEECH_FRAC = 0.20
CALM_DB, HIGH_DB, HIGH_PERC = -22.0, -14.0, 0.15
LIGHT_BEAT_BPM = 100.0
BORDER_DRUMS, BORDER_STEADY, BORDER_VOCALS = 0.20, 0.10, 0.08
# Orchestral / battle cues often miss the drum-kit AudioSet labels and a metronomic pulse.
# Dense onsets together with a percussive share are still a beat (King Crab Battle).
BUSY_ONSET = 3.5
BUSY_PERC = 0.18

WORD_KEYS = ("beat", "bass", "vocals", "energy", "ambient_fit", "casual_fit")
TAG_PREFIX = "CT_"


# ---------------------------------------------------------------- decoding

def probe_duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=False,
    ).stdout.strip()
    try:
        return float(out)
    except ValueError:
        return 0.0


def iter_blocks(path: Path, block_s: int = BLOCK_S):
    """Yield mono float32 blocks at SR from ffmpeg, streaming so long tracks stay flat in memory."""
    proc = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-vn", "-ac", "1", "-ar", str(SR),
         "-f", "f32le", "-"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    )
    want = block_s * SR * 4
    try:
        while True:
            buf = proc.stdout.read(want)
            if not buf:
                break
            usable = len(buf) - len(buf) % 4
            yield np.frombuffer(buf[:usable], dtype=np.float32)
            if len(buf) < want:
                break
    finally:
        proc.stdout.close()
        proc.kill()
        proc.wait()


# ---------------------------------------------------------------- signal features

def _pulse(env: np.ndarray, fps: float) -> tuple[float, float]:
    """(clarity, bpm): normalized autocorrelation peak of an onset-like envelope within 40-200 bpm."""
    env = env - env.mean()
    if env.size < 4 or not np.any(env):
        return 0.0, 0.0
    ac = np.correlate(env, env, mode="full")[env.size - 1:]
    if ac[0] <= 0:
        return 0.0, 0.0
    ac = ac / ac[0]
    lo = max(1, int(math.floor(60.0 / MAX_BPM * fps)))
    hi = min(ac.size - 1, int(math.ceil(60.0 / MIN_BPM * fps)))
    if hi <= lo:
        return 0.0, 0.0
    lag = lo + int(np.argmax(ac[lo:hi + 1]))
    return float(max(ac[lag], 0.0)), 60.0 * fps / lag


def block_features(y: np.ndarray) -> dict | None:
    """Stats for one block, or None when it is silent or too short."""
    import librosa

    if y.size < SR * 2:
        return None
    power = float(np.mean(y.astype(np.float64) ** 2))
    loud_db = 10 * math.log10(power + 1e-12)
    if loud_db < SILENT_DB:
        return None
    fps = SR / HOP
    S = np.abs(librosa.stft(y, n_fft=N_FFT, hop_length=HOP))
    H, P = librosa.decompose.hpss(S)
    h2, p2 = float(np.sum(H ** 2)), float(np.sum(P ** 2))
    perc_ratio = p2 / (h2 + p2 + 1e-12)

    mel = librosa.feature.melspectrogram(S=P ** 2, sr=SR)
    env = librosa.onset.onset_strength(S=librosa.power_to_db(mel), sr=SR, hop_length=HOP)
    pulse, _ = _pulse(env, fps)
    tempo = float(librosa.feature.tempo(onset_envelope=env, sr=SR, hop_length=HOP)[0])
    onsets = librosa.onset.onset_detect(onset_envelope=env, sr=SR, hop_length=HOP, units="frames")
    onset_rate = len(onsets) / (y.size / SR)

    S2 = S ** 2
    freqs = librosa.fft_frequencies(sr=SR, n_fft=N_FFT)
    low = S2[freqs < BASS_HZ].sum(axis=0)
    total = S2.sum(axis=0)
    low_ratio = float(low.sum() / (total.sum() + 1e-12))
    low_flux = np.maximum(0.0, np.diff(np.log1p(low * 1e3)))
    bass_pulse, _ = _pulse(low_flux, fps)

    frame_db = 10 * np.log10(total / N_FFT + 1e-12)
    voiced = frame_db[frame_db > frame_db.max() - 60]
    dyn = float(np.percentile(voiced, 95) - np.percentile(voiced, 10)) if voiced.size else 0.0
    centroid = float(np.sum(freqs[:, None] * S2) / (np.sum(S2) + 1e-12))
    return {
        "loud_db": loud_db, "perc_ratio": perc_ratio, "pulse": pulse, "tempo": tempo,
        "onset_rate": onset_rate, "low_ratio": low_ratio, "bass_pulse": bass_pulse,
        "dyn_db": dyn, "centroid": centroid,
    }


def aggregate_blocks(blocks: list[dict]) -> dict:
    """Per-track medians/p90 plus the share of blocks that carry a steady beat."""
    if not blocks:
        return {"blocks": 0}
    out: dict = {"blocks": len(blocks)}
    for key in ("loud_db", "perc_ratio", "pulse", "onset_rate", "low_ratio", "bass_pulse", "dyn_db", "centroid"):
        vals = np.array([b[key] for b in blocks], dtype=np.float64)
        out[f"{key}_p50"] = round(float(np.median(vals)), 4)
        out[f"{key}_p90"] = round(float(np.percentile(vals, 90)), 4)
    steady = [b for b in blocks if b["pulse"] >= STEADY_PULSE and b["perc_ratio"] >= STEADY_PERC]
    out["steady_frac"] = round(len(steady) / len(blocks), 4)
    tempos = [b["tempo"] for b in (steady or blocks)]
    out["tempo"] = round(float(np.median(tempos)), 1)
    return out


# ---------------------------------------------------------------- AudioSet

@dataclass
class AstScorer:
    model: object
    extractor: object
    group_idx: dict[str, list[int]]
    labels: list[str]

    @classmethod
    def load(cls, threads: int = 8) -> "AstScorer":
        import torch
        from transformers import ASTFeatureExtractor, ASTForAudioClassification

        torch.set_num_threads(threads)
        extractor = ASTFeatureExtractor.from_pretrained(AST_MODEL)
        model = ASTForAudioClassification.from_pretrained(AST_MODEL).eval()
        labels = [model.config.id2label[i] for i in range(len(model.config.id2label))]
        index = {name: i for i, name in enumerate(labels)}
        group_idx = {g: [index[n] for n in names if n in index] for g, names in AST_GROUPS.items()}
        return cls(model, extractor, group_idx, labels)

    def score(self, chunks: list[np.ndarray]) -> np.ndarray:
        """Sigmoid scores, shape (len(chunks), n_labels)."""
        import torch

        if not chunks:
            return np.zeros((0, len(self.labels)), dtype=np.float32)
        rows = []
        for i in range(0, len(chunks), 8):
            feats = self.extractor(chunks[i:i + 8], sampling_rate=SR, return_tensors="pt")
            with torch.no_grad():
                rows.append(torch.sigmoid(self.model(**feats).logits).numpy())
        return np.concatenate(rows)


def aggregate_ast(scores: np.ndarray, group_idx: dict[str, list[int]], labels: list[str]) -> dict:
    """Per group: the best label score of every chunk (so AST_HIT can be retuned later) plus mean/max."""
    out: dict = {"chunks": int(scores.shape[0])}
    if not scores.shape[0]:
        return out
    for group, idx in group_idx.items():
        best = scores[:, idx].max(axis=1)
        out[group] = {
            "mean": round(float(best.mean()), 4),
            "max": round(float(best.max()), 4),
            "best": [round(float(v), 3) for v in best],
        }
    means = scores.mean(axis=0)
    top = np.argsort(-means)[:6]
    out["top"] = [[labels[i], round(float(means[i]), 3)] for i in top]
    return out


def chunk_stride(duration_s: float) -> int:
    """Score one chunk every `stride` blocks so a track never exceeds MAX_CHUNKS."""
    n_blocks = max(1, math.ceil(duration_s / BLOCK_S))
    short = max(1, min(AST_EVERY_BLOCKS, n_blocks // 2))
    return max(short, math.ceil(n_blocks / MAX_CHUNKS))


def analyze_file(path: Path, scorer: AstScorer | None) -> dict:
    duration = probe_duration(path)
    stride = chunk_stride(duration)
    blocks: list[dict] = []
    chunks: list[np.ndarray] = []
    for i, y in enumerate(iter_blocks(path)):
        feats = block_features(y)
        if feats is None:
            continue
        blocks.append(feats)
        if scorer is not None and i % stride == 0:
            chunks.append(np.ascontiguousarray(y[: CHUNK_S * SR]))
    stats = aggregate_blocks(blocks)
    ast = aggregate_ast(scorer.score(chunks), scorer.group_idx, scorer.labels) if scorer else {"chunks": 0}
    return {"duration_s": round(duration, 1), "stats": stats, "ast": ast}


# ---------------------------------------------------------------- pace and softness

# Stricter ambient rule: a track already "fit" must also be unhurried and soft. Kept apart from
# derive_words so existing ambient_fit words do not change.
PACE_VERSION = 1
PACE_HOP = 160  # 10 ms
PACE_WINDOW_S = 4.0
NOTE_RISE_DB = 0.3  # band-average rise over the local mean; best match to exact SPC/NSF note logs
NOTE_GAP_S = 0.05
HIT_BANDS = 0.35  # share of bands that must rise together for a drum-like hit
HIT_PUNCH_DB = 3.0


def note_onsets(y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(times_s, attack_db) of note starts in one block, independent of its playback level.

    block_features' onset_rate scales its threshold to the loudest attack of the block, so ripples in
    a soft pad count as notes. This threshold is fixed in dB. Rises are taken against the neighbouring
    bands 30 ms earlier so vibrato is not a new note.
    """
    import librosa
    from scipy.ndimage import maximum_filter1d, uniform_filter1d

    if y.size < SR or float(np.mean(y.astype(np.float64) ** 2)) < 10 ** (SILENT_DB / 10):
        return np.zeros(0), np.zeros(0)
    S = np.abs(librosa.stft(y, n_fft=N_FFT, hop_length=PACE_HOP)) ** 2
    M = librosa.feature.melspectrogram(S=S, sr=SR, n_mels=96, fmin=40, fmax=SR / 2)
    M = librosa.power_to_db(M, ref=np.max, top_db=50)
    lag = 3
    rise = np.maximum(0.0, M[:, lag:] - maximum_filter1d(M, 3, axis=0)[:, :-lag])
    rise = np.pad(rise, ((0, 0), (lag, 0)))
    env = rise.mean(axis=0)
    peaks = np.flatnonzero((env == maximum_filter1d(env, 7)) & (env >= uniform_filter1d(env, 31) + NOTE_RISE_DB))
    keep: list[int] = []
    for i in peaks:
        if not keep or (i - keep[-1]) * PACE_HOP / SR >= NOTE_GAP_S:
            keep.append(int(i))
    idx = np.array(keep, dtype=int)
    attack = np.sort(rise, axis=0)[-12:].mean(axis=0)[idx]
    return idx * PACE_HOP / SR, attack


def drum_hits(y: np.ndarray) -> list[tuple[float, float, float]]:
    """(time_s, punch_db, kick_db) of broadband hits in one block.

    punch_db is the jump over the music just before the hit; kick_db the low end (<150 Hz) it adds,
    relative to that music. Plucked notes can register here too, so drums are judged together with
    the percussive energy share, never from hits alone.
    """
    import librosa
    from scipy.ndimage import maximum_filter1d

    if y.size < SR:
        return []
    S = np.abs(librosa.stft(y, n_fft=512, hop_length=PACE_HOP)) ** 2
    M = librosa.feature.melspectrogram(S=S, sr=SR, n_mels=48, fmin=40, fmax=SR / 2)
    M = librosa.power_to_db(M, ref=np.max, top_db=60)
    lag = 3
    rise = np.pad(np.maximum(0.0, M[:, lag:] - maximum_filter1d(M, 3, axis=0)[:, :-lag]), ((0, 0), (lag, 0)))
    wide = (rise > 4.0).mean(axis=0)
    total = S.sum(axis=0)
    low = S[librosa.fft_frequencies(sr=SR, n_fft=512) < BASS_HZ].sum(axis=0)
    hits: list[tuple[float, float, float]] = []
    last = -99
    for i in np.flatnonzero((wide == maximum_filter1d(wide, 9)) & (wide >= HIT_BANDS)):
        if i - last < 8 or i < 8 or i + 6 >= total.size:
            continue
        last = i
        before = float(total[i - 7:i - 2].mean()) + 1e-9
        kick = max(float(low[i - 1:i + 6].max() - low[i - 7:i - 2].mean()), 1e-9)
        hits.append((i * PACE_HOP / SR, 10 * math.log10((float(total[i - 1:i + 5].max()) + 1e-9) / before),
                     10 * math.log10(kick / before)))
    return hits


def hit_stats(hits, duration_s: float) -> dict:
    """hit_rate (hits that jump 3 dB or more, per second), hit_cover (share of 4 s windows with two or more), kick_db."""
    hard = np.array([h for h in hits if h[1] >= HIT_PUNCH_DB], dtype=np.float64).reshape(-1, 3)
    if duration_s <= 0 or not len(hard):
        return {"hit_rate": 0.0, "hit_cover": 0.0, "kick_db": -99.0}
    starts = np.arange(0.0, max(duration_s - PACE_WINDOW_S, 0.1), 1.0)
    counts = np.searchsorted(hard[:, 0], starts + PACE_WINDOW_S) - np.searchsorted(hard[:, 0], starts)
    return {"hit_rate": round(len(hard) / duration_s, 2), "hit_cover": round(float((counts >= 2).mean()), 3),
            "kick_db": round(float(np.percentile(hard[:, 2], 75)), 1)}


def pace_stats(times, duration_s: float) -> dict:
    """Note density from start times: whole-track rate plus sustained busy passages.

    note_rate is notes/s overall, note_rate_busy the 90th percentile of 4 s windows, and fast_run_s
    the longest stretch of notes spaced under 0.17 s apart (six or more a second).
    """
    times = np.sort(np.asarray(times, dtype=np.float64))
    if duration_s <= 0 or times.size == 0:
        return {"note_rate": 0.0, "note_rate_busy": 0.0, "fast_run_s": 0.0}
    starts = np.arange(0.0, max(duration_s - PACE_WINDOW_S, 0.0) + 0.5, 0.5)
    counts = np.searchsorted(times, starts + PACE_WINDOW_S) - np.searchsorted(times, starts)
    window = min(PACE_WINDOW_S, duration_s)
    best, begin = 0.0, times[0]
    for prev, cur in zip(times, times[1:]):
        if cur - prev > 0.17:
            begin = cur
        best = max(best, cur - begin)
    return {
        "note_rate": round(times.size / duration_s, 2),
        "note_rate_busy": round(float(np.percentile(counts, 90)) / window, 2),
        "fast_run_s": round(float(best), 2),
    }


def soft_features(path: Path) -> dict:
    """Audio note starts, attack sharpness, brightness, level swings and drum-like hits of a whole track."""
    times: list[float] = []
    attacks: list[float] = []
    levels: list[np.ndarray] = []
    hits: list[tuple[float, float, float]] = []
    low = high = 0.0
    total_s = 0.0
    for y in iter_blocks(path):
        t, a = note_onsets(y)
        hits += [(h[0] + total_s, h[1], h[2]) for h in drum_hits(y)]
        times += (t + total_s).tolist()
        attacks += a.tolist()
        total_s += y.size / SR
        spec = np.abs(np.fft.rfft(y.astype(np.float64))) ** 2
        cut = int(2000 * y.size / SR)
        low, high = low + float(spec[:cut].sum()), high + float(spec[cut:].sum())
        n = int(0.4 * SR)
        frames = y[: y.size // n * n].reshape(-1, n).astype(np.float64)
        levels.append(10 * np.log10((frames ** 2).mean(axis=1) + 1e-12))
    level = np.concatenate(levels) if levels else np.zeros(0)
    level = level[level > SILENT_DB]
    return {
        "audio_notes": [round(t, 2) for t in times],
        "heard_s": round(total_s, 1),
        "attack_db": round(float(np.percentile(attacks, 75)), 2) if attacks else 0.0,
        "bright": round(high / (low + high + 1e-12), 4),
        "surge_db": round(float(np.percentile(level, 95) - np.median(level)), 2) if level.size else 0.0,
        **hit_stats(hits, total_s),
    }


# Stricter ambient limits, set from named calm and busy SPC/NSF songs (see test_ambient_pace.py).
PACE_MAX_BUSY, PACE_MAX_RUN_S = 6.25, 8.0
DRUM_COVER = 0.5
DRUM_PERC = 0.09  # percussive energy share of clearly drum-led songs
DRUM_KICK_PERC, DRUM_KICK_DB, DRUM_KICK_RATE = 0.07, 9.0, 1.0  # quieter drums with a heavy low end
# Of 105 SPC songs with "battle" in the title 5% scored ambient, against 32% of all songs. Death, war,
# demon, escape, castle and last were about average, so they are not here; final and stage scored low
# but do not name action.
ACTION_TITLE = re.compile(
    r"\b(?:battles?|(?:mini|mid)?-?boss(?:es)?|fights?|fighting|fighters?|attacks?|assault|enemy|enemies|confrontation|"
    r"showdown|decisive|fierce|gauntlet|chase|pursuit|invasion|hurry|danger(?:ous)?|versus|vs|fanfare|victory|victorious)\b",
    re.I,
)
# "Room Before Boss" or "After the Battle" names the quiet around the action.
ACTION_AROUND = re.compile(r"\b(?:before|after|until)\s+(?:the\s+|a\s+)?(?:\w+\s+)?$", re.I)


def action_title(title: str) -> str:
    """The action word that rules a title out, or an empty string."""
    for match in ACTION_TITLE.finditer(title or ""):
        if not ACTION_AROUND.search(title[: match.start()]):
            return match.group(0).lower()
    return ""


def soft_ambient(pace: dict, perc_ratio: float, title: str = "") -> tuple[bool, list[str]]:
    """(keep, reasons to drop) for a song that already scores ambient_fit=fit.

    pace holds the pace_stats and hit_stats fields; perc_ratio is stats.perc_ratio_p50.
    """
    reasons: list[str] = []
    if pace["note_rate_busy"] > PACE_MAX_BUSY:
        reasons.append(f"rapid notes (~{pace['note_rate_busy']:.1f}/s in busy passages)")
    elif pace["fast_run_s"] > PACE_MAX_RUN_S:
        reasons.append(f"unbroken fast run of {pace['fast_run_s']:.0f} s")
    if pace["hit_cover"] >= DRUM_COVER and (
        perc_ratio >= DRUM_PERC
        or (perc_ratio >= DRUM_KICK_PERC and pace["kick_db"] >= DRUM_KICK_DB and pace["hit_rate"] >= DRUM_KICK_RATE)
    ):
        reasons.append(f"prominent drums (percussion {perc_ratio:.0%}, in {pace['hit_cover']:.0%} of the song)")
    word = action_title(title)
    if word:
        reasons.append(f"action title ({word})")
    return not reasons, reasons


# ---------------------------------------------------------------- words

def _frac(ast: dict, group: str) -> float:
    """Share of scored chunks where the group reaches AST_HIT."""
    g = ast.get(group) or {}
    if "best" in g:
        best = g["best"]
        return sum(v >= AST_HIT[group] for v in best) / len(best) if best else 0.0
    return float(g.get("frac", 0.0))


def derive_words(stats: dict, ast: dict) -> dict:
    """beat/bass/vocals/energy/ambient_fit plus a short human reason, from stored stats only."""
    if not stats.get("blocks"):
        return {"beat": "none", "bass": "none", "vocals": "instrumental", "energy": "calm",
                "ambient_fit": "borderline", "reason": "silent or unreadable",
                "casual_fit": "fit", "casual_confidence": "", "casual_reason": "silent or unreadable"}
    steady = stats.get("steady_frac", 0.0)
    tempo = stats.get("tempo", 0.0)
    perc = stats.get("perc_ratio_p50", 0.0)
    onset = stats.get("onset_rate_p50", 0.0)
    drums = _frac(ast, "drums")
    busy = onset >= BUSY_ONSET and perc >= BUSY_PERC

    if steady < BEAT_NONE_STEADY and drums < BEAT_NONE_DRUMS and not busy:
        beat = "none"
    elif steady >= BEAT_DRIVING_STEADY and tempo >= BEAT_DRIVING_BPM and perc >= BEAT_DRIVING_PERC:
        beat = "driving"
    elif steady >= BEAT_STEADY_STEADY or drums >= BEAT_STEADY_DRUMS or busy:
        beat = "steady"
    else:
        beat = "light"

    low = stats.get("low_ratio_p50", 0.0)
    bpulse = stats.get("bass_pulse_p50", 0.0)
    if low < BASS_NONE_LOW:
        bass = "none"
    elif (bpulse >= BASS_RHYTHMIC_PULSE and low >= BASS_RHYTHMIC_LOW) or (
        _frac(ast, "bass") >= 0.5 and beat in ("steady", "driving")
    ):
        bass = "rhythmic"
    elif low >= BASS_HEAVY_LOW:
        bass = "heavy"
    else:
        bass = "soft"

    sing, speech = _frac(ast, "vocals"), _frac(ast, "speech")
    if speech >= SPEECH_FRAC and speech >= sing:
        vocals = "speech"
    elif sing >= VOCALS_FRAC:
        vocals = "vocal"
    else:
        vocals = "instrumental"

    # Loud mastering alone is not energy (drones are often mastered hot): it takes loudness plus pulse.
    loud = stats.get("loud_db_p50", -99.0)
    pulsing = stats.get("pulse_p50", 0.0) >= STEADY_PULSE and perc >= HIGH_PERC
    if beat == "driving" or (loud > HIGH_DB and pulsing):
        energy = "high"
    elif beat in ("none", "light") and (loud < CALM_DB or not pulsing):
        energy = "calm"
    else:
        energy = "moderate"

    unfit: list[str] = []
    border: list[str] = []
    if beat in ("steady", "driving"):
        if busy and steady < BEAT_STEADY_STEADY and drums < BEAT_STEADY_DRUMS:
            unfit.append(f"busy attacks (~{onset:.0f}/s, percussion {perc:.0%})")
        else:
            unfit.append(f"{beat} beat ~{tempo:.0f} bpm in {max(steady, drums):.0%} of track")
    elif beat == "light":
        if tempo >= LIGHT_BEAT_BPM and steady >= BORDER_STEADY:
            border.append(f"light beat ~{tempo:.0f} bpm")
        elif drums >= BORDER_DRUMS or steady >= BORDER_STEADY:
            border.append(f"some percussion ({max(steady, drums):.0%} of track)")
    # A sustained heavy drone is ambient; a pulsing bass line is only a problem on its own if it pulses.
    if bass == "rhythmic":
        (unfit if beat in ("steady", "driving") else border).append("rhythmic bass")
    if vocals == "vocal":
        unfit.append(f"vocals in {sing:.0%} of track")
    elif vocals == "speech":
        unfit.append(f"speech in {speech:.0%} of track")
    elif sing >= BORDER_VOCALS:
        border.append(f"some vocals ({sing:.0%})")
    if energy == "high":
        border.append("high energy")
    fit = "unfit" if unfit else "borderline" if border else "fit"
    words = {"beat": beat, "bass": bass, "vocals": vocals, "energy": energy,
             "ambient_fit": fit, "reason": "; ".join(unfit + border)}
    words.update(casual_fit(words, stats, ast))
    return words


def casual_fit(words: dict, stats: dict, ast: dict) -> dict:
    """too_ambient when a track is calm background music: no beat (or light and slow), calm,
    instrumental, no pulsing bass. Such tracks sit better in the Ambient slot than in Casual."""
    beat, tempo = words["beat"], stats.get("tempo", 0.0)
    slow_light = beat == "light" and tempo < LIGHT_BEAT_BPM
    if not (
        (beat == "none" or slow_light)
        and words["energy"] == "calm"
        and words["vocals"] == "instrumental"
        and words["bass"] != "rhythmic"
    ):
        return {"casual_fit": "fit", "casual_confidence": "", "casual_reason": ""}
    parts = ["no beat" if beat == "none" else f"only light, slow percussion (~{tempo:.0f} bpm)",
             "calm", "instrumental"]
    amb = _frac(ast, "ambient")
    if amb:
        parts.append(f"sounds ambient/new-age in {amb:.0%} of track")
    high = (beat == "none" and words["ambient_fit"] == "fit"
            and stats.get("loud_db_p50", 0.0) < CALM_DB and _frac(ast, "vocals") < BORDER_VOCALS)
    return {"casual_fit": "too_ambient", "casual_confidence": "high" if high else "medium",
            "casual_reason": ", ".join(parts)}


def misfit_score(rec: dict) -> float:
    """Sort key for the review report: higher is further from ambient."""
    st, ast = rec.get("stats") or {}, rec.get("ast") or {}
    return (
        2 * max(st.get("steady_frac", 0.0), _frac(ast, "drums"))
        + 2 * max(_frac(ast, "vocals"), _frac(ast, "speech"))
        + st.get("bass_pulse_p50", 0.0) * (st.get("low_ratio_p50", 0.0) >= BASS_RHYTHMIC_LOW)
        + max(0.0, st.get("loud_db_p50", -40.0) + 22) / 10
    )


# ---------------------------------------------------------------- file tags

def write_tags(path: Path, words: dict) -> bool:
    """Set CT_* custom tags, keeping every existing tag. False when the format has no tag support."""
    import mutagen
    from mutagen.id3 import ID3, TXXX
    from mutagen.mp3 import MP3
    from mutagen.mp4 import MP4, MP4FreeForm

    f = mutagen.File(str(path))
    if f is None:
        return False
    values = {TAG_PREFIX + k.upper(): str(words[k]) for k in WORD_KEYS if words.get(k)}
    if isinstance(f, MP4):
        if f.tags is None:
            f.add_tags()
        for key, val in values.items():
            f.tags[f"----:chat.clevertree:{key}"] = [MP4FreeForm(val.encode("utf-8"))]
    elif isinstance(f, MP3) or isinstance(f.tags, ID3):
        if f.tags is None:
            f.add_tags()
        for key, val in values.items():
            f.tags.add(TXXX(encoding=3, desc=key, text=[val]))
    else:
        if f.tags is None:
            try:
                f.add_tags()
            except Exception:
                return False
        try:
            for key, val in values.items():
                f.tags[key] = [val]
        except (TypeError, KeyError, ValueError):
            return False
    f.save()
    return True


def read_tags(path: Path) -> dict:
    import mutagen
    from mutagen.mp4 import MP4

    f = mutagen.File(str(path))
    out: dict = {}
    if f is None or f.tags is None:
        return out
    for k in WORD_KEYS:
        key = TAG_PREFIX + k.upper()
        if isinstance(f, MP4):
            v = f.tags.get(f"----:chat.clevertree:{key}")
            if v:
                out[k] = bytes(v[0]).decode("utf-8")
        elif f"TXXX:{key}" in f.tags:
            out[k] = str(f.tags[f"TXXX:{key}"].text[0])
        elif key in f.tags:
            v = f.tags[key]
            out[k] = v[0] if isinstance(v, list) else str(v)
    return out


# ---------------------------------------------------------------- idle gate

NIGHT_START, NIGHT_END = 1, 7
IDLE_MIN_MS = 10 * 60 * 1000
MAX_LOAD1 = 6.0


def gate_open(hour: int, idle_ms: int | None, load1: float, hd_mounted: bool) -> tuple[bool, str]:
    """Run at night (01-07) or after 10 min of desktop idle, never under heavy load or without the HD."""
    if not hd_mounted:
        return False, "HD not mounted"
    if load1 >= MAX_LOAD1:
        return False, f"load {load1:.1f}"
    if NIGHT_START <= hour < NIGHT_END:
        return True, "night window"
    if idle_ms is not None and idle_ms >= IDLE_MIN_MS:
        return True, f"idle {idle_ms // 60000} min"
    return False, "user active" if idle_ms is not None else "idle time unknown"


def loudness_gain_db(lufs_i: float | None, true_peak_dbtp: float | None) -> float:
    """Safe playback gain toward TARGET_LUFS.

    Cuts are unlimited (hot masters come down). Boosts are optional and conservative:
    never without a measured true peak, never past MAX_BOOST_DB, and never past the
    headroom under PEAK_CEILING_DBTP minus PEAK_SAFETY_DB. Missing loudness → 0 dB.
    """
    if lufs_i is None:
        return 0.0
    gain = TARGET_LUFS - float(lufs_i)
    if gain <= 0:
        return round(gain, 2)
    # Quiet track: only boost when peak headroom is known and comfortable.
    if true_peak_dbtp is None:
        return 0.0
    headroom = PEAK_CEILING_DBTP - float(true_peak_dbtp) - PEAK_SAFETY_DB
    if headroom <= 0:
        return 0.0
    return round(min(gain, MAX_BOOST_DB, headroom), 2)


def apply_loudness_fields(rec: dict) -> bool:
    """Recompute loudness_gain_db from stored lufs/peak. True when the row changed."""
    if rec.get("lufs_i") is None:
        return False
    gain = loudness_gain_db(rec.get("lufs_i"), rec.get("true_peak_dbtp"))
    changed = rec.get("loudness_gain_db") != gain or rec.get("loudness_v") != LOUDNESS_VERSION
    if changed:
        rec["loudness_gain_db"] = gain
        rec["loudness_v"] = LOUDNESS_VERSION
    return changed


def parse_ebur128(stderr: str) -> tuple[float | None, float | None]:
    """Integrated LUFS and true-peak dBTP from ffmpeg's ebur128 summary."""
    lufs = peak = None
    summary = False
    for line in stderr.splitlines():
        if "Summary:" in line:
            summary = True
            continue
        if not summary:
            continue
        s = line.strip()
        if s.startswith("I:"):
            try:
                lufs = float(s.split()[1])
            except (IndexError, ValueError):
                pass
        elif s.startswith("Peak:"):
            try:
                peak = float(s.split()[1])
            except (IndexError, ValueError):
                pass
    return lufs, peak


def measure_loudness(path: Path | str) -> dict:
    """ffmpeg ebur128 integrated loudness. Empty dict when ffmpeg cannot read the file."""
    proc = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True, text=True, errors="replace", check=False,
    )
    lufs, peak = parse_ebur128(proc.stderr or "")
    if lufs is None:
        return {}
    return {
        "lufs_i": round(lufs, 2),
        "true_peak_dbtp": None if peak is None else round(peak, 2),
        "loudness_gain_db": loudness_gain_db(lufs, peak),
    }


def desktop_idle_ms() -> int | None:
    try:
        out = subprocess.run(
            ["gdbus", "call", "--session", "--dest", "org.gnome.Mutter.IdleMonitor",
             "--object-path", "/org/gnome/Mutter/IdleMonitor/Core",
             "--method", "org.gnome.Mutter.IdleMonitor.GetIdletime"],
            capture_output=True, text=True, timeout=10, check=False,
        ).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    digits = "".join(ch for ch in out.split("uint64", 1)[-1] if ch.isdigit())
    return int(digits) if digits else None
