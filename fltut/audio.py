"""Audio sources for the tutorial: FL stem exports when available, otherwise
re-rendered from the project (samples, audio clips) with a synth placeholder
for VST channels that have no stem."""
from __future__ import annotations

import difflib
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import wave
from dataclasses import dataclass, field

import numpy as np

from .flp import Project

SR = 48000
AUDIO_EXT = (".wav", ".mp3", ".flac", ".ogg", ".aif", ".aiff", ".m4a")


def ffmpeg_bin() -> str:
    for c in (shutil.which("ffmpeg"), "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"):
        if c and os.path.exists(c):
            return c
    raise RuntimeError("ffmpeg not found. Install it with: brew install ffmpeg")


_cache: dict = {}
_scales: dict = {}     # sample key / (project, channel) -> stretched length / recorded length


def load_audio(path: str) -> np.ndarray:
    """Decode any audio file to float32 stereo (n, 2) at SR."""
    if path in _cache:
        return _cache[path]
    cmd = [ffmpeg_bin(), "-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    a = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()
    _cache[path] = a
    return a


def _atempo_chain(r: float) -> list[str]:
    out = []
    while r > 2.0:
        out.append("atempo=2.0")
        r /= 2.0
    while r < 0.5:
        out.append("atempo=0.5")
        r /= 0.5
    out.append(f"atempo={r:.6f}")
    return out


def stretch_audio(a: np.ndarray, speed: float = 1.0, cents: float = 0.0, keep_pitch: bool = True) -> np.ndarray:
    """speed > 1 plays faster. keep_pitch: time-stretch (FL élastique modes) + independent pitch
    shift by `cents`; otherwise resample (speed and pitch move together, FL 'Resample')."""
    p = 2 ** (cents / 1200.0)
    if keep_pitch:
        flt = ([f"asetrate={SR * p:.3f}", f"aresample={SR}"] if cents else []) + _atempo_chain(speed / p)
    else:
        flt = [f"asetrate={SR * speed * p:.3f}", f"aresample={SR}"]
    if abs(speed - 1) < 1e-4 and not cents:
        return a
    cmd = [ffmpeg_bin(), "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
           "-af", ",".join(flt), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"]
    raw = subprocess.run(cmd, input=np.ascontiguousarray(a, np.float32).tobytes(),
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def channel_sample(proj: Project, ch) -> np.ndarray | None:
    """The channel's sample as FL plays it: time-stretched to its beat length at the project tempo
    and pitch-shifted by the channel's stretch pitch knob."""
    path = find_sample(ch.sample_path, os.path.dirname(proj.path)) if ch and ch.sample_path else None
    if not path:
        return None
    key = (path, round(proj.tempo, 4), round(ch.stretch_beats, 4), ch.stretch_cents, ch.stretch_mode)
    if key not in _cache:
        a = load_audio(path)
        speed = 1.0
        if ch.stretch_beats > 0 and len(a):
            speed = (len(a) / SR) / (ch.stretch_beats * 60.0 / proj.tempo)
        if not (0.05 < speed < 20):
            speed = 1.0
        out = stretch_audio(a, speed, ch.stretch_cents, keep_pitch=ch.stretch_mode != 0)
        _cache[key] = out
        _scales[key] = len(out) / len(a) if len(a) else 1.0
    _scales[(proj.path, ch.index)] = _scales.get(key, 1.0)
    return _cache[key]


def clip_start(proj: Project, clip) -> float:
    """Seconds into channel_sample()'s sound where an audio clip starts playing. FL keeps the clip's
    start offset in ms of the sample as recorded, before the channel's time stretch, so it stretches
    with it (a 144 bpm sample played at 150 starts 144/150 as far in)."""
    off = clip.start_off
    if math.isnan(off) or off <= 0:
        return 0.0
    return off / 1000 * _scales.get((proj.path, clip.ref), 1.0)


def write_wav(path: str, a: np.ndarray) -> None:
    a = np.clip(a, -1, 1)
    pcm = (a * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def find_sample(path: str, project_dir: str) -> str | None:
    if path and os.path.exists(path):
        return path
    if not path:
        return None
    base = os.path.basename(path.replace("\\", "/"))
    for root in (project_dir, os.path.dirname(project_dir)):
        for dirpath, _dirs, files in os.walk(root):
            if base in files:
                return os.path.join(dirpath, base)
            if dirpath.count(os.sep) - root.count(os.sep) > 3:
                _dirs[:] = []
    return None


# --------------------------------------------------------------------------
@dataclass
class Sources:
    """Per-channel full-song audio (aligned to song start) + full mix."""
    project: Project
    channel_audio: dict[int, np.ndarray] = field(default_factory=dict)
    channel_origin: dict[int, str] = field(default_factory=dict)   # stem | sample | synth | missing
    mix: np.ndarray | None = None
    mix_origin: str = ""
    warnings: list[str] = field(default_factory=list)
    master_fx: dict | None = None          # the master chain, fitted from the exported master (fit_master)

    def length(self) -> int:
        return int(math.ceil(self.project.ticks_to_sec(self.project.song_ticks) * SR)) + SR * 2

    def solo(self, channels: list[int]) -> np.ndarray:
        out = np.zeros((self.length(), 2), np.float32)
        seen = set()
        for c in channels:
            a = self.channel_audio.get(c)
            if a is None or id(a) in seen:            # (sounds sharing one insert's stem: it plays once)
                continue
            seen.add(id(a))
            n = min(len(a), len(out))
            out[:n] += a[:n]
        return out


def _place(out: np.ndarray, snd: np.ndarray, at: int, gain: float = 1.0, max_len: int | None = None) -> None:
    if at >= len(out) or len(snd) == 0:
        return
    if at < 0:
        snd = snd[-at:]
        at = 0
    n = min(len(snd), len(out) - at)
    if max_len is not None and max_len < n:
        n = max(1, max_len)
        seg = snd[:n].copy()
        f = min(n, int(0.006 * SR))
        seg[n - f:] *= np.linspace(1, 0, f, dtype=np.float32)[:, None]
        out[at:at + n] += seg * gain
        return
    out[at:at + n] += snd[:n] * gain


def _pitch(snd: np.ndarray, semitones: float) -> np.ndarray:
    if abs(semitones) < 1e-3:
        return snd
    ratio = 2 ** (semitones / 12.0)
    n = int(len(snd) / ratio)
    if n < 2:
        return snd[:1]
    x = np.arange(n) * ratio
    i = np.arange(len(snd))
    return np.stack([np.interp(x, i, snd[:, 0]), np.interp(x, i, snd[:, 1])], 1).astype(np.float32)


def _note_events(proj: Project, channel: int):
    """(start_sample, length_samples, key, vel) for every note of `channel` in the arrangement."""
    ev = []
    for clip in proj.clips:
        if clip.kind != "pattern" or clip.muted:
            continue
        pat = proj.patterns.get(clip.ref)
        if not pat:
            continue
        off = 0 if math.isnan(clip.start_off) or clip.start_off < 0 else clip.start_off
        loop_len = pat.length_ticks() or clip.length
        # FL loops a pattern clip that is longer than the pattern itself.
        bar = proj.ticks_per_bar
        loop_len = int(math.ceil(loop_len / bar) * bar) if loop_len else clip.length
        rep = 0
        while rep * loop_len < clip.length + off:
            for n in pat.notes:
                if n.channel != channel:
                    continue
                t = n.pos + rep * loop_len - off
                if t < 0 or t >= clip.length:
                    continue
                start = proj.ticks_to_sec(clip.pos + t)
                length = proj.ticks_to_sec(min(n.length, clip.length - t)) if n.length else 0.0
                ev.append((int(start * SR), int(length * SR), n.key, n.vel))
            rep += 1
            if loop_len <= 0:
                break
    ev.sort()
    return ev


def render_sampler(proj: Project, ch_index: int, sample: np.ndarray, length: int) -> np.ndarray:
    ch = proj.channels[ch_index]
    out = np.zeros((length, 2), np.float32)
    events = _note_events(proj, ch_index)
    pitched: dict[int, np.ndarray] = {}
    for k, (at, _ln, key, vel) in enumerate(events):
        if key not in pitched:
            pitched[key] = _pitch(sample, key - ch.root_note)
        nxt = events[k + 1][0] if k + 1 < len(events) else None
        cut = (nxt - at) if nxt is not None and nxt > at else None   # mono "cut itself" behaviour
        _place(out, pitched[key], at, gain=min(vel, 128) / 100.0, max_len=cut)
    return out


def render_audio_clip(proj: Project, ch_index: int, sample: np.ndarray, length: int) -> np.ndarray:
    out = np.zeros((length, 2), np.float32)
    for clip in proj.clips:
        if clip.kind != "channel" or clip.ref != ch_index or clip.muted:
            continue
        s0 = int(clip_start(proj, clip) * SR)
        dur = int(proj.ticks_to_sec(clip.length) * SR)
        seg = sample[s0:s0 + dur]
        _place(out, seg, int(proj.ticks_to_sec(clip.pos) * SR))
    return out


def render_synth(proj: Project, ch_index: int, length: int) -> np.ndarray:
    """Soft saw-ish placeholder so VST channels without a stem are still audible."""
    out = np.zeros((length, 2), np.float32)
    for at, ln, key, vel in _note_events(proj, ch_index):
        ln = ln or int(0.25 * SR)
        rel = int(0.12 * SR)
        n = ln + rel
        idx = np.arange(n)
        t = idx / SR
        f = 440.0 * 2 ** ((key - 69) / 12.0)            # FL key 60 (C5) == MIDI 60 == middle C
        w = sum((1.0 / h) * np.sin(2 * np.pi * f * h * t) for h in range(1, 7))
        env = np.minimum(1.0, t / 0.01) * np.clip(1.0 - (idx - ln) / rel, 0.0, 1.0)
        sig = (0.18 * vel / 100.0 * w * env).astype(np.float32)
        _place(out, np.stack([sig, sig], 1), at)
    return out


# --------------------------------------------------------------------------
def discover_stems(folder: str) -> list[str]:
    files = []
    for dirpath, _d, fs in os.walk(folder):
        for f in fs:
            if f.lower().endswith(AUDIO_EXT) and not f.startswith("."):
                files.append(os.path.join(dirpath, f))
    return sorted(files)


def default_stem_dirs(proj: Project) -> list[str]:
    d = os.path.dirname(proj.path)
    cands = [os.path.join(d, x) for x in ("stems", "Stems", f"{proj.name} stems", f"{proj.name}_stems",
                                          f"{proj.name} Stems", "export", "Export")]
    return [c for c in cands if os.path.isdir(c)]


VOICE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "voices")


def _vnorm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def voice_lines(extra_dir: str | None = None) -> dict[str, str]:
    """Spoken hook text -> voice file. 'hatsune miku how to make beats for.mp3' speaks
    'how to make beats for' (everything from 'how to' on, or the whole name)."""
    out: dict[str, str] = {}
    for d in (VOICE_DIR, extra_dir):
        if not d or not os.path.isdir(d):
            continue
        for f in sorted(os.listdir(d)):
            if f.lower().endswith(AUDIO_EXT) and not f.startswith("."):
                name = _vnorm(os.path.splitext(f)[0])
                k = name.find("how to")
                out[name[k:] if k >= 0 else name] = os.path.join(d, f)
    return out


def find_voice(hook: str, extra_dir: str | None = None) -> str | None:
    h = _vnorm(hook or "")
    if not h:
        return None
    lines = voice_lines(extra_dir)
    if h in lines:
        return lines[h]
    for k, p in lines.items():
        if k.endswith(h) or h.endswith(k):
            return p
    return None


def _syllables(word: str) -> int:
    w = word.lower()
    n = len(re.findall(r"[aeiouy]+", w))
    if n > 1 and w.endswith("e") and not w.endswith(("le", "ee")):
        n -= 1
    return max(1, n)


def _estimate_times(voice: np.ndarray | None, words: list[str], dur: float = 1.5) -> list[float]:
    """The fallback when no speech model can listen: words share the voiced span in proportion to
    their syllables, then each start snaps to the nearest consonant attack (loudness jump) nearby."""
    if not words:
        return []
    if voice is None or not len(voice):
        return [dur * 0.8 * i / len(words) for i in range(len(words))]
    mono = voice.mean(axis=1) if voice.ndim == 2 else voice
    rate = 200
    hop = SR // rate
    n = len(mono) // hop
    if n < 4:
        return [0.0] * len(words)
    e = np.sqrt(np.mean(mono[:n * hop].reshape(n, hop) ** 2, axis=1))
    db = 20 * np.log10(e + 1e-7)
    top = float(db.max())
    on = np.nonzero(db > top - 30)[0]
    s0, s1 = on[0] / rate, (on[-1] + 1) / rate
    syl = [_syllables(w) for w in words]
    cum = np.concatenate([[0], np.cumsum(syl)])[:-1]
    est = s0 + (s1 - s0) * cum / sum(syl)
    sm = np.convolve(db, np.ones(3) / 3, "same")
    flux = np.maximum(0, np.diff(sm, prepend=sm[0]))
    peaks = [i / rate for i in range(1, n - 1)
             if flux[i] >= flux[i - 1] and flux[i] > flux[i + 1] and flux[i] > 1.2 and db[i] > top - 30]
    out = [s0]
    for t in est[1:]:
        cands = [p for p in peaks if abs(p - t) < 0.09 and p > out[-1] + 0.08]
        out.append(min(cands, key=lambda c: abs(c - t)) if cands else max(float(t), out[-1] + 0.08))
    return [float(t) for t in out]


# --- what the voice actually says, from the Mac's own on-device speech model --------------------
SPEECH_SRC = os.path.join(os.path.dirname(__file__), "speech", "heard.swift")
CACHE_DIR = os.path.expanduser("~/Library/Caches/fltut")


def _heard_bin() -> str:
    """the speech helper, compiled once per version of its source (about a second)"""
    with open(SPEECH_SRC, "rb") as f:
        tag = hashlib.sha1(f.read()).hexdigest()[:12]
    b = os.path.join(CACHE_DIR, f"heard-{tag}")
    if not os.path.exists(b):
        os.makedirs(CACHE_DIR, exist_ok=True)
        tmp = f"{b}.{os.getpid()}"
        swiftc = "/usr/bin/swiftc" if os.path.exists("/usr/bin/swiftc") else "swiftc"
        subprocess.run([swiftc, "-O", SPEECH_SRC, "-o", tmp], check=True, capture_output=True, timeout=300)
        os.replace(tmp, b)
    return b


def heard(path: str | None) -> list[tuple[str, float, float]] | None:
    """The words macOS's on-device dictation hears in a voice file, with when each starts and ends
    (seconds into the file). None when it can't listen (not a Mac, no speech model installed).
    Cached by the file's contents, so a line is only listened to once."""
    if not path or sys.platform != "darwin" or os.environ.get("FLTUT_NO_SPEECH") or not os.path.exists(path):
        return None
    try:
        h = hashlib.sha1()
        with open(path, "rb") as f:
            h.update(f.read())
        with open(SPEECH_SRC, "rb") as f:
            h.update(f.read())
        cp = os.path.join(CACHE_DIR, "heard", h.hexdigest() + ".json")
        if os.path.exists(cp):
            with open(cp) as f:
                words = json.load(f)["words"]
        else:
            r = subprocess.run([_heard_bin(), path], capture_output=True, text=True, timeout=120)
            if r.returncode != 0 or not r.stdout.strip():
                return None
            out = json.loads(r.stdout.strip().splitlines()[-1])
            os.makedirs(os.path.dirname(cp), exist_ok=True)
            with open(cp, "w") as f:
                json.dump(out, f)
            words = out["words"]
        return [(str(w["w"]), float(w["s"]), float(w["e"])) for w in words]
    except Exception:
        return None


def word_key(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", w.lower())


def _skeleton(w: str) -> str:
    """roughly how a word sounds: its consonants, spellings of the same sound merged
    ("slayr" and "slayer", "beats" and "beets" come out the same)"""
    w = word_key(w)
    for a, b in (("ph", "f"), ("ck", "k"), ("q", "k"), ("x", "ks"), ("z", "s"), ("wh", "w")):
        w = w.replace(a, b)
    w = re.sub(r"c(?=[eiy])", "s", w).replace("c", "k")
    if not w:
        return ""
    s = w[0] + re.sub(r"[aeiouyhw]", "", w[1:])
    return re.sub(r"(.)\1+", r"\1", s)


def _alike(a: str, b: str) -> float:
    """0..1, how surely the written word a is the heard word b"""
    ka, kb = word_key(a), word_key(b)
    if not ka or not kb:
        return 0.0
    if ka == kb:
        return 1.0
    r = difflib.SequenceMatcher(None, ka, kb).ratio()
    sa, sb = _skeleton(a), _skeleton(b)
    if sa and sa == sb and len(sa) > 1:
        r = max(r, 0.9)
    return r


def _match(text: list[str], spoken: list[str]) -> list[tuple[list[int], list[int]]]:
    """Lines up the written words with the heard ones, in order: pairs of (text indices, heard
    indices), one word to one, one to two ("slayr" heard as "slay her") or two to one. Heard words
    that aren't in the text, and text words that aren't heard, are left out."""
    n, m = len(text), len(spoken)
    NEG = -1e9
    best = [[NEG] * (m + 1) for _ in range(n + 1)]
    back: dict = {}
    best[0][0] = 0.0
    for i in range(n + 1):
        for j in range(m + 1):
            b = best[i][j]
            if b == NEG:
                continue

            def go(di, dj, gain, pair=None):
                if i + di <= n and j + dj <= m and b + gain > best[i + di][j + dj]:
                    best[i + di][j + dj] = b + gain
                    back[(i + di, j + dj)] = (i, j, pair)

            go(1, 0, 0.0)
            go(0, 1, 0.0)
            if i < n and j < m:
                s = _alike(text[i], spoken[j])
                if s >= 0.6:
                    go(1, 1, s, ([i], [j]))
            if i < n and j + 1 < m:
                s = _alike(text[i], spoken[j] + spoken[j + 1])
                if s >= 0.75:
                    go(1, 2, s * 1.2, ([i], [j, j + 1]))
            if i + 1 < n and j < m:
                s = _alike(text[i] + text[i + 1], spoken[j])
                if s >= 0.75:
                    go(2, 1, s * 1.2, ([i, i + 1], [j]))
    pairs, ij = [], (n, m)
    while ij != (0, 0):
        i, j, pair = back[ij]
        if pair:
            pairs.append(pair)
        ij = (i, j)
    return pairs[::-1]


def _onset_after_gap(db: np.ndarray, rate: int, s: float, e: float, quiet: float) -> float:
    """A heard word's start often sits on the gap before it (a stop's closure, a breath): move it
    to where the sound actually comes back. Only ever later, and only when the gap is plain, since
    text a moment early reads fine but text that lands late doesn't."""
    i, j = int(s * rate), min(len(db), max(int(s * rate) + 1, int(e * rate)))
    if i >= len(db):
        return s
    if db[i] < quiet:                          # starts in silence: wait for the sound
        loud = np.nonzero(db[i:j] >= quiet)[0]
        return (i + int(loud[0])) / rate if len(loud) else s
    w = db[i:min(j, i + int(0.06 * rate) + 1)]  # a dip just after: the word starts as it lifts out
    k = int(np.argmin(w))
    if w[k] < min(db[i] - 10, quiet + 8):
        up = np.nonzero(w[k:] >= w[k] + 10)[0]
        if len(up):
            return (i + k + int(up[0])) / rate
    return s


def align_words(voice: np.ndarray | None, words: list[str], path: str | None = None,
                dur: float = 1.5) -> dict:
    """When each word of the hook starts in the voice file (seconds, not nudged).
    With the Mac's speech model: each written word appears when it is actually said; spoken words
    that aren't in the text show nothing; a written word that's misheard takes the time of whatever
    was heard in its place; one that isn't said at all comes in with the next word that is.
    Returns {"times", "heard" (the words heard), "found" (per word: was it heard), "source"}."""
    if not words:
        return {"times": [], "heard": [], "found": [], "source": "none"}
    got = heard(path) if voice is not None else None
    if not got:
        return {"times": _estimate_times(voice, words, dur), "heard": [], "found": [False] * len(words),
                "source": "estimate"}
    mono = voice.mean(axis=1) if voice.ndim == 2 else voice
    rate = 200
    hop = SR // rate
    nf = max(1, -(-len(mono) // hop))
    e = np.sqrt(np.mean(np.pad(mono, (0, nf * hop - len(mono))).reshape(nf, hop) ** 2, axis=1))
    db = np.convolve(20 * np.log10(e + 1e-7), np.ones(3) / 3, "same")
    quiet = float(db.max()) - 24
    spoken = [w for w, _, _ in got]
    starts = [_onset_after_gap(db, rate, s, en, quiet) for _, s, en in got]
    ends = [en for _, _, en in got]
    pairs = _match(words, spoken)
    times: list[float | None] = [None] * len(words)
    found = [False] * len(words)

    def place(ti: list[int], hj: list[int]):
        s, en = starts[hj[0]], ends[hj[-1]]
        if len(ti) == 1:
            times[ti[0]] = s
        else:                                  # two written words heard as one: split it by letters
            a, b = len(word_key(words[ti[0]])), len(word_key(words[ti[1]]))
            times[ti[0]], times[ti[1]] = s, s + (en - s) * a / max(1, a + b)

    for ti, hj in pairs:
        place(ti, hj)
        for i in ti:
            found[i] = True
    # gaps between matched words: written words there take, in order, the heard words there
    anchors = [(-1, -1)] + [(p[0][-1], p[1][-1]) for p in pairs] + [(len(words), len(spoken))]
    for (i0, j0), (i1, j1) in zip(anchors, anchors[1:]):
        ti = list(range(i0 + 1, i1))
        hj = list(range(j0 + 1, j1))
        if not ti or not hj:
            continue
        for k, i in enumerate(ti):
            times[i] = starts[hj[min(len(hj) - 1, k * len(hj) // len(ti))]]
    # never heard at all: comes in with the next word that was (or after the last one)
    nxt = None
    for i in range(len(words) - 1, -1, -1):
        if times[i] is None:
            times[i] = nxt if nxt is not None else (ends[-1] if ends else 0.0)
        nxt = times[i]
    out = [float(t) for t in times]
    for i in range(1, len(out)):              # in order, even if the speech model wobbles
        out[i] = max(out[i], out[i - 1])
    return {"times": out, "heard": spoken, "found": found, "source": "speech"}


def word_times(voice: np.ndarray | None, words: list[str], dur: float = 1.5, path: str | None = None) -> list[float]:
    """When each word of the hook starts in the voice file (seconds); see align_words."""
    return align_words(voice, words, path, dur)["times"]


def bitcrush(x: np.ndarray, amount: float) -> np.ndarray:
    """amount 0..1: fewer bits (16 down to 4) and a lower sample rate (down to ~4 kHz, held
    samples, so it aliases like a real crusher). Bits are counted from the line's own peak, so a
    quiet file crushes the same as a loud one."""
    a = min(1.0, max(0.0, float(amount or 0)))
    if a <= 0 or not len(x):
        return x
    hold = 1 + int(round(a ** 1.5 * 11))
    if hold > 1:
        x = x[(np.arange(len(x)) // hold) * hold]
    peak = float(np.abs(x).max()) or 1.0
    levels = 2 ** (15 - 12 * a)
    return (np.round(x / peak * levels) / levels * peak).astype(np.float32)


def voice_onset(x: np.ndarray, below_db: float = 35) -> int:
    """the first sample of the line itself, past any silence at the head of the file"""
    env = np.abs(x).max(axis=1) if x.ndim == 2 else np.abs(x)
    pk = float(env.max()) if len(env) else 0.0
    if pk <= 0:
        return 0
    return max(0, int(np.argmax(env > pk * 10 ** (-below_db / 20))) - int(0.004 * SR))


def stutter(x: np.ndarray, repeats: int, step: float, gate: float = 0.8,
            crush: float = 0.0) -> tuple[np.ndarray, list[float]]:
    """“h-h-h-how to make”: the line's first `step` seconds, `repeats` times, then the
    whole line. Each hit is gated to `gate` of its slot with short fades so it clicks cleanly;
    `crush` bitcrushes just the hits. Returns the new line and when each hit starts (seconds)."""
    if repeats <= 0 or not len(x):
        return x, []
    o = voice_onset(x)
    n = max(64, int(round(step * SR)))
    hit = x[o:o + n]
    if len(hit) < n:
        hit = np.concatenate([hit, np.zeros((n - len(hit),) + x.shape[1:], np.float32)])
    hit = bitcrush(hit, crush) if crush else hit.copy()
    g = max(8, int(n * gate))
    f = min(int(0.003 * SR), g // 3)
    env = np.zeros(n, np.float32)
    env[:g] = 1
    env[:f] = np.linspace(0, 1, f, dtype=np.float32)
    env[g - f:g] = np.linspace(1, 0, f, dtype=np.float32)
    hit *= env[:, None] if hit.ndim == 2 else env
    out = np.concatenate([x[:o]] + [hit] * int(repeats) + [x[o:]])
    return out.astype(np.float32), [(o + i * n) / SR for i in range(int(repeats))]


def _biquad(kind: str, f0: float, q: float = 0.7071, db: float = 0.0):
    """RBJ cookbook coefficients (b, a) for lowpass/highpass/peak/lowshelf/highshelf"""
    w0 = 2 * math.pi * min(f0, SR * 0.49) / SR
    c, sn = math.cos(w0), math.sin(w0)
    A = 10 ** (db / 40)
    if kind in ("lowshelf", "highshelf"):
        al = sn / (2 * q)                          # q 0.7071: the classic slope-1 shelf
        r = 2 * math.sqrt(A) * al
        sg = 1 if kind == "lowshelf" else -1
        b = [A * ((A + 1) - sg * (A - 1) * c + r), sg * 2 * A * ((A - 1) - sg * (A + 1) * c),
             A * ((A + 1) - sg * (A - 1) * c - r)]
        a = [(A + 1) + sg * (A - 1) * c + r, -sg * 2 * ((A - 1) + sg * (A + 1) * c), (A + 1) + sg * (A - 1) * c - r]
        return b, a
    al = sn / (2 * q)
    if kind == "lowpass":
        return [(1 - c) / 2, 1 - c, (1 - c) / 2], [1 + al, -2 * c, 1 - al]
    if kind == "highpass":
        return [(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al]
    return [1 + al * A, -2 * c, 1 - al * A], [1 + al / A, -2 * c, 1 - al / A]      # peak


VOICE_EQ_LOW_HZ, VOICE_EQ_HIGH_HZ = 180.0, 7000.0
BUTTER4_Q = (0.5412, 1.3066)                      # two biquads = a 24 dB/octave Butterworth cut


EQ_TYPES = ("lowcut", "lowshelf", "bell", "highshelf", "highcut")


def eq_band(b: dict) -> list[tuple]:
    """one band of the graph EQ as biquads. {"type", "hz", "db", "q", "on"}: cuts are 24 dB/oct
    (q above 0.71 adds a resonant bump at the corner), shelves and bells boost or cut by db."""
    if b.get("on") is False:
        return []
    t = b.get("type", "bell")
    hz = float(b.get("hz", 1000) or 1000)
    q = max(0.1, float(b.get("q", 0.7071) or 0.7071))
    if t in ("lowcut", "highcut"):
        kind = "highpass" if t == "lowcut" else "lowpass"
        return [_biquad(kind, hz, BUTTER4_Q[0]), _biquad(kind, hz, BUTTER4_Q[1] * q / 0.7071)]
    db = float(b.get("db", 0) or 0)
    if not db:
        return []
    return [_biquad(t if t in ("lowshelf", "highshelf") else "peak", hz, q, db)]


def voice_eq_bands(spec: dict) -> list[tuple]:
    """the plan's voice EQ as biquads: "voice_eq" is the graph EQ's bands (see eq_band). Older plans
    have flat keys instead: voice_low_cut / voice_high_cut (Hz), voice_low_db (shelf at 180 Hz),
    voice_mid_db at voice_mid_hz (bell), voice_high_db (shelf at 7 kHz)"""
    if isinstance(spec.get("voice_eq"), list):
        return [bq for b in spec["voice_eq"] if isinstance(b, dict) for bq in eq_band(b)]
    g = lambda k, d=0.0: float(spec.get(k, d) or d)
    out = []
    if 20 < g("voice_low_cut") < 20000:
        out += eq_band({"type": "lowcut", "hz": g("voice_low_cut")})
    if 20 < g("voice_high_cut") < 20000:
        out += eq_band({"type": "highcut", "hz": g("voice_high_cut")})
    out += eq_band({"type": "lowshelf", "hz": VOICE_EQ_LOW_HZ, "db": g("voice_low_db")})
    out += eq_band({"type": "bell", "hz": g("voice_mid_hz", 1500), "q": 1.0, "db": g("voice_mid_db")})
    out += eq_band({"type": "highshelf", "hz": VOICE_EQ_HIGH_HZ, "db": g("voice_high_db")})
    return out


def eq(x: np.ndarray, bands: list[tuple]) -> np.ndarray:
    """runs biquads over a short clip in one FFT (the same as filtering it sample by sample: the
    clip is padded so the filters' tails ring out instead of wrapping around)"""
    if not bands or not len(x):
        return x
    pad = int(0.5 * SR)
    n = 1 << int(math.ceil(math.log2(len(x) + pad)))
    z = np.exp(-1j * np.linspace(0, math.pi, n // 2 + 1))
    H = np.ones(n // 2 + 1, complex)
    for b, a in bands:
        H *= (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)
    X = np.fft.rfft(x, n, axis=0)
    y = np.fft.irfft(X * (H[:, None] if x.ndim == 2 else H), n, axis=0)
    return y[:len(x)].astype(np.float32)


def pitch_voice(x: np.ndarray, semis: float, tape: bool = False) -> np.ndarray:
    """semitones up or down. tape: speed moves with the pitch (a sped-up tape, the line gets shorter);
    otherwise the timing stays and only the pitch moves"""
    if not semis:
        return x
    if tape:
        return stretch_audio(x, 2 ** (semis / 12), keep_pitch=False)
    return stretch_audio(x, 1.0, cents=semis * 100, keep_pitch=True)


def voice_fx(x: np.ndarray, spec: dict, beat: float, with_eq: bool = True):
    """the plan's voice effects, in this order: pitch, bitcrush, stutter, EQ.
    voice_pitch (semitones), voice_pitch_tape (speed moves with it), voice_crush (0..1),
    voice_crush_on ("all" or "stutter"), voice_stutter (how many hits before the line),
    voice_stutter_beats (each hit's length, any value), and the EQ (voice_eq_bands).
    Returns (line, stutter hit times, seconds the stutter adds before the line, how much the
    pitch's tape mode scales the line's own timing)."""
    semis = float(spec.get("voice_pitch", 0) or 0)
    tape = bool(spec.get("voice_pitch_tape"))
    x = pitch_voice(x, semis, tape)
    scale = 2 ** (-semis / 12) if semis and tape else 1.0
    crush = float(spec.get("voice_crush", 0) or 0)
    reps = int(spec.get("voice_stutter", 0) or 0)
    only_hits = reps > 0 and spec.get("voice_crush_on", "all") == "stutter"
    if crush and not only_hits:
        x = bitcrush(x, crush)
    step = float(spec.get("voice_stutter_beats", 0.25) or 0.25) * beat
    n0 = len(x)
    x, hits = stutter(x, reps, step, crush=crush if only_hits else 0.0)
    lead = (len(x) - n0) / SR
    return (eq(x, voice_eq_bands(spec)) if with_eq else x), hits, lead, scale


def envelope(x: np.ndarray) -> np.ndarray:
    """how loud the line is at each sample, 0..1: fast to rise, a 150 ms fall (for ducking under it)"""
    m = np.abs(x).max(axis=1) if x.ndim == 2 else np.abs(x)
    hop = SR // 200
    n = max(1, len(m) // hop)
    r = np.sqrt(np.mean(m[:n * hop].reshape(n, hop) ** 2, axis=1)) if len(m) >= hop else np.zeros(1)
    r = np.clip(r / (np.percentile(r, 95) + 1e-9), 0, 1)
    out, k, fall = np.empty_like(r), 0.0, math.exp(-1 / (0.15 * 200))
    for i, v in enumerate(r):
        k = v if v > k else k * fall
        out[i] = k
    return np.interp(np.arange(len(m)) / hop, np.arange(n), out).astype(np.float32)


def spectrum(x: np.ndarray, n: int = 240, lo: float = 20.0, hi: float = 20000.0) -> list[float]:
    """the line's average spectrum at n log-spaced frequencies from lo to hi, smoothed to a sixth of
    an octave, in dB under its loudest point (what the graph EQ draws behind its curve)"""
    m = x.mean(axis=1) if x.ndim == 2 else x
    N, hop = 4096, 1024
    if len(m) < N:
        m = np.pad(m, (0, N - len(m)))
    fr = np.lib.stride_tricks.sliding_window_view(m, N)[::hop]
    P = (np.abs(np.fft.rfft(fr * np.hanning(N), axis=1)) ** 2).mean(0)
    f = np.fft.rfftfreq(N, 1 / SR)
    fs = np.geomspace(lo, hi, n)
    cum = np.concatenate([[0.0], np.cumsum(P)])
    a = np.searchsorted(f, fs / 2 ** (1 / 12))
    b = np.maximum(a + 1, np.searchsorted(f, fs * 2 ** (1 / 12)))
    db = 10 * np.log10((cum[b] - cum[a]) / (b - a) + 1e-20)
    return [round(float(v), 1) for v in db - db.max()]


_FL_STEM = re.compile(r"(.+?)(?:_| - )(?:master|insert \d+|mixer track \d+)", re.I)


def stem_prefixes(files) -> list[str]:
    """the names FL's split-mixer-tracks export put in front of these files ('journey to you' for
    'journey to you_Insert 3.wav': whatever the export was called, not always the project's name),
    the newest export first"""
    newest: dict[str, float] = {}
    for f in files:
        m = _FL_STEM.fullmatch(os.path.splitext(os.path.basename(f))[0])
        if m:
            try:
                t = os.path.getmtime(f)
            except OSError:
                t = 0.0
            newest[m.group(1)] = max(newest.get(m.group(1), 0.0), t)
    return sorted(newest, key=lambda p: -newest[p])


def find_stem_files(proj: Project, stem_dir: str | None = None) -> list[str]:
    """Stem files for a project: the given folder, else a 'stems'-style subfolder plus FL's
    default spot, right next to the .flp as '<name>_Insert 3.wav' / '<name>_Master.wav', where
    <name> is the project's, or else whatever the newest export there was called. A plain export
    of the whole beat there ('<name>.wav', File > Export > Wave file without split mixer tracks)
    counts too: match_stems takes it as the master."""
    if stem_dir:
        return discover_stems(stem_dir) if os.path.isdir(stem_dir) else []
    files: list[str] = []
    for d in default_stem_dirs(proj):
        files += discover_stems(d)
    d = os.path.dirname(proj.path)
    try:
        names = [os.path.join(d, f) for f in sorted(os.listdir(d))
                 if f.lower().endswith(AUDIO_EXT) and not f.startswith(".")]
    except OSError:
        names = []

    def named(pre: str) -> list[str]:
        pre = pre.lower()
        return [f for f in names if os.path.basename(f).lower().startswith((pre + "_", pre + " - "))]

    mine = named(proj.name)
    if not mine:                                  # exported under another name
        others = stem_prefixes(names)
        mine = named(others[0]) if others else []
    samples = {re.split(r"[\\/]", c.sample_path)[-1].lower() for c in proj.channels.values() if c.sample_path}
    whole = [f for f in names if os.path.splitext(os.path.basename(f))[0].lower() == proj.name.lower()
             and os.path.basename(f).lower() not in samples]     # (not a sample that shares its name)
    return files + mine + whole


def match_stems(proj: Project, files: list[str]) -> tuple[dict[int, str], str | None]:
    """Map channel index -> stem file. FL 'split mixer tracks' names files
    '<project>_<insert name>.wav' / '<project> - Insert 3.wav'; we also accept
    files named after the channel or its pattern."""
    by_norm = {}
    prefixes = sorted({proj.name, *stem_prefixes(files)}, key=len, reverse=True)
    for f in files:
        stem = os.path.splitext(os.path.basename(f))[0]
        s = stem
        for pre in prefixes:                      # the export's name off the front
            sep = next((x for x in ("_", " - ", "-") if s.lower().startswith(pre.lower() + x)), None)
            if sep:
                s = s[len(pre) + len(sep):]
                break
        by_norm[_norm(s)] = f
        m = re.fullmatch(r"(?:insert|mixer track|track)\s*0*(\d+)", s.strip().lower())
        if m:
            by_norm[f"insert{int(m.group(1))}"] = f

    master = None
    for key in ("master", _norm(proj.name), "mix", "full", "beat"):
        if key in by_norm:
            master = by_norm[key]
            break

    insert_users: dict[int, list[int]] = {}
    for ch in proj.channels.values():
        insert_users.setdefault(ch.insert, []).append(ch.index)

    out: dict[int, str] = {}
    for ch in proj.channels.values():
        cands = [_norm(ch.name)]
        for p in proj.patterns.values():
            if p.channels() == {ch.index} and p.name:
                cands.append(_norm(p.name))
        if ch.insert and len(insert_users.get(ch.insert, [])) == 1:
            cands.append(f"insert{ch.insert}")
            if ch.insert in proj.insert_names and proj.insert_names[ch.insert]:
                cands.append(_norm(proj.insert_names[ch.insert]))
        for c in cands:
            if c and c in by_norm and by_norm[c] != master:
                out[ch.index] = by_norm[c]
                break
    # plugins sharing an insert (usually layers of one sound): its stem is the only real audio of
    # them, so they all play it (samplers there keep their own samples, exact per sound)
    for ch in proj.channels.values():
        if ch.index in out or ch.kind != "plugin" or not ch.insert:
            continue
        f = by_norm.get(f"insert{ch.insert}")
        if f is None and proj.insert_names.get(ch.insert):
            f = by_norm.get(_norm(proj.insert_names[ch.insert]))
        if f and f != master:
            out[ch.index] = f
    return out, master


def available_channels(proj: Project, stem_dir: str | None = None) -> tuple[set[int], list[str]]:
    """Channels we can actually make sound for, plus names of channels whose sample is missing."""
    stems, _ = match_stems(proj, find_stem_files(proj, stem_dir))
    ok, missing = set(stems), []
    proj_dir = os.path.dirname(proj.path)
    for ch in proj.channels.values():
        if ch.index in ok:
            continue
        if ch.kind == "plugin":
            ok.add(ch.index)
        elif ch.kind in ("sampler", "audio_clip") and find_sample(ch.sample_path, proj_dir):
            ok.add(ch.index)
        elif ch.kind in ("sampler", "audio_clip"):
            missing.append(ch.name)
    return ok, missing


def build_sources(proj: Project, stem_dir: str | None = None, log=print) -> Sources:
    src = Sources(project=proj)
    length = src.length()
    proj_dir = os.path.dirname(proj.path)

    stem_files = find_stem_files(proj, stem_dir)
    stems, master = match_stems(proj, stem_files)
    if stem_files:
        log(f"stems: {len(stem_files)} files, matched {len(stems)} channels"
            + (f", master = {os.path.basename(master)}" if master else ""))
        by_file: dict[str, list[str]] = {}
        for c, f in stems.items():
            by_file.setdefault(f, []).append(proj.channels[c].name)
        for f, names in by_file.items():
            if len(names) > 1:
                log(f"{' + '.join(names)} share {os.path.basename(f)}: they play together")

    used = set()
    for c in proj.clips:
        used |= proj.clip_channels(c)

    loaded: dict[str, np.ndarray] = {}
    for ch in proj.channels.values():
        if ch.index in stems:
            path = stems[ch.index]
            if path not in loaded:                    # one buffer per file: shared stems mix in once
                a = load_audio(path)
                if len(a) >= length:
                    buf = a[:length]            # view, no copy: stems are big
                else:
                    buf = np.zeros((length, 2), np.float32)
                    buf[:len(a)] = a
                loaded[path] = buf
            src.channel_audio[ch.index] = loaded[path]
            src.channel_origin[ch.index] = "stem"
            continue
        if ch.index not in used:
            continue
        if ch.kind in ("sampler", "audio_clip"):
            sample = channel_sample(proj, ch)
            if sample is None:
                src.warnings.append(f"sample not found for '{ch.name}': {ch.sample_path}")
                src.channel_origin[ch.index] = "missing"
                continue
            if ch.kind == "audio_clip":
                a = render_audio_clip(proj, ch.index, sample, length)
            else:
                a = render_sampler(proj, ch.index, sample, length)
            src.channel_audio[ch.index] = a * (ch.volume ** 1.5)
            src.channel_origin[ch.index] = "sample"
        elif ch.kind == "plugin":
            src.channel_audio[ch.index] = render_synth(proj, ch.index, length)
            src.channel_origin[ch.index] = "synth"
            src.warnings.append(f"no stem for plugin channel '{ch.name}' - using a placeholder synth. "
                                f"Export stems from FL to hear the real sound.")

    if master:
        a = load_audio(master)
        src.mix = np.zeros((length, 2), np.float32)
        src.mix[:min(len(a), length)] = a[:length]
        src.mix_origin = "stem"
    if master and stems:                          # (fitted against real stems, not placeholder synths)
        src.master_fx = _cached_fit(proj, master, stem_files, lambda: fit_master(src.solo(list(src.channel_audio)), src.mix),
                                    what=(sorted(src.channel_origin.items()), sorted(stems.items())))
        if src.master_fx:
            f = src.master_fx
            log(f"master chain: {f['gain_db']:+.1f} dB into a clipper at {20 * math.log10(f['ceil']):.1f} dBFS"
                f" (knee {f['knee']:g}), matches your master to {f['residual_db']:.1f} dB")
    if not master:
        src.mix = src.solo(list(src.channel_audio.keys()))
        src.mix_origin = "sum"
        peak = float(np.abs(src.mix).max() or 1.0)
        if peak > 0.98:
            src.mix *= 0.98 / peak
    return src


# --------------------------------------------------------------------------
# The master chain. FL's "Split mixer tracks" stems come off the mixer inserts, before the master's
# effects, so a section that plays only some sounds (the drums) would be the raw, peaky stems while the
# full mix is your mastered, clipped master export. The master's character is mostly how hard it clips:
# fit that (a gain driving a clipper with your master's ceiling) from the summed stems against the
# master export, and run every soloed sound through the same thing, like soloing it in FL with the
# master chain on.

MASTER_KNEES = (0.0, 0.3, 0.6, 0.8, 1.0)


def clipper(x: np.ndarray, gain: float, ceil: float, knee: float) -> np.ndarray:
    """`x` times `gain` into a clipper at `ceil`: unity below knee*ceil, a tanh shoulder above it (knee 1:
    a hard clip)"""
    y = np.asarray(x, np.float32) * np.float32(gain)
    if knee >= 1:
        return np.clip(y, -ceil, ceil)
    a = np.abs(y) / ceil
    over = a > knee
    out = y.copy()
    out[over] = np.sign(y[over]) * (knee + (1 - knee) * np.tanh((a[over] - knee) / (1 - knee))) * ceil
    return out


def _cached_fit(proj: Project, master: str, stem_files: list[str], fit, what=()):
    """fit_master's answer, kept in the temp folder until the project, any of its exports or `what`
    (which sounds went into the fit, and from where) change"""
    import hashlib
    import json
    import tempfile
    key = hashlib.sha1(repr((sorted((p, os.path.getsize(p), os.path.getmtime(p))
                                    for p in {proj.path, master, *stem_files} if os.path.exists(p)),
                             what)).encode()).hexdigest()
    path = os.path.join(tempfile.gettempdir(), "fltut-master-" + key[:16] + ".json")
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        pass
    out = fit()
    if out is not None:
        try:
            with open(path, "w") as f:
                json.dump(out, f)
        except OSError:
            pass
    return out


def fit_master(summed: np.ndarray, master: np.ndarray, step: int = 32) -> dict | None:
    """gain, ceiling and knee of the clipper that best turns the summed stems into the master export"""
    n = min(len(summed), len(master))
    if n < 48000:
        return None
    s, m = summed[:n:step], master[:n:step]
    rm = float(np.sqrt(np.mean(m ** 2)))
    if rm < 1e-5 or float(np.sqrt(np.mean(s ** 2))) < 1e-5:
        return None
    ceil = float(np.percentile(np.abs(master[:n:4]), 99.995))
    best = None
    for gdb in np.arange(-6.0, 24.01, 0.5):
        for k in MASTER_KNEES:
            err = float(np.sqrt(np.mean((clipper(s, 10 ** (gdb / 20), ceil, k) - m) ** 2)))
            if best is None or err < best[0]:
                best = (err, gdb, k)
    err, gdb, k = best
    return {"gain_db": float(gdb), "gain": 10 ** (gdb / 20), "ceil": ceil, "knee": k,
            "residual_db": 20 * math.log10(err / rm + 1e-12)}


def soft_limit(b: np.ndarray, knee: float = 0.6, ceil: float = 0.89) -> np.ndarray:
    """unity gain below knee*ceil, smooth tanh shoulder above it, never past `ceil` (-1 dBFS,
    leaves room for AAC overshoot)"""
    b = np.asarray(b, np.float32) / ceil
    m = np.abs(b)
    over = m > knee
    out = b.copy()
    out[over] = np.sign(b[over]) * (knee + (1 - knee) * np.tanh((m[over] - knee) / (1 - knee)))
    return out * ceil


def _biquad_response(b, a, n: int) -> np.ndarray:
    """a biquad's frequency response at the rfft bins of an n-point FFT"""
    z = np.exp(-2j * np.pi * np.fft.rfftfreq(n))
    return (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)


def _k_weighting(n: int, rate: int = SR) -> np.ndarray:
    """ITU-R BS.1770's K-weighting (the head's high shelf, then the low cut) at the rfft bins:
    how much louder the ear hears the top end than the 808 at the same level"""
    # (the filters as libebur128 derives them for any rate: at 48 kHz, the standard's own coefficients)
    k = math.tan(math.pi * 1681.974450955533 / rate)
    q = 0.7071752369554196
    vh = 10 ** (3.999843853973347 / 20)
    vb = vh ** 0.4996667741545416
    a0 = 1 + k / q + k * k
    shelf = _biquad_response((vh + vb * k / q + k * k, 2 * (k * k - vh), vh - vb * k / q + k * k),
                             (a0, 2 * (k * k - 1), 1 - k / q + k * k), n)
    k = math.tan(math.pi * 38.13547087602444 / rate)
    q = 0.5003270373238773
    a0 = 1 + k / q + k * k
    low_cut = _biquad_response((1.0, -2.0, 1.0), (1.0, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0), n)
    return shelf * low_cut


def lufs(x: np.ndarray, rate: int = SR) -> float:
    """integrated loudness in LUFS (ITU-R BS.1770-4: K-weighted, 400 ms blocks, gated at -70 LUFS
    and 10 LU under the average), what YouTube and Spotify level by. -70 for silence."""
    x = np.asarray(x, np.float32)
    if x.ndim == 1:
        x = x[:, None]
    n = len(x)
    blk, hop = int(0.4 * rate), int(0.1 * rate)
    if n < blk:
        x = np.concatenate([x, np.zeros((blk - n, x.shape[1]), np.float32)])
        n = blk
    # the filter in the frequency domain, a chunk at a time (with a run-up so its tail is settled)
    pre, chunk = 1 << 14, 1 << 20
    e = np.empty(n, np.float64)                           # K-weighted power, summed over channels
    for s in range(0, n, chunk):
        a0 = max(0, s - pre)
        seg = x[a0:min(n, s + chunk)].astype(np.float64)
        m = 1 << int(math.ceil(math.log2(len(seg) + pre)))
        y = np.fft.irfft(np.fft.rfft(seg, m, axis=0) * _k_weighting(m, rate)[:, None], m, axis=0)
        e[s:min(n, s + chunk)] = (y[s - a0:s - a0 + min(chunk, n - s)] ** 2).sum(1)
    c = np.concatenate([[0.0], np.cumsum(e)])
    starts = np.arange(0, n - blk + 1, hop)
    z = (c[starts + blk] - c[starts]) / blk
    lk = -0.691 + 10 * np.log10(z + 1e-20)
    z = z[lk > -70]
    if not len(z):
        return -70.0
    rel = -0.691 + 10 * math.log10(z.mean()) - 10
    z = z[-0.691 + 10 * np.log10(z) > rel]
    return float(-0.691 + 10 * math.log10(z.mean()))


def loudness_match(a: np.ndarray, target_db: float = -16.0, max_gain_db: float = 18.0) -> np.ndarray:
    rms = float(np.sqrt(np.mean(a ** 2)) + 1e-9)
    g = 10 ** ((target_db - 20 * math.log10(rms)) / 20)
    g = min(g, 10 ** (max_gain_db / 20))
    b = a * g
    # gentle limiter
    return np.tanh(b * 1.1) / math.tanh(1.1)
