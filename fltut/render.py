"""Assemble scenes + audio and encode the final MP4 through ffmpeg."""
from __future__ import annotations

import math
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time

import numpy as np
from PIL import Image

from . import audio as A
from . import boil, flp, views
from . import plan as planmod
from . import motion as M
from . import overlays as O
from . import reactions as R
from . import style as S
from .audio import SR


MIX_DB = -20.0           # dBFS RMS: what the intro voice is set against
MIX_LUFS = -19.0         # how loud the full beat plays (perceived loudness, LUFS)
SOLO_UNDER = 2.5         # LU: a single sound (an instrument, the drums, a sample) plays this much under it


class Ctx:
    def __init__(self, proj, src, plan):
        self.proj, self.src, self.plan = proj, src, plan
        S.use(plan)                      # the plan's accent colour and look, for everything drawn
        self.bg = views.bg_frame()
        self._canvases = {}
        self._samples = {}
        self._gains = {}

    def canvas(self) -> np.ndarray:
        """the blank page at the size being drawn (motion.SCALE): bg itself at full size (don't draw on it)"""
        s = M.SCALE
        if s == 1.0:
            return self.bg
        c = self._canvases.get(s)
        if c is None:
            c = self._canvases[s] = np.empty((int(round(views.H * s)), int(round(views.W * s)), 3), np.uint8)
            c[:] = self.bg[0, 0]
        return c

    def sample_for(self, ch_index: int):
        if ch_index in self._samples:
            return self._samples[ch_index]
        ch = self.proj.channels.get(ch_index)
        a = A.channel_sample(self.proj, ch) if ch else None
        self._samples[ch_index] = a
        return a


def _source(ctx: Ctx, spec: dict):
    """(full source audio, start sample, loudness target LUFS, length in samples) for a scene"""
    p, src = ctx.proj, ctx.src
    n = int(round(p.bars_to_sec(float(spec["bars"])) * SR))
    kind = spec.get("audio", "mix")
    s0 = int(round(p.bars_to_sec(float(spec.get("start_bar", 0))) * SR))
    if kind == "sample":
        full = ctx.sample_for(spec["channel"])
        if full is None:
            full = np.zeros((n, 2), np.float32)
        s0 = int(float(spec.get("sample_offset", 0)) * SR)
        target = MIX_LUFS - SOLO_UNDER
    elif kind == "mix":
        full = src.mix
        target = MIX_LUFS
    else:
        full = src.solo([int(c) for c in kind])
        target = MIX_LUFS - SOLO_UNDER
    return full, s0, target, n


def master_fx(ctx: Ctx, spec: dict, kind=None):
    """Your master chain (audio.fit_master), for a scene's soloed sound: the stems are pre-master, so
    without it a drums-only scene is the raw stems while the full mix is your mastered export. Nothing
    for the full mix (it is the master already), or with "master": false on the scene or the plan."""
    f = ctx.src.master_fx
    kind = spec.get("audio", "mix") if kind is None else kind
    if f is None or kind == "mix" or not spec.get("master", ctx.plan.get("master", True)):
        return lambda a: a
    pre = 1.0
    if kind == "sample":                      # the raw file: at its channel's volume, like FL plays it
        ch = ctx.proj.channels.get(spec.get("channel"))
        pre = ch.volume ** 1.5 if ch else 1.0
    return lambda a: A.clipper(a * pre, f["gain"], f["ceil"], f["knee"])


def _cut(full: np.ndarray, a: int, b: int) -> np.ndarray:
    seg = np.zeros((b - a, 2), np.float32)
    lo, hi = max(a, 0), min(b, len(full))
    if hi > lo:
        seg[lo - a:hi - a] = full[lo:hi]
    return seg


def db_gain(spec: dict) -> float:
    """the scene's own volume knob ("gain_db", set in the Mac app), as a factor"""
    return 10 ** (float(spec.get("gain_db", 0) or 0) / 20)


def scene_gain(ctx: Ctx, spec: dict, knob: bool = True) -> float:
    """the gain that brings the scene's own stretch of audio to its loudness target (times its
    volume knob). Perceived loudness (LUFS), not RMS: RMS is mostly the 808, so a full beat matched
    by it sounds quieter than a lone melody at the same number."""
    got = ctx._gains.get(id(spec))
    if got is None or got[0] is not spec:             # (kept with its spec: an id can be reused)
        full, s0, target, n = _source(ctx, spec)
        lufs = A.lufs(master_fx(ctx, spec)(_cut(full, s0, s0 + n)))
        got = ctx._gains[id(spec)] = (spec, min(10 ** ((target - lufs) / 20), 10 ** (18 / 20)))
    g = got[1]
    return g * db_gain(spec) if knob else g


def scene_audio(ctx: Ctx, spec: dict, pre: float = 0.0, gain: float | None = None) -> tuple[np.ndarray, np.ndarray]:
    """(loudness-matched audio for playback, raw audio for waveform display).
    The playback audio starts `pre` seconds before the scene's start (intro pre-roll). `gain`
    overrides the loudness match (a scene that runs straight into the next one plays at the
    next one's gain, so whatever carries over keeps its level)."""
    full, s0, target, n = _source(ctx, spec)
    fx = master_fx(ctx, spec)
    seg = fx(_cut(full, s0, s0 + n))
    g = scene_gain(ctx, spec) if gain is None else gain
    npre = int(round(pre * SR))
    play = A.soft_limit(fx(_cut(full, s0 - npre, s0 + n)) * g)
    return play.astype(np.float32), seg


def scene_raw(ctx: Ctx, spec: dict) -> np.ndarray:
    """the scene's own sounds over its bars, for its waveform (a stacked scene plays more than it shows)"""
    full, s0, target, n = _source(ctx, spec)
    return master_fx(ctx, spec)(_cut(full, s0, s0 + n))


def with_stacks(specs: list[dict]) -> list[dict]:
    """the scenes as they play: one that stacks ("stack") plays everything the scene before it plays
    too (plan.stacked_audio)"""
    out = []
    for i, s in enumerate(specs):
        a = planmod.stacked_audio(specs, i)
        out.append(s if a == s.get("audio", "mix") else {**s, "audio": a})
    return out


def scene_tail(ctx: Ctx, spec: dict, gain: float, secs: float) -> np.ndarray:
    """what the scene's audio would play next, right after its end (to crossfade a seamless cut)"""
    full, s0, target, n = _source(ctx, spec)
    k = int(round(secs * SR))
    return A.soft_limit(master_fx(ctx, spec)(_cut(full, s0 + n, s0 + n + k)) * gain).astype(np.float32)


SPLICE = 0.01        # seconds of equal-power crossfade where a scene runs straight into the next
RING_BARS = 4.0      # longest a build-up FX tail may ring on into the next scene


def scene_ring(ctx: Ctx, spec: dict, gain: float) -> np.ndarray | None:
    """The build-up FX the scene leads into the next one with (risers, crashes, rolls: its
    "ring_out" channels), ringing on past its end. The next scene starts somewhere else in the
    song, so its own audio doesn't hold these tails; laid over its start they make the cut a drop."""
    chans = [int(c) for c in spec.get("ring_out", [])]
    if not chans:
        return None
    _, s0, _, n = _source(ctx, spec)
    k = int(round(ctx.proj.bars_to_sec(RING_BARS) * SR))
    ring = master_fx(ctx, spec, kind=chans)(_cut(ctx.src.solo(chans), s0 + n, s0 + n + k)) * gain
    loud = np.flatnonzero(np.abs(ring).max(1) > 10 ** (-60 / 20))
    if not len(loud):
        return None
    ring = ring[:loud[-1] + 1]
    f = min(len(ring), int(0.05 * SR))
    ring[len(ring) - f:] *= np.linspace(1, 0, f, dtype=np.float32)[:, None]
    return ring


def drop_fx(ctx: Ctx, spec: dict, gain: float, before: int) -> tuple[np.ndarray, np.ndarray] | None:
    """The song's own drop FX (transitions like a stadium riser and a car crash: the scene's
    "drop_fx" channels), lifted from the bar they land on in the song ("drop_fx_bar") and laid so
    they land on this scene's first beat instead. Returns (the `before` samples leading in, the tail
    ringing on after the drop), at the scene's gain."""
    chans = [int(c) for c in spec.get("drop_fx") or []]
    if not chans or spec.get("drop_fx_bar") is None:
        return None
    p = ctx.proj
    at = int(round(p.bars_to_sec(float(spec["drop_fx_bar"])) * SR))
    fx = ctx.src.solo(chans)
    mfx = master_fx(ctx, spec, kind=chans)
    lead = mfx(_cut(fx, at - before, at)) * gain
    f = min(len(lead), int(0.03 * SR))                 # in case a riser is already going where it's cut
    lead[:f] *= np.linspace(0, 1, f, dtype=np.float32)[:, None]
    tail = mfx(_cut(fx, at, at + int(round(p.bars_to_sec(RING_BARS) * SR)))) * gain
    loud = np.flatnonzero(np.abs(tail).max(1) > 10 ** (-60 / 20))
    tail = tail[:loud[-1] + 1] if len(loud) else tail[:0]
    f = min(len(tail), int(0.05 * SR))
    tail[len(tail) - f:] *= np.linspace(1, 0, f, dtype=np.float32)[:, None]
    return lead, tail


def intro_layout(spec: dict, voice_sec: float, pre: float) -> tuple[float, float]:
    """When the intro drops into the first scene, and how late the voice starts (seconds).
    drop_gap: the drop lands this long after the voice ends. Without it the drop waits just long
    enough for the pre-drop to start under the voice's tail (the original timing). A pre-drop longer
    than everything before the drop starts the song first and brings the voice in over it."""
    secs = spec.get("intro_seconds")
    if secs:
        drop = float(secs)
    elif not voice_sec:
        drop = max(1.5, pre)
    elif spec.get("drop_gap") is not None:
        drop = voice_sec + max(0.0, float(spec["drop_gap"]))
    else:
        drop = voice_sec + max(0.19, pre - 0.15)
    vo = max(0.0, pre - drop)
    return drop + vo, vo


def pre_drop_gain(spec: dict, n: int) -> np.ndarray:
    """the pre-drop's level over its n samples, ending at full on the drop. pre_curve: the fade's
    shape (1 straight, under 1 loud early, over 1 a late swell; 1.6 by default). pre_db: the level it
    starts from (none: silence)."""
    x = np.linspace(0, 1, n, dtype=np.float32)
    g0 = spec.get("pre_db")
    g0 = 10 ** (float(g0) / 20) if g0 is not None else 0.0
    g = g0 + (1 - g0) * x ** max(0.1, float(spec.get("pre_curve", 1.6) or 1.6))
    if g0 > 0:                                        # a 20 ms fade so starting partway up doesn't click
        k = min(n, int(0.02 * SR))
        g[:k] *= np.linspace(0, 1, k, dtype=np.float32)
    return g.astype(np.float32)


def build_scenes(ctx: Ctx, log=print, prepare: bool = True):
    shown = [s for s in ctx.plan["scenes"] if not s.get("skip")]
    specs = ctx.playing = with_stacks(shown)          # (kept on ctx: the gains are cached by them)
    scenes = []
    carry = ring = None
    for idx, spec in enumerate(specs):
        k = spec["kind"]
        last = idx == len(specs) - 1
        pre = float(spec.get("pre_roll", 0.25)) if (idx == 0 and spec.get("intro_text")) else 0.0
        nxt = specs[idx + 1] if idx + 1 < len(specs) else None
        into = bool(nxt is not None and nxt.get("seamless"))         # runs straight into the next scene
        # runs on at the loudness match of where the run of seamless scenes ends (the drop, the whole
        # beat), so nothing jumps at a cut and a build-up's sounds come in at their level in the beat;
        # its own knob on top
        end = idx + 1
        while into and end + 1 < len(specs) and specs[end + 1].get("seamless"):
            end += 1
        gain = scene_gain(ctx, specs[end], knob=False) * db_gain(spec) if into else None
        top = idx                                     # a build-up: the scenes that stack on each other
        while top + 1 < len(specs) and specs[top + 1].get("stack"):
            top += 1
        if top > idx or spec.get("stack"):            # all at the level the last (and fullest) one has
            g = scene_gain(ctx, specs[top], knob=False)   # in the beat: each sound comes in at its level
            if isinstance(specs[top].get("audio", "mix"), list):
                g = min(g * 10 ** (SOLO_UNDER / 20), 10 ** (18 / 20))
            gain = g * db_gain(spec)
        play, raw = scene_audio(ctx, spec, pre, gain)
        if k == "waveform" and spec is not shown[idx]:               # its own sound, not what it stacks on
            raw = scene_raw(ctx, shown[idx])
        screen = views.colour_of(ctx.plan, spec, "screen")     # (the screen is made in its own colour, if it has one)
        with S.inked(screen):
            if k == "playlist" and spec.get("style") == "cam":
                from .camview import CameraPlaylistView
                v = CameraPlaylistView(ctx, spec, idx)
            elif k == "playlist" and spec.get("style") == "3d":
                from .stage_view import Stage3DView
                v = Stage3DView(ctx, spec, idx)
            elif k == "playlist" and (spec.get("aims") or (spec.get("view_zoom") or 1) > 1):   # flat, zooming in
                from .zoomview import ZoomPlaylistView
                v = ZoomPlaylistView(ctx, spec, idx)
            elif k == "playlist":
                v = views.PlaylistView(ctx, spec, idx)
            elif k == "pianoroll":
                v = views.PianoRollView(ctx, spec, idx)
            elif k == "waveform":
                v = views.WaveformView(ctx, spec, idx, raw)
            else:
                raise ValueError(f"unknown scene kind {k}")
        if last and "fade_out" not in spec:
            v.fade_out = 2.5
        seamless = bool(spec.get("seamless")) and idx > 0
        if seamless:                                  # no gap, no fade: the music never stops
            v.lead, v.fade_in = 0.0, 0.0
        if into:
            v.fade_out = 0.0
        npre = int(round(pre * SR))
        content = play[npre:].copy()
        if seamless and carry is not None:            # crossfade out of the previous scene's audio
            m = min(len(carry), len(content))
            ph = np.linspace(0, np.pi / 2, m, dtype=np.float32)[:, None]
            content[:m] = content[:m] * np.sin(ph) + carry[:m] * np.cos(ph)
            if ring is not None:                      # the build-up's tails ring on over the drop
                r = min(len(ring), len(content))
                ring = ring[:r].copy()
                ring[:m] *= 1 - np.cos(ph[:min(m, r)])   # the crossfade already carries their first ms
                content[:r] = A.soft_limit(content[:r] + ring)
        carry = scene_tail(ctx, spec, gain, SPLICE) if into else None
        ring = scene_ring(ctx, spec, gain) if into else None
        if nxt is not None and nxt.get("on_beat") and not into:
            # the next clip starts exactly where this one's next bar would: its blank gap comes out
            # of the end of this clip instead of being added, so the downbeat stays on the grid
            carve = int(round(float(nxt.get("gap", ctx.plan.get("gap", 0.4))) * SR))
            content = content[:max(int(0.5 * SR), len(content) - carve)]
            v.fade_out = min(v.fade_out, 0.2)
        n = len(content)
        v.content_dur = n / SR
        # one envelope for picture and sound: fade in from the first visible frame, fade out together
        env = np.ones(n, np.float32)
        fi = min(n, int(round(v.fade_in * SR))) if not npre else 0
        if fi:
            env[:fi] = np.linspace(0, 1, fi, dtype=np.float32)
        if v.fade_out > 0:
            t = np.arange(n, dtype=np.float32) / SR
            env *= np.clip((v.content_dur - t) / v.fade_out, 0, 1)
        content *= env[:, None]
        if v.intro_text:
            vpath = spec.get("intro_voice") or A.find_voice(v.intro_text)
            voice = A.load_audio(vpath) if vpath and os.path.exists(vpath) else None
            if voice is None:
                log(f"no voice line for {v.intro_text!r} (add one to fltut/voices) - intro is silent")
            raw, hits, shift, scale = voice, [], 0.0, 1.0
            if voice is not None:                     # pitch, bitcrush, the stutter in front of the line, EQ
                voice, hits, shift, scale = A.voice_fx(voice, spec, 60.0 / ctx.proj.tempo)
            secs = spec.get("intro_seconds")
            vsec = len(voice) / SR if voice is not None else 0.0
            drop, vo = intro_layout(spec, vsec, pre)
            secs = float(secs) if secs else drop
            nl = max(int(round(drop * SR)), npre)
            no = int(round(vo * SR))                  # the song comes in first: the voice starts this late
            lead = np.zeros((nl, 2), np.float32)
            if voice is not None:
                m = max(0, min(len(voice), nl - no))
                vg = spec.get("voice_gain")
                if vg is None:                        # voice sits ~1 dB under the beat, like the reference
                    vr = 20 * math.log10(float(np.sqrt(np.mean(voice ** 2))) + 1e-9)
                    vg = min(4.0, max(0.5, 10 ** ((MIX_DB - 1.0 - vr) / 20)))
                vg = float(vg) * 10 ** (float(spec.get("voice_db", 0) or 0) / 20)
                lead[no:no + m] += voice[:m] * vg
            if npre:                                  # the pre-drop builds in, full exactly on the drop
                g = pre_drop_gain(spec, npre)
                duck = float(spec.get("pre_duck", 0) or 0)
                if duck > 0 and voice is not None:    # dips under the voice so the hook stays clear
                    env = np.zeros(nl, np.float32)
                    env[no:no + len(voice)] = A.envelope(voice)[:max(0, nl - no)]
                    g = g * 10 ** (-duck * env[nl - npre:] / 20)
                lead[nl - npre:] += play[:npre] * g[:, None]
            dfx = drop_fx(ctx, spec, gain if gain is not None else scene_gain(ctx, spec), nl)
            if dfx is not None:                       # the stadium/crash land on the drop
                lead += dfx[0]
                r = min(len(dfx[1]), len(content))
                content[:r] = A.soft_limit(content[:r] + dfx[1][:r])
            lead = A.soft_limit(lead)
            given = spec.get("intro_word_times")     # seconds into the voice file each word starts
            starts = given or A.word_times(raw, v.intro_text.split(), secs, vpath if raw is not None else None)
            nudge = 0.03 if given or raw is not None else 0.0    # the text lands with the sound, not after it
            v.word_times = [max(0.0, float(t) - nudge) * scale + shift + vo for t in starts]
            if hits and v.word_times:                 # the first word cuts in on the first stutter
                v.stutter_hits = [max(0.0, h - 0.02) + vo for h in hits] + [v.word_times[0]]
                v.word_times[0] = v.stutter_hits[0]
        else:
            lead = np.zeros((int(round(v.lead * SR)), 2), np.float32)
        v.lead = len(lead) / SR
        v.audio = content                              # what the visualizer listens to
        v.track = np.concatenate([lead, content])
        R.attach(v, spec, 60.0 / ctx.proj.tempo, 900 + idx, log, pictures=prepare)   # memes + their sounds
        if prepare:                                    # (audio-only renders skip building the pictures)
            with S.inked(screen):
                v.prepare()
            O.attach(v, spec, 60.0 / ctx.proj.tempo, log)                             # GIFs, videos, presets
        scenes.append(v)
    return scenes


def _frame(scenes, starts, fb, f: int, fps: int, eye=None) -> np.ndarray:
    """frame f of the video: its scene's picture, the hand-drawn boil over everything, then the
    peeking mascot and any reaction meme that's up (both boil on their own)"""
    t = f / fps
    si = max(0, min(len(scenes) - 1, int(np.searchsorted(starts, t, side="right")) - 1))
    lt = t - starts[si]
    if M.SCALE != 1.0 and not getattr(scenes[si], "scales", True):
        with M.scaled(1.0):                            # (a scene that can only draw full size: shrunk)
            full = scenes[si].render(lt)
        frame = np.asarray(Image.fromarray(np.ascontiguousarray(full)).resize(
            (int(round(views.W * M.SCALE)), int(round(views.H * M.SCALE))), Image.BILINEAR))
    else:
        frame = scenes[si].render(lt)
    if fb is not None and not getattr(scenes[si], "boiled", False):
        frame = fb.apply(O.draw(scenes[si], lt, frame, under=True), t)
        frame = O.draw(scenes[si], lt, frame, under=False)
    else:
        frame = O.draw(scenes[si], lt, frame)
    if eye is not None:
        frame = eye.draw(t, frame)
    return R.draw(scenes[si], t - starts[si], frame)


def peek_eye(plan: dict, scenes, starts, total: float, log=print):
    """the peeking mascot (mascot.py: Ziova, or your own picture or GIF, chosen in Flipbook for all your
    projects), its peeks planned around what each moment of the video shows; None with "peek_eye": false"""
    if not plan.get("peek_eye", True):
        return None
    from .mascot import PeekEye, chosen

    def bare(t):
        si = max(0, min(len(scenes) - 1, int(np.searchsorted(starts, t, side="right")) - 1))
        lt = t - starts[si]
        return R.draw(scenes[si], lt, O.draw(scenes[si], lt, scenes[si].render(lt)))   # (it keeps off the memes and overlays too)

    size, seed, art = int(plan.get("peek_size", 300)), int(plan.get("peek_seed", 5)), chosen()
    try:
        eye = PeekEye(views.W, views.H, size, seed, art)
    except (OSError, ValueError) as e:                      # moved, deleted or not a picture: Ziova peeks instead
        log(f"your mascot: {e}; Ziova peeks instead")
        eye = PeekEye(views.W, views.H, size, seed)
    busy = [(starts[i] + r.t0, starts[i] + r.t1) for i, sc in enumerate(scenes) for r in getattr(sc, "reactions", ())]
    eye.plan(total, bare, log, busy)
    return eye


# A "quick" plan is the preview's play button: as fast as it can be made, every element as the video
# has it. Drawn at 720p (2/3 of the full frame: motion.SCALE), 30 fps, a lighter camera blur
# (camview), the boil warped without smoothing (boil.QuickBoil), one warm-up frame, the fastest
# encoder settings, and the parts split evenly over the workers.
QUICK_SCALE = 2 / 3
QUICK_FPS = 30


def scale(plan: dict) -> float:
    """the frame's size, over the full frame's"""
    return QUICK_SCALE if plan.get("quick") else 1.0


def frame_size(plan: dict) -> tuple[int, int]:
    s = scale(plan)
    return int(round(views.W * s)), int(round(views.H * s))


def frame_rate(plan: dict) -> int:
    fps = int(plan.get("fps", 60))
    return min(fps, QUICK_FPS) if plan.get("quick") else fps


def warmup(plan: dict) -> int:
    return 1 if plan.get("quick") else WARMUP_FRAMES


def frame_boil(plan: dict):
    """the boil over every frame (a quick preview's is rougher, the same wobble), or None"""
    if not plan.get("boil", True):
        return None
    if plan.get("quick"):
        return boil.quick_boil(views.W, views.H, QUICK_SCALE)
    return boil.FrameBoil(views.W, views.H)


def _abitrate(plan: dict) -> str:
    return "128k" if plan.get("quick") else "320k"


def _x264(plan: dict, fps: int, out: str, audio: str | None = None, threads: int | None = None) -> list[str]:
    """ffmpeg reading raw frames on stdin and writing H.264 (with the soundtrack when given). A
    "quick" plan (the app's play-in-preview) is drawn at 720p and encoded on the fastest settings"""
    w, h = frame_size(plan)
    cmd = [A.ffmpeg_bin(), "-y", "-v", "error",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-"]
    if audio:
        cmd += ["-i", audio]
    if plan.get("quick"):
        cmd += ["-c:v", "libx264", "-preset", "ultrafast", "-tune", "fastdecode", "-crf", "26", "-pix_fmt", "yuv420p"]
    else:
        cmd += ["-c:v", "libx264", "-preset", plan.get("x264_preset", "medium"), "-crf", str(plan.get("crf", 16)),
                "-pix_fmt", "yuv420p"]
    if threads:
        cmd += ["-threads", str(threads)]
    if audio:
        cmd += ["-c:a", "aac", "-b:a", _abitrate(plan), "-shortest", "-movflags", "+faststart"]
    else:
        cmd += ["-an"]
    return cmd + [out]


# --------------------------------------------------------------------------
# drawing on every core: the video is cut into parts, forked worker processes draw and encode a
# part each, and the parts are joined without re-encoding. Every frame is a function of its time
# (no state carries from frame to frame beyond caches), so a part can start anywhere.
# --------------------------------------------------------------------------
WARMUP_FRAMES = 6           # drawn and thrown away before each part, as the stills mode does
PART_SECONDS = 2.0          # small parts, so a worker that drew an easy stretch picks up another
# a clip that plays while it's made (render(stream=...)): parts in time order, short at first so it
# can start once the first is drawn, each a little longer than the one before
STREAM_FIRST = 5            # frames
STREAM_GROW = 1.25
STREAM_MOST = 60
X264_THREADS = 2            # per part: the drawing is the slow side, the encoders share what's left
_JOB = None                 # what the forked workers draw from, set just before they fork


_FAST = None


def _fast_cores() -> int:
    """a Mac's performance cores (0 where that can't be told: one kind of core, or not a Mac)"""
    global _FAST
    if _FAST is None:
        _FAST = 0
        if sys.platform == "darwin":
            try:
                q = lambda k: subprocess.run(["/usr/sbin/sysctl", "-n", k], capture_output=True, text=True, timeout=2).stdout.strip()
                if int(q("hw.nperflevels") or 0) > 1:
                    _FAST = int(q("hw.perflevel0.physicalcpu") or 0)
            except (OSError, ValueError, subprocess.SubprocessError):
                pass
    return _FAST


def _workers(plan: dict, nframes: int, fps: int) -> int:
    """how many processes draw the video: plan "workers", else all but two cores (max 8). A quick
    preview draws on a Mac's performance cores only: its first part, which it waits on to start
    playing, comes in about twice as soon, and the whole clip no later. Short renders, and runs where
    the fork wouldn't be safe, draw in this process."""
    from . import FORK_SAFE
    w = plan.get("workers")
    w = int(w) if w is not None else max(1, min(8, (os.cpu_count() or 2) - 2))
    if plan.get("workers") is None and plan.get("quick") and _fast_cores():
        w = min(w, max(2, _fast_cores()))
    short = fps * (2 if plan.get("quick") else 6)       # (a quick preview splits sooner: it's waited for)
    if w <= 1 or nframes < short or not FORK_SAFE:
        return 1
    return w


def _stream_bounds(nframes: int) -> list[int]:
    """where a streamed clip's parts start and end (frames)"""
    b, n = [0], float(STREAM_FIRST)
    while b[-1] < nframes:
        b.append(min(nframes, b[-1] + int(round(n))))
        n = min(float(STREAM_MOST), n * STREAM_GROW)
    if len(b) > 2 and b[-1] - b[-2] < STREAM_FIRST:   # (no tiny part at the end)
        b.pop(-2)
    return b


def _part(task):
    k, f0, f1, path = task
    scenes, starts, fb, plan, fps, done, eye = _JOB
    proc = subprocess.Popen(_x264(plan, fps, path, threads=X264_THREADS), stdin=subprocess.PIPE)
    try:
        with M.scaled(scale(plan)):
            for f in range(max(0, f0 - warmup(plan)), f0):
                _frame(scenes, starts, fb, f, fps, eye)
            n = 0
            for f in range(f0, f1):
                proc.stdin.write(np.ascontiguousarray(_frame(scenes, starts, fb, f, fps, eye)).tobytes())
                n += 1
                if n == 4:
                    with done.get_lock():
                        done.value += n
                    n = 0
            with done.get_lock():
                done.value += n
    finally:
        proc.stdin.close()
        rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"ffmpeg failed on part {k} ({rc})")
    return path


def _render_parallel(scenes, starts, fb, plan, fps, nframes, wav, out_path, workers, tmpdir, log, progress,
                     t_start, total, eye=None, stream=None):
    global _JOB
    import multiprocessing as mp
    mpc = mp.get_context("fork")
    parts = max(workers, min(workers * 8, int(nframes / (fps * PART_SECONDS))))
    if plan.get("quick"):                              # (waited for: one even part per worker, no straggler)
        parts = workers
    bounds = np.linspace(0, nframes, parts + 1).round().astype(int)
    ext = "mp4"
    if stream:                                         # (raw H.264: the player takes it in at once)
        bounds, tmpdir, ext = _stream_bounds(nframes), stream["dir"], "h264"
    tasks = [(k, int(a), int(b), os.path.join(tmpdir, f"part{k:03d}.{ext}"))
             for k, (a, b) in enumerate(zip(bounds[:-1], bounds[1:])) if b > a]
    done = mpc.Value("i", 0)
    _JOB = (scenes, starts, fb, plan, fps, done, eye)
    log(f"drawing on {workers} cores, {len(tasks)} parts")
    if stream:
        stream["begin"](wav, nframes, fps, len(tasks))
    pool = mpc.Pool(workers)
    old = signal.getsignal(signal.SIGTERM)

    def stop(*_):                                      # the app's Stop: take the workers down too
        pool.terminate()
        raise SystemExit(143)

    signal.signal(signal.SIGTERM, stop)
    try:
        res = pool.imap(_part, tasks, chunksize=1)     # (handed out in time order; back in order)
        paths = []
        last = time.time()
        while len(paths) < len(tasks):
            try:
                paths.append(res.next(0.1 if stream else 0.5))
                if stream:
                    _, a, b, path = tasks[len(paths) - 1]
                    stream["part"](len(paths) - 1, path, a, b)
            except mp.TimeoutError:
                pass
            d = done.value
            if progress:
                progress(min(0.99, d / nframes))
            if time.time() - last >= 10:
                last = time.time()
                log(f"  {d / fps:5.1f}s / {total:.1f}s   ({d / max(last - t_start, 1e-3):.0f} fps)")
        pool.close()
        pool.join()
    except BaseException:
        pool.terminate()
        raise
    finally:
        signal.signal(signal.SIGTERM, old)
        _JOB = None
    if stream:                                         # raw H.264 parts join end to end
        joined = os.path.join(tmpdir, "video.h264")
        with open(joined, "wb") as fh:
            for p in paths:
                with open(p, "rb") as part:
                    shutil.copyfileobj(part, fh)
        video = ["-r", str(fps), "-f", "h264", "-i", joined]
        stamp = ["-bsf:v", f"setts=ts=N/({fps}*TB)"]   # (raw H.264 has no timestamps: frame n at n/fps)
    else:
        lst = os.path.join(tmpdir, "parts.txt")
        with open(lst, "w") as fh:
            fh.writelines(f"file '{p}'\n" for p in paths)
        video, stamp = ["-f", "concat", "-safe", "0", "-i", lst], []
    subprocess.run([A.ffmpeg_bin(), "-y", "-v", "error", *video, "-i", wav,
                    "-map", "0:v", "-map", "1:a", "-c:v", "copy", *stamp, "-c:a", "aac", "-b:a", _abitrate(plan),
                    "-shortest", "-movflags", "+faststart", out_path], check=True)
    if not stream:                                     # (a stream's parts are the player's: its dir, kept)
        for p in paths:
            os.remove(p)


def render(plan: dict, out_path: str, stem_dir: str | None = None, log=print, progress=None,
           max_seconds: float | None = None, stills_dir: str | None = None, still_times=None,
           audio_only: bool = False, sources=None, stream=None) -> str:
    """sources: (project, its Sources) already loaded (the preview's server has them), else read here.
    stream: a quick clip to play while it's made, {"dir": where its soundtrack and parts go (kept),
    "begin"(wav, frames, fps, parts): before the drawing starts, "part"(i, path, f0, f1): each part
    (raw H.264, frames f0 to f1) as it's done, in order}. Drawn in one process, nothing streams: the
    clip comes at the end."""
    t_start = time.time()
    if sources is not None:
        proj, src = sources
    else:
        proj = flp.load(plan["project"])
        src = A.build_sources(proj, stem_dir or plan.get("stems"), log=log)
    log(f"project: {proj.name}  {proj.tempo:g} BPM")
    for w in src.warnings:
        log("warning: " + w)
    ctx = Ctx(proj, src, plan)
    scenes = build_scenes(ctx, log=log, prepare=not audio_only)
    if not audio_only:
        R.place_all(scenes, log)                       # memes go under the FL picture
    fps = frame_rate(plan)
    total = sum(s.duration for s in scenes)
    if max_seconds:
        total = min(total, max_seconds)
    log(f"{len(scenes)} scenes, {total:.1f}s @ {fps}fps")

    # audio track
    full = np.concatenate([s.track for s in scenes])[: int(total * SR)]
    tmpdir = tempfile.mkdtemp(prefix="fltut_")
    try:
        wav = os.path.join(stream["dir"] if stream else tmpdir, "audio.wav")
        A.write_wav(wav, full)
        if audio_only:                                    # just the soundtrack: a quick listen
            A.write_wav(out_path, full)
            log("@@scenes " + " ".join(f"{x:.3f}" for x in np.cumsum([0] + [s.duration for s in scenes])[:-1]))
            log(f"done: {out_path}  ({time.time() - t_start:.0f}s)")
            return out_path

        # stills mode (for quick checks)
        if stills_dir:
            from PIL import Image
            os.makedirs(stills_dir, exist_ok=True)
            starts = np.cumsum([0] + [s.duration for s in scenes])
            eye = peek_eye(plan, scenes, starts, total, log)
            out = []
            for t in still_times or []:
                i = int(np.searchsorted(starts, t, side="right") - 1)
                i = max(0, min(i, len(scenes) - 1))
                lt = t - starts[i]
                sc = scenes[i]
                # step through earlier frames so stateful meters settle
                for k in range(6, 0, -1):
                    sc.render(max(0.0, lt - k / fps))
                fn = os.path.join(stills_dir, f"still_{t:06.2f}.png")
                fr = sc.render(lt)
                if plan.get("boil", True) and not getattr(sc, "boiled", False):
                    fr = boil.FrameBoil(views.W, views.H).apply(O.draw(sc, lt, fr, under=True), t)
                    fr = O.draw(sc, lt, fr, under=False)
                else:
                    fr = O.draw(sc, lt, fr)
                if eye is not None:
                    fr = eye.draw(t, fr)
                fr = R.draw(sc, lt, fr)
                Image.fromarray(fr).save(fn)
                out.append(fn)
            return "\n".join(out)

        nframes = int(round(total * fps))
        starts = np.cumsum([0] + [s.duration for s in scenes])
        fb = frame_boil(plan)
        eye = peek_eye(plan, scenes, starts, total, log)
        workers = _workers(plan, nframes, fps)
        if workers > 1:
            _render_parallel(scenes, starts, fb, plan, fps, nframes, wav, out_path, workers, tmpdir, log, progress,
                             t_start, total, eye, stream)
        else:
            proc = subprocess.Popen(_x264(plan, fps, out_path, audio=wav), stdin=subprocess.PIPE)
            try:
                with M.scaled(scale(plan)):
                    for f in range(nframes):
                        proc.stdin.write(np.ascontiguousarray(_frame(scenes, starts, fb, f, fps, eye)).tobytes())
                        if progress and f % 15 == 0:
                            progress(f / nframes)
                        if f and f % (fps * 10) == 0:
                            el = time.time() - t_start
                            log(f"  {f / fps:5.1f}s / {total:.1f}s   ({f / max(el, 1e-3):.0f} fps)")
            finally:
                proc.stdin.close()
                rc = proc.wait()
            if rc != 0:
                raise RuntimeError(f"ffmpeg failed ({rc})")
        if progress:
            progress(1.0)
        log(f"done: {out_path}  ({time.time() - t_start:.0f}s)")
        return out_path
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)    # the soundtrack and parts (the preview's server makes many)
