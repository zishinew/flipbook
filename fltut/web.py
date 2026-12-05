"""Flipbook in a web browser (Pyodide): the same renderer, without the Mac.

The page does what ffmpeg does on the Mac: it decodes the audio with the browser (to float32 stereo
at audio.SR, written as DECODED/<path>.f32) and encodes the video with WebCodecs. Time-stretching
(ffmpeg's atempo on the Mac) is done here in numpy.

Memory is what a browser runs out of, so:
  - only the stretches of the song the video plays are kept (WINDOWS), not every stem end to end;
  - one worker loads the audio and builds the video's sound (Job without `memo`); every other
    worker gets those finished sounds (Job.memo()) and never loads a stem.
Frames are a function of time, so each worker can draw any part of the video.
"""
from __future__ import annotations

import json
import os
import pickle
import struct
import time

import numpy as np

from . import audio as A
from . import flp, views
from . import motion as M
from . import plan as planmod
from . import reactions as R
from . import render as RD

DECODED = "/decoded"
WINDOWS: list[tuple[int, int, int]] = []      # (song start, song end, where it starts in the kept audio), samples
KEPT = 0                                      # samples kept in all
SONG_FILES: set[str] = set()                  # stems and the master: on the song's timeline, so windowed
MONO_GAIN = 0.7071067811865476                # a mono file in stereo, as ffmpeg (and so the Mac app) makes it


def decoded_path(path: str) -> str:
    return DECODED + os.path.abspath(path) + ".f32"


# ---------------------------------------------------------------------------- reading audio
def _resample(x: np.ndarray, ratio: float) -> np.ndarray:
    """x resampled to len(x) * ratio samples, band-limited (FFT), per channel"""
    n = len(x)
    m = max(1, int(round(n * ratio)))
    if m == n or n < 2:
        return x.astype(np.float32, copy=False)
    spec = np.fft.rfft(x, axis=0)
    k = m // 2 + 1
    if k <= spec.shape[0]:
        spec = spec[:k]
    else:
        spec = np.concatenate([spec, np.zeros((k - spec.shape[0], x.shape[1]), spec.dtype)])
    return (np.fft.irfft(spec, m, axis=0) * (m / n)).astype(np.float32)


def _pcm(raw: bytes, bits: int, chans: int, big: bool, flt: bool) -> np.ndarray:
    e = ">" if big else "<"
    if flt:
        a = np.frombuffer(raw[: len(raw) // (bits // 8) * (bits // 8)], e + ("f4" if bits == 32 else "f8"))
    elif bits == 8:
        a = (np.frombuffer(raw, np.int8).astype(np.float32) if big else
             np.frombuffer(raw, np.uint8).astype(np.float32) - 128) / 128
    elif bits == 24:
        b = np.frombuffer(raw[: len(raw) // 3 * 3], np.uint8).reshape(-1, 3).astype(np.int32)
        v = (b[:, 0] << 16 | b[:, 1] << 8 | b[:, 2]) if big else (b[:, 2] << 16 | b[:, 1] << 8 | b[:, 0])
        a = np.where(v >= 1 << 23, v - (1 << 24), v) / float(1 << 23)
    else:
        w = bits // 8
        a = np.frombuffer(raw[: len(raw) // w * w], e + {2: "i2", 4: "i4"}[w]) / float(1 << (bits - 1))
    a = np.asarray(a, np.float32)
    a = a[: len(a) // chans * chans].reshape(-1, chans)
    if chans == 1:                                   # as ffmpeg upmixes it: centre, at -3 dB
        return np.repeat(a, 2, axis=1) * np.float32(MONO_GAIN)
    return np.ascontiguousarray(a[:, :2])


def read_pcm_file(path: str) -> np.ndarray:
    """a WAV or AIFF the browser couldn't decode (Chrome doesn't do AIFF), read here, at audio.SR"""
    with open(path, "rb") as f:
        data = f.read()
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        i, fmt, raw = 12, None, None
        while i + 8 <= len(data):
            cid, size = data[i:i + 4], struct.unpack("<I", data[i + 4:i + 8])[0]
            body = data[i + 8:i + 8 + size]
            if cid == b"fmt ":
                tag, chans, rate, _, _, bits = struct.unpack("<HHIIHH", body[:16])
                if tag == 0xFFFE and len(body) >= 26:
                    tag = struct.unpack("<H", body[24:26])[0]
                fmt = (tag, chans, rate, bits)
            elif cid == b"data":
                raw = body
            i += 8 + size + (size & 1)
        if not fmt or raw is None:
            raise ValueError("not a WAV we can read")
        tag, chans, rate, bits = fmt
        a = _pcm(raw, bits, chans, False, tag == 3)
    elif data[:4] == b"FORM" and data[8:12] in (b"AIFF", b"AIFC"):
        i, comm, raw = 12, None, None
        while i + 8 <= len(data):
            cid, size = data[i:i + 4], struct.unpack(">I", data[i + 4:i + 8])[0]
            body = data[i + 8:i + 8 + size]
            if cid == b"COMM":
                chans, _, bits = struct.unpack(">hIh", body[:8])
                ex, hi, lo = struct.unpack(">HII", body[8:18])          # 80-bit extended sample rate
                rate = (hi * 2.0 ** -31 + lo * 2.0 ** -63) * 2.0 ** ((ex & 0x7FFF) - 16383)
                comp = body[18:22] if data[8:12] == b"AIFC" else b"NONE"
                comm = (chans, rate, bits, comp)
            elif cid == b"SSND":
                off = struct.unpack(">I", body[:4])[0]
                raw = body[8 + off:]
            i += 8 + size + (size & 1)
        if not comm or raw is None:
            raise ValueError("not an AIFF we can read")
        chans, rate, bits, comp = comm
        a = _pcm(raw, bits, chans, comp != b"sowt", comp.lower() in (b"fl32", b"fl64"))
    else:
        raise ValueError("the browser couldn't decode it")
    return _resample(a, A.SR / rate) if abs(rate - A.SR) > 0.5 else a


def load_audio(path: str) -> np.ndarray:
    if path in A._cache:
        return A._cache[path]
    d = decoded_path(path)
    if os.path.exists(d):                       # the browser's decoding (song files already windowed)
        a = np.fromfile(d, np.float32).reshape(-1, 2)
    else:
        try:
            a = read_pcm_file(path)
        except (OSError, ValueError, KeyError, struct.error) as e:
            raise RuntimeError(f"couldn't read {os.path.basename(path)}: {e}") from None
        if WINDOWS and os.path.abspath(path) in SONG_FILES:
            a = keep(a)
    A._cache[path] = a
    return a


def find_sample(path: str, project_dir: str) -> str | None:
    """audio.find_sample, and then the same name in any case (a Windows project's paths)"""
    got = _orig["find_sample"](path, project_dir)
    if got or not path:
        return got
    base = os.path.basename(path.replace("\\", "/")).lower()
    for root in (project_dir, os.path.dirname(project_dir)):
        for dirpath, _dirs, files in os.walk(root):
            for f in files:
                if f.lower() == base:
                    return os.path.join(dirpath, f)
    return None


# ---------------------------------------------------------------------------- stretching (atempo)
def _wsola(x: np.ndarray, rate: float, win: int = 2048) -> np.ndarray:
    """time-stretch x to len(x) / rate samples, pitch kept: overlap-added windows, each placed where
    it lines up best with what came before (waveform-similarity overlap-add, as ffmpeg's atempo)"""
    n = len(x)
    out_len = int(round(n / rate))
    if n < win * 2 or abs(rate - 1) < 1e-4:
        return _resample(x, out_len / max(n, 1)) if n and out_len != n else x
    hop = win // 2
    tol = win // 2
    w = np.hanning(win).astype(np.float32)
    mono = x.mean(axis=1)
    out = np.zeros((out_len + win, 2), np.float32)
    norm = np.zeros(out_len + win, np.float32)
    prev = None
    pos = 0
    while pos < out_len:
        ana = int(pos * rate)
        lo, hi = max(0, ana - tol), min(n - win, ana + tol)
        if prev is None or prev + hop + win > n or hi <= lo:
            start = max(0, min(ana, n - win))
        else:
            target = mono[prev + hop:prev + hop + win]          # what naturally follows the last window
            seg = mono[lo:hi + win]
            L = 1 << int(np.ceil(np.log2(len(seg) + win)))
            c = np.fft.irfft(np.fft.rfft(seg, L) * np.conj(np.fft.rfft(target, L)), L)[: hi - lo + 1]
            start = lo + int(np.argmax(c))
        out[pos:pos + win] += x[start:start + win] * w[:, None]
        norm[pos:pos + win] += w
        prev = start
        pos += hop
    out = out[:out_len]
    out /= np.maximum(norm[:out_len], 1e-3)[:, None]
    return out


def stretch_audio(a: np.ndarray, speed: float = 1.0, cents: float = 0.0, keep_pitch: bool = True) -> np.ndarray:
    """audio.stretch_audio without ffmpeg: same arguments, same lengths"""
    p = 2 ** (cents / 1200.0)
    if abs(speed - 1) < 1e-4 and not cents:
        return a
    if not keep_pitch:                                # tape-style: speed and pitch together
        return _resample(a, 1.0 / (speed * p))
    x = _resample(a, 1.0 / p) if cents else a        # up by p (and shorter by p) ...
    return _wsola(x, speed / p)                       # ... then to the length `speed` asks for


# ---------------------------------------------------------------------------- the song, windowed
class Win(np.ndarray):
    """song-timeline audio holding only WINDOWS: indexed as the song by render._cut"""


def set_windows(spans: list[tuple[int, int]], full: int) -> None:
    global KEPT
    WINDOWS.clear()
    merged: list[list[int]] = []
    for a, b in sorted((max(0, int(a)), min(full, int(b))) for a, b in spans):
        if b <= a:
            continue
        if merged and a <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    off = 0
    for a, b in merged:
        WINDOWS.append((a, b, off))
        off += b - a
    KEPT = off


def keep(a: np.ndarray) -> np.ndarray:
    """the WINDOWS of a song-length array (zeros where it ends early)"""
    out = np.zeros((KEPT, 2), np.float32)
    for s0, s1, o in WINDOWS:
        hi = min(s1, len(a))
        if hi > s0:
            out[o:o + hi - s0] = a[s0:hi]
    return out


def _cut(full: np.ndarray, a: int, b: int) -> np.ndarray:
    if not (WINDOWS and isinstance(full, Win)):
        return _orig["_cut"](full, a, b)
    seg = np.zeros((max(0, b - a), 2), np.float32)
    base = np.asarray(full)
    for s0, s1, o in WINDOWS:
        lo, hi = max(a, s0), min(b, s1)
        if hi > lo:
            seg[lo - a:hi - a] = base[o + lo - s0:o + hi - s0]
    return seg


def _full_length(src) -> int:
    return _orig["length"](src)


def _length(src) -> int:
    return KEPT if WINDOWS else _full_length(src)


def _solo(src, channels):
    out = _orig["solo"](src, channels)
    return out.view(Win) if WINDOWS else out


def _windowed(name):
    """render_sampler & co. draw the channel over the whole song; keep only the windows"""
    def f(proj, *args):
        *rest, length = args
        if not WINDOWS:
            return _orig[name](proj, *args)
        n = int(np.ceil(proj.ticks_to_sec(proj.song_ticks) * A.SR)) + A.SR * 2
        return keep(_orig[name](proj, *rest, n))
    return f


# ---------------------------------------------------------------------------- the video's sounds, shared
MEMO_FUNCS = ("scene_audio", "scene_tail", "scene_ring", "drop_fx", "scene_gain", "scene_raw")
_memo: dict | None = None          # being recorded (the worker that loads the audio)
_given: dict | None = None         # recorded elsewhere (every other worker)


def _key(name, spec, args, kw) -> str:
    return name + "|" + json.dumps(spec, sort_keys=True, default=repr) + "|" + repr(args) + repr(sorted(kw.items()))


def _shared(name):
    def f(ctx, spec, *args, **kw):
        if _given is not None:
            k = _key(name, spec, args, kw)
            if k not in _given:
                raise RuntimeError(f"no shared sound for {name} (the workers' plans differ)")
            return pickle.loads(_given[k])            # a fresh copy each time, as the original makes
        out = _orig[name](ctx, spec, *args, **kw)
        if _memo is not None:                         # as it is now: the scenes may change it later
            _memo[_key(name, spec, args, kw)] = pickle.dumps(out, protocol=pickle.HIGHEST_PROTOCOL)
        return out
    return f


_orig: dict = {}


def install() -> None:
    """point the renderer at the browser's decoding, the numpy stretch, and the windows"""
    if _orig:
        return
    _orig.update(find_sample=A.find_sample, length=A.Sources.length, solo=A.Sources.solo, _cut=RD._cut,
                 **{n: getattr(A, n) for n in ("render_sampler", "render_audio_clip", "render_synth")},
                 **{n: getattr(RD, n) for n in MEMO_FUNCS})
    A.load_audio = load_audio
    A.stretch_audio = stretch_audio
    A.heard = lambda path: None                       # no dictation in a browser: words are timed from the audio
    A.find_sample = find_sample
    A.Sources.length = _length
    A.Sources.solo = _solo
    RD._cut = _cut
    for n in ("render_sampler", "render_audio_clip", "render_synth"):
        setattr(A, n, _windowed(n))
    for n in MEMO_FUNCS:
        setattr(RD, n, _shared(n))
    from . import overlays as O
    O._video = _video


# ---------------------------------------------------------------------------- videos the page decoded
class _Frames:
    """a video's pictures (JPEG or PNG, end to end in one file), decoded as they're drawn"""

    def __init__(self, path: str, offsets: list[int]):
        with open(path, "rb") as f:
            self.data = f.read()
        self.offsets = offsets
        self.cache: dict[int, np.ndarray] = {}

    def __len__(self) -> int:
        return len(self.offsets) - 1

    def __getitem__(self, i: int) -> np.ndarray:
        i = i % len(self)
        if i not in self.cache:
            import io

            from PIL import Image
            if len(self.cache) >= 12:
                self.cache.pop(next(iter(self.cache)))
            a, b = self.offsets[i], self.offsets[i + 1]
            self.cache[i] = np.asarray(Image.open(io.BytesIO(self.data[a:b])).convert("RGBA"))
        return self.cache[i]


def _video(path: str, grade: bool = False):
    """overlays._video without ffmpeg: the page decodes a video you add (its first seconds, a few
    frames a second, small) into <path>.frames, with <path>.frames.json saying where each picture
    is in it and when it starts"""
    from . import overlays as O
    meta = path + ".frames.json"
    if not os.path.exists(meta):
        raise ValueError(f"couldn't read the video in {os.path.basename(path)}")
    with open(meta) as f:
        m = json.load(f)
    return O.Media(_Frames(path + ".frames", m["offsets"]), m["starts"], m["length"])


def mascot_dir() -> str:
    """where your own mascot goes (mascot.MASCOT_DIR, in the browser's files)"""
    from . import mascot
    return str(mascot.MASCOT_DIR)


# ---------------------------------------------------------------------------- planning
HOOK = "how to make beats like"


def voice_for(hook: str) -> str | None:
    """the voice line that says the hook: audio.find_voice, or the longest line the hook starts with
    ("how to make beats like slayr": the voice says the line, the name is on screen)"""
    v = A.find_voice(hook)
    if v or not hook:
        return v
    h = A._vnorm(hook)
    lines = [(k, p) for k, p in A.voice_lines().items() if h.startswith(k + " ")]
    return max(lines, key=lambda kp: len(kp[0]))[1] if lines else None


def plan_project(project: str, hook: str = HOOK, fps: int = 60, section=None, credits: str = "",
                 kind: str = "tutorial", keep: dict | None = None) -> dict:
    """the plan the Mac app would suggest: the scenes from `section` ([first bar, end bar), from 0),
    or from the drop without one. keep: the scenes you have ({"section", "scenes"}), kept as you made
    them (plan.carry)"""
    proj = flp.load(project)
    sec = (int(section[0]), int(section[1])) if section else planmod.suggest_section(proj)
    pl = planmod.make_plan(proj, hook=hook, credits=credits, fps=fps, section=sec if sec[1] > sec[0] else None,
                           kind=kind)
    if keep and keep.get("scenes"):
        was = keep.get("section")
        before = planmod.make_plan(proj, hook=hook, credits=credits, fps=fps, section=tuple(was), kind=kind) if was else None
        pl["scenes"] = planmod.carry(keep["scenes"], before.get("section") if before else None, pl,
                                     before["scenes"] if before else None)
    return edit(pl, hook=hook)


def project_info(project: str) -> dict:
    """everything the editor offers as choices (the Mac app's `fltut inspect`), plus how busy each
    bar is (tracks playing) for the section picker"""
    from .__main__ import inspect
    info = inspect(project)
    from . import overlays as O
    info["busy"] = [len(a) for a in planmod._active_matrix(flp.load(project))]
    info["overlay_presets"] = O.presets()
    proj = flp.load(project)
    master = A.match_stems(proj, A.find_stem_files(proj))[1]
    info["master"] = os.path.abspath(master) if master else None      # the page plays the song from it
    return info


def reset() -> None:
    """forget the last render's decoded audio and windows, so the next plan decodes its own"""
    import shutil
    global STILLS
    shutil.rmtree(DECODED, ignore_errors=True)
    A._cache.clear()
    WINDOWS.clear()
    SONG_FILES.clear()
    HAVE.clear()
    STILLS = None


def edit(plan: dict, hook: str | None = None, credits: str | None = None, skip: list | None = None) -> dict:
    """the page's edits: the hook (and the voice line that says it), the credits under the beat
    preview and the final beat, and the scenes left out"""
    for i, s in enumerate(plan["scenes"]):
        if hook is not None and s.get("intro_text") is not None:
            if s["intro_text"] != hook:
                s.pop("intro_word_times", None)         # they were for the old words
            s["intro_text"] = hook
            s["intro_voice"] = voice_for(hook)
        if credits is not None and s["kind"] == "playlist" and s.get("audio") == "mix":
            s["subtitle"] = credits
        if skip is not None and i < len(skip):
            if skip[i]:
                s["skip"] = True
            else:
                s.pop("skip", None)
    return plan


def _needs(plan: dict, every: bool = False):
    """(song files, whole files, spans of the song in samples, the song's length): what `plan`
    plays; every: its left-out scenes too (the editor's preview may show any of them)"""
    proj = flp.load(plan["project"])
    proj_dir = os.path.dirname(proj.path)
    stems, master = A.match_stems(proj, A.find_stem_files(proj, plan.get("stems")))
    song = sorted({os.path.abspath(p) for p in [*stems.values(), master] if p})
    whole = set()
    for ch in proj.channels.values():
        if ch.index not in stems and ch.kind in ("sampler", "audio_clip") and ch.sample_path:
            p = A.find_sample(ch.sample_path, proj_dir)
            if p:
                whole.add(os.path.abspath(p))
    full = int(np.ceil(proj.ticks_to_sec(proj.song_ticks) * A.SR)) + A.SR * 2
    ring = proj.bars_to_sec(RD.RING_BARS)
    spans = []
    for s in (plan["scenes"] if every else [x for x in plan["scenes"] if not x.get("skip")]):
        if s.get("intro_text") or s.get("intro_voice"):
            v = s.get("intro_voice") or A.find_voice(s.get("intro_text", ""))
            if v and os.path.exists(v):
                whole.add(os.path.abspath(v))
        for r in s.get("reactions") or []:
            if isinstance(r, dict) and r.get("sound") and os.path.exists(r["sound"]):
                whole.add(os.path.abspath(r["sound"]))
        if s.get("audio", "mix") == "sample":
            continue
        t0 = proj.bars_to_sec(float(s.get("start_bar", 0)))
        t1 = t0 + proj.bars_to_sec(float(s["bars"]))
        pre = float(s.get("pre_roll", 0.25)) + float(s.get("intro_seconds") or 0) + 12.0
        spans.append(((t0 - pre) * A.SR, (t1 + ring + 2.0) * A.SR))
        if s.get("drop_fx_bar") is not None:
            at = proj.bars_to_sec(float(s["drop_fx_bar"]))
            spans.append(((at - pre) * A.SR, (at + ring + 2.0) * A.SR))
    if plan.get("listen"):                       # the bars the section picker plays (`section`)
        a, b = plan["listen"]
        spans.append((proj.bars_to_sec(float(a)) * A.SR, (proj.bars_to_sec(float(b)) + 1.0) * A.SR))
    return song, sorted(whole - set(song)), spans, full


def needs(plan: dict) -> dict:
    """the audio files this plan plays, and the stretches of the song it plays (sets WINDOWS).
    song: stems and master, decoded only inside `windows` (samples, laid end to end);
    whole: samples and the voice line, decoded whole."""
    song, whole, spans, full = _needs(plan)
    set_windows(spans, full)
    SONG_FILES.clear()
    SONG_FILES.update(song)
    return {"song": song, "whole": whole,
            "windows": [[a, b] for a, b, _ in WINDOWS], "kept_seconds": KEPT / A.SR,
            "song_seconds": full / A.SR}


# ---------------------------------------------------------------------------- the editor's preview
# One worker keeps the plan's audio decoded and answers the editor: a still of a scene (the Mac
# app's live preview), the soundtrack to listen to, a sound on its own, the voice line with its
# effects. The audio is decoded once for every scene of the plan and kept until a scene moves
# outside it.
STILLS = None
HAVE: set[str] = set()          # whole files the page has decoded for the preview
GEN = 0                         # goes up when the song's audio is decoded again
PAD_BARS = 8                    # decoded around each scene, so moving its bars a little needs nothing new


def _inside(spans, full) -> bool:
    for a, b in spans:
        a, b = max(0, int(a)), min(full, int(b))
        if b > a and not any(s0 <= a and b <= s1 for s0, s1, _ in WINDOWS):
            return False
    return True


def prepare(plan: dict) -> dict:
    """what the page must decode before the preview can draw or play `plan` (any of its scenes):
    nothing, when what it has covers it"""
    global GEN
    install()
    song, whole, spans, full = _needs(plan, every=True)
    out = []
    if not WINDOWS or set(song) != SONG_FILES or not _inside(spans, full):
        pad = flp.load(plan["project"]).bars_to_sec(PAD_BARS) * A.SR
        for p in SONG_FILES | set(song):
            if os.path.exists(decoded_path(p)):
                os.remove(decoded_path(p))
        set_windows([(a - pad, b + pad) for a, b in spans], full)
        SONG_FILES.clear()
        SONG_FILES.update(song)
        A._cache.clear()
        GEN += 1
        out = song
    new = [p for p in whole if p not in HAVE]
    HAVE.update(new)
    return {"song": out, "whole": new, "windows": [[a, b] for a, b, _ in WINDOWS]}


def missing(paths: list[str]) -> list[str]:
    """of these whole files (a voice line), the ones the page hasn't decoded yet"""
    new = [os.path.abspath(p) for p in paths if p and os.path.abspath(p) not in HAVE]
    HAVE.update(new)
    return new


def _stills():
    global STILLS
    if STILLS is None:
        from . import preview as PV

        class Stills(PV.Previewer):
            def _project(self, plan):
                k = (plan["project"], GEN)
                if k != self.src_key:
                    self.proj = flp.load(plan["project"])
                    self.src = A.build_sources(self.proj, plan.get("stems"), log=lambda *a, **k: None)
                    if WINDOWS and self.src.mix is not None:
                        self.src.mix = self.src.mix.view(Win)
                    self.src_key, self.scene_key = k, None
                return self.proj, self.src

        STILLS = Stills()
    return STILLS


SHOT = 0


def still(req: dict) -> dict:
    """preview.Previewer.still: a picture of a scene at a moment (a .jpg), and where its overlays sit.
    Each gets its own name: the Previewer clears out its oldest pictures, which was this one otherwise."""
    global SHOT
    install()
    SHOT += 1
    return _stills().still({**req, "id": SHOT})


def soundtrack(plan: dict, out: str) -> dict:
    """the video's sound (a .wav) and when each scene starts in it, for the editor's Listen"""
    st = _stills()
    proj, src = st._project(plan)
    scenes = RD.build_scenes(RD.Ctx(proj, src, plan), log=lambda *a, **k: None, prepare=False)
    track = np.concatenate([s.track for s in scenes]) if scenes else np.zeros((A.SR, 2), np.float32)
    A.write_wav(out, track)
    return {"starts": [round(float(x), 4) for x in np.cumsum([0] + [s.duration for s in scenes])[:-1]],
            "seconds": round(len(track) / A.SR, 4)}


def section(plan: dict, a: float, b: float, out: str) -> float:
    """bars a..b of the whole song (a .wav), for the section picker when there's no master export to
    play them from: the mix fltut makes (your stems, samples and placeholder synths summed), as the
    Mac app's `fltut song`. `prepare` with plan["listen"] = [a, b] decodes them first."""
    proj, src = _stills()._project(plan)
    s0, s1 = int(proj.bars_to_sec(a) * A.SR), int(proj.bars_to_sec(b) * A.SR)
    x = _song_cut(src.mix, s0, s1).copy()
    peak = float(np.abs(x).max()) if len(x) else 0.0
    if 0 < peak < 0.89:                          # summed stems miss the master's gain: up to a usual peak
        x *= min(4.0, 0.89 / peak)
    f = min(len(x), int(0.01 * A.SR))
    if f:
        x[len(x) - f:] *= np.linspace(1, 0, f, dtype=np.float32)[:, None]
    A.write_wav(out, x)
    return round(len(x) / A.SR, 4)


def _song_cut(a: np.ndarray, s0: int, s1: int) -> np.ndarray:
    """samples s0..s1 of the song from a channel's audio, windowed or not"""
    if not (WINDOWS and len(a) == KEPT):
        return np.asarray(a[max(0, s0):max(0, s1)])
    seg = np.zeros((max(0, s1 - s0), 2), np.float32)
    for w0, w1, o in WINDOWS:
        lo, hi = max(s0, w0), min(s1, w1)
        if hi > lo:
            seg[lo - s0:hi - s0] = a[o + lo - w0:o + hi - w0]
    return seg


def sound(plan: dict, channel: int, bar: float, out: str) -> str:
    """one sound on its own from `bar` (where it plays nearest it, if it's quiet there), a few
    seconds at one loudness: the editor's play button beside each sound (as `fltut sounds`)"""
    from .__main__ import PREVIEW_BARS, channel_plays
    proj, src = _stills()._project(plan)
    a = src.channel_audio.get(int(channel))
    if a is None:
        raise RuntimeError("There's no sound for this one. Export stems, or put its sample back.")
    n = int(min(proj.bars_to_sec(PREVIEW_BARS), 10.0) * A.SR)
    gate = 10 ** (-50 / 20)
    starts = [bar] + sorted((s for s, _ in channel_plays(proj).get(int(channel), [])), key=lambda s: abs(s - bar))
    x = None
    for b in starts:
        s0 = int(proj.bars_to_sec(b) * A.SR)
        y = _song_cut(a, s0, s0 + n)
        on = np.flatnonzero(np.abs(y).max(axis=1) > gate) if len(y) else []
        if len(on):
            x = np.array(y[max(0, on[0] - int(0.01 * A.SR)):], np.float32)
            break
    if x is None:
        raise RuntimeError("It doesn't play near these bars.")
    x *= min(10 ** ((-18 - A.lufs(x)) / 20), 10 ** (18 / 20))
    peak = float(np.abs(x).max())
    if peak > 0.98:
        x *= 0.98 / peak
    f = min(len(x), int(0.15 * A.SR))
    x[len(x) - f:] *= np.linspace(1, 0, f, dtype=np.float32)[:, None]
    A.write_wav(out, x)
    return out


def voice_file(plan: dict) -> str | None:
    """the intro's voice line"""
    spec = next((s for s in plan.get("scenes", []) if not s.get("skip")), {})
    return spec.get("intro_voice") or A.find_voice(spec.get("intro_text", ""))


def voice(plan: dict, out: str, spectrum: bool = False) -> str:
    """the voice line with its pitch, bitcrush, stutter and EQ (`fltut voice`); spectrum: the JSON
    spectrum going into the EQ, its length and loudness"""
    from .__main__ import voice_preview
    install()
    return voice_preview(plan, out, spectrum)


# ---------------------------------------------------------------------------- drawing
class Job:
    """the scenes of a plan, built once per worker, then drawn frame by frame.
    Job(plan) loads the audio and records the video's sounds (memo()); Job(plan, memo) uses them.
    shared: a quick clip on the editor's worker, made from the audio its preview has loaded already
    (as the Mac app's preview makes its clips), not a second copy of every stem."""

    def __init__(self, plan: dict, memo: bytes | None = None, log=print, shared: bool = False):
        global _memo, _given
        t = time.time()
        install()
        if memo is None:
            _memo, _given = {}, None
            if shared:
                proj, src = _stills()._project(plan)
            else:
                proj = flp.load(plan["project"])
                src = A.build_sources(proj, plan.get("stems"), log=log)
                if WINDOWS and src.mix is not None:
                    src.mix = src.mix.view(Win)
        else:
            proj = flp.load(plan["project"])
            _memo, _given = None, pickle.loads(memo)
            src = A.Sources(project=proj)            # every sound comes from the memo
        self.warnings = list(src.warnings)
        try:
            ctx = RD.Ctx(proj, src, plan)
            self.scenes = RD.build_scenes(ctx, log=log)
        finally:
            self._memo, _memo, _given = _memo, None, None
        R.place_all(self.scenes, log)
        self.fps = RD.frame_rate(plan)
        self.warmup = RD.warmup(plan)
        self.total = float(sum(s.duration for s in self.scenes))
        self.nframes = int(round(self.total * self.fps))
        self.starts = np.cumsum([0] + [s.duration for s in self.scenes])
        self.fb = RD.frame_boil(plan)
        self.eye = RD.peek_eye(plan, self.scenes, self.starts, self.total, log)
        self.track = None
        if memo is None:
            self.track = np.ascontiguousarray(
                np.concatenate([s.track for s in self.scenes])[: int(self.total * A.SR)], np.float32)
        del src, ctx
        A._cache.clear()                              # the scenes keep what they play
        self.scale = RD.scale(plan)                   # (a quick clip is drawn at 720p)
        w, h = RD.frame_size(plan)
        self.rgba = np.full((h, w, 4), 255, np.uint8)
        self.build_seconds = time.time() - t

    def memo(self) -> bytes:
        """the video's sounds, for the other workers"""
        return pickle.dumps(self._memo, protocol=pickle.HIGHEST_PROTOCOL)

    def warm(self, f: int) -> None:
        """draw the frames just before f and throw them away, so a part can start anywhere"""
        with M.scaled(self.scale):
            for k in range(max(0, f - self.warmup), f):
                RD._frame(self.scenes, self.starts, self.fb, k, self.fps, self.eye)

    def frame(self, f: int) -> np.ndarray:
        """frame f as RGBX, what a WebCodecs VideoFrame takes"""
        with M.scaled(self.scale):
            self.rgba[..., :3] = RD._frame(self.scenes, self.starts, self.fb, f, self.fps, self.eye)
        return self.rgba
