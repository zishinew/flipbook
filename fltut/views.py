"""Scene renderers, minimal: a white page and one pink. No boxes, no cards, no frames. FL's views
are broken into their natural pieces (each playlist track is its own strip, the sample is a strip,
the piano roll is notes + a tiny keyboard) and those pieces are edited like an editor would:

  * they slide in from the edge of the frame one at a time, on the 16th-note grid, decelerating
    hard, with motion blur while they move;
  * titles decode letter by letter out of underscores;
  * words of the hook cut in on the syllable with a couple of frames of RGB split;
  * the drop is a hard cut-in with a zoom punch, a shake and a few frames of glitch, and every bar
    after it gets a small bump.

Everything is drawn from project data. Elements are kept as ink on white and multiplied onto the
page (see motion.py), so overlaps and fades behave like print."""
from __future__ import annotations

import math
import re
import os

import numpy as np
from PIL import Image

from . import boil as B
from . import motion as M
from . import style as S
from .audio import SR, clip_start
from .flp import Project

W, H = 1080, 1920
BX0, BX1 = 200, 880               # the content column
BW = BX1 - BX0
CENTER_Y = 930
TEXT_MIN = 560                    # the title and credit get at least this much room, however small the screen
F32 = np.float32
PINK_K = M.ink(S.PINK)
DEEP_K = M.ink(S.PINK_DEEP)
ACC_K = M.ink(S.ACCENT)


@S.on_change
def _recolor():
    global PINK_K, DEEP_K, ACC_K
    PINK_K, DEEP_K, ACC_K = M.ink(S.PINK), M.ink(S.PINK_DEEP), M.ink(S.ACCENT)
SLIDE = 0.42                      # seconds for an element to land
SUB_WEIGHT = 420                  # the credit line's weight


def bg_frame() -> np.ndarray:
    a = np.empty((H, W, 3), np.uint8)
    a[:] = S.BG
    return a


def envelope(a: np.ndarray, cols: int) -> np.ndarray:
    """peak envelope per column for (n,) or (n,2) -> (cols,) or (cols,2)"""
    n = len(a)
    if n == 0 or cols <= 0:
        return np.zeros((cols,) + a.shape[1:], np.float32)
    edges = np.linspace(0, n, cols + 1).astype(int)
    edges[-1] = n
    ab = np.abs(a)
    out = np.maximum.reduceat(ab, np.minimum(edges[:-1], n - 1), axis=0)
    empty = edges[1:] <= edges[:-1]
    out[empty] = 0
    return out.astype(np.float32)


def wave_cov(a: np.ndarray, w: int, h: int, gain: float = 1.0):
    """(peak, rms) coverage masks (h, w) of a mirrored waveform."""
    mono = np.asarray(a, F32)
    mono = mono.mean(axis=1) if mono.ndim == 2 else mono
    n = len(mono)
    if n == 0:
        z = np.zeros((h, w), F32)
        return z, z
    edges = np.linspace(0, n, w + 1).astype(int)
    pk = envelope(mono, w)
    sq = np.concatenate([[0.0], np.cumsum(mono.astype(np.float64) ** 2)])
    cnt = np.maximum(1, edges[1:] - edges[:-1])
    rms = np.sqrt(np.maximum(0, sq[edges[1:]] - sq[edges[:-1]]) / cnt).astype(F32)
    ref = float(np.percentile(pk, 98) or 1.0) / gain
    half = h / 2
    hp = np.clip(pk / ref * (half - 6), 0.8, half - 4)
    hr = np.clip(rms / ref * 1.5 * (half - 6), 0.8, half - 4)
    rows = np.abs(np.arange(h, dtype=F32)[:, None] + 0.5 - half)
    return np.clip(hp[None] - rows + 0.5, 0, 1), np.clip(hr[None] - rows + 0.5, 0, 1)


def wave_cols(mono: np.ndarray, cols: int):
    """(peak, rms) per column of a mono sound spread over cols columns"""
    n = len(mono)
    if n == 0 or cols <= 0:
        z = np.zeros(max(0, cols), F32)
        return z, z
    edges = np.linspace(0, n, cols + 1).astype(int)
    loc = np.minimum(edges[:-1], n - 1)
    pk = np.maximum.reduceat(np.abs(mono), loc).astype(F32)
    cnt = np.maximum(1, edges[1:] - edges[:-1])
    rms = np.sqrt(np.add.reduceat(mono.astype(np.float64) ** 2, loc) / cnt).astype(F32)
    empty = edges[1:] <= edges[:-1]
    pk[empty], rms[empty] = 0, 0
    return pk, rms


def clip_ref(pk: np.ndarray) -> float:
    """the level a clip's waveform reaches its edges at: its own loudest (bar a stray click), so a quiet
    one shows as plainly as a loud one; near silence stays a hairline"""
    return max(0.03, float(np.percentile(pk, 99))) if len(pk) else 1.0


def clip_wave(pk: np.ndarray, rms: np.ndarray, ref: float, h: int, s: float = 1.0) -> np.ndarray:
    """an audio clip's waveform, as FL draws it: mirrored about the middle and as tall as the clip lets it
    be (ref: clip_ref() touches the edges), whatever the row's size. Coverage (h, cols): the peaks light
    (0.55), the body (rms) solid, a hairline through the quiet. s: px to a page px"""
    half = h / 2
    amp = max(0.5 * s, half - max(s, 0.06 * h))
    hp = np.maximum(np.minimum(pk / ref, 1) * amp, 0.5 * s)
    hr = np.maximum(np.minimum(rms / ref * 1.5, 1) * amp, 0.5 * s)
    rows = np.abs(np.arange(h, dtype=F32)[:, None] + 0.5 - half)
    return np.maximum(np.clip(hp[None] - rows + 0.5, 0, 1) * 0.55, np.clip(hr[None] - rows + 0.5, 0, 1))


def mono_of(a) -> np.ndarray:
    a = np.asarray(a, F32)
    return a.mean(axis=1) if a.ndim == 2 else a


# --------------------------------------------------------------------------
# motion
# --------------------------------------------------------------------------
def slide_x(ct: float, t0: float, x_rest: float, w: float, side: str, fps: int, dur: float = SLIDE):
    """x of an element sliding in from a frame edge, and its motion-blur length (px)."""
    if side == "none" or ct >= t0 + dur:
        return x_rest, 0.0
    start = W + 24 if side == "right" else -w - 24

    def at(t):
        return start + (x_rest - start) * M.expo_out((t - t0) / dur)

    x = at(ct)
    v = abs(x - at(ct - 1.0 / fps))
    return x, min(v * 0.5, 140.0)


# how big a part of the page may be drawn, over its usual size ("<part>_scale" in a scene, or the plan
# for every scene): the title, the credit, the screen (the playlist, piano roll or sample), the
# waveform box, the hook's words
SIZES = {"title": (0.5, 2.0), "credit": (0.5, 2.0), "screen": (0.6, 1.4), "box": (0.4, 1.9), "hook": (0.5, 1.5)}


def size_of(plan: dict, spec: dict, part: str) -> float:
    """the scene's own "<part>_scale", else the video's; 1 is the usual size"""
    v = spec.get(f"{part}_scale", plan.get(f"{part}_scale", 1.0))
    try:
        v = float(v)
    except (TypeError, ValueError):
        return 1.0
    lo, hi = SIZES[part]
    return min(hi, max(lo, v)) if math.isfinite(v) else 1.0


# a part of the page in its own colour ("colors": {"<part>": "#rrggbb"} in a scene, or the plan's for every
# scene; unset: the page's colour): the title, the credit, the screen (the playlist, piano roll or sample, with
# its playhead and what's playing), the waveform box, the sakura and the hook's words
COLOR_PARTS = ("title", "credit", "screen", "box", "flower", "hook")


def colour_of(plan: dict, spec: dict, part: str):
    """the scene's own colour for the part, else the video's; None: the page's"""
    for d in (spec, plan):
        c = d.get("colors") if isinstance(d, dict) else None
        if isinstance(c, dict) and c.get(part):
            rgb = S.parse_hex(c[part])
            if rgb is not None:
                return rgb
    return None


def clip_colours(plan: dict) -> dict:
    """the video's own colours for clips, by name ("clip_colors": {name: hex}): each audio file's clips in
    its colour, say, so you can tell which is which. Unset, a clip is in the screen's colour"""
    c = (plan or {}).get("clip_colors")
    out = {}
    for k, v in (c.items() if isinstance(c, dict) else ()):
        rgb = S.parse_hex(v)
        if rgb is not None:
            out[str(k)] = rgb
    return out


class El:
    t0 = 0.0
    side = "right"

    def draw(self, ct: float, arr: np.ndarray, op: float) -> None:
        pass


# --------------------------------------------------------------------------
# text
# --------------------------------------------------------------------------
class Label(El):
    """Condensed pink text that decodes in: every letter starts as an underscore and they flip
    to the real glyphs in a shuffled order."""

    def __init__(self, text: str, size: int, x: float, y: float, t0: float, anchor: str = "l",
                 font_path=None, color=None, dur: float = 0.34, weight: int | None = None):
        weight = weight or S.TEXT_WEIGHT
        color = color or S.PINK
        self.text, self.t0, self.dur = text, t0, dur
        self.mask, base = S.text_mask(text, size, font_path, weight=weight)
        self.h, self.w = self.mask.shape
        self.x = x - (self.w if anchor == "r" else (self.w / 2 if anchor == "m" else 0))
        self.y = y - base                                     # y is the baseline
        self.K = M.ink_mask(self.mask, color)
        f = S.font(size, font_path, weight)
        pad = 3
        l0 = f.getbbox(text or " ", anchor="ls")[0]
        xs = [pad - l0 + f.getlength(text[:i]) for i in range(len(text) + 1)]
        self.cols = [(int(xs[i]), int(math.ceil(xs[i + 1]))) for i in range(len(text))]
        idx = [i for i, c in enumerate(text) if c != " "]
        rng = np.random.default_rng(sum(map(ord, text)) + 7)
        rng.shuffle(idx)
        self.order = idx
        und = np.zeros_like(self.mask)
        by = int(round(base))
        for i in idx:
            a, b = self.cols[i]
            und[max(0, by - 3):by + 1, a + 2:max(a + 3, b - 2)] = 1.0
        self.U = M.ink_mask(und, color)
        self._cache = {}

    def frame_ink(self, ct: float):
        p = (ct - self.t0) / self.dur
        if p >= 1:
            return self.K
        n = len(self.order)
        k = int(math.floor(M.clamp01(p) * (n + 1)))
        if k in self._cache:
            return self._cache[k]
        sel = np.zeros(self.w, F32)
        for i in self.order[:k]:
            a, b = self.cols[i]
            sel[max(0, a - 1):b + 1] = 1
        K = self.K * sel[None, :, None] + self.U * (1 - sel)[None, :, None]
        self._cache[k] = K
        return K

    def draw(self, ct, arr, op):
        if ct < self.t0:
            return
        M.lay(arr, self.frame_ink(ct), self.x, self.y, op)


def wrap_label(text: str, size: int, width: float, font_path=None, weight: int | None = None) -> list[str]:
    f = S.font(size, font_path, weight or S.TEXT_WEIGHT)
    return S.wrap(text, width, f.getlength)


def title_layout(spec, top: float, bottom: float, t0: float, font_path=None, x0: float = BX0, x1: float = BX1,
                 kt: float = 1.0, kc: float = 1.0, ink_t=None, ink_c=None):
    """First title line sits above the column on the left; the rest of the title and the credit
    sit under it on the right, the way you'd caption a screenshot. A line too long for the column
    wraps: the first title line upward (its last line stays where the line was), the rest downward.
    x0, x1: the screen's column. kt, kc: the title's and the credit's size (1: as usual). ink_t, ink_c:
    their own colours (None: the page's)."""
    lines = [ln for ln in (spec.get("title") or "").split("\n") if ln.strip()]
    sub = spec.get("subtitle") or ""
    span = max(x1 - x0, TEXT_MIN)          # (a narrow screen: the words may reach past its far edge)
    ts, cs = int(round(62 * kt)), int(round(44 * kc))
    out = []
    if lines:
        room = span - (110 * kt if spec.get("flower") else 0)   # the sakura sits level with it, on the right
        first = wrap_label(lines[0], ts, room, font_path)
        y0 = top - float(spec.get("title_gap", 26))
        with S.inked(ink_t):
            for i, ln in enumerate(first):
                out.append(Label(ln, ts, x0, y0 - (len(first) - 1 - i) * 76 * kt, t0 + 0.04 * i, "l", font_path))
    y, last = bottom + 74 * kt, None
    for ln in lines[1:]:
        for part in wrap_label(ln, ts, span, font_path):
            with S.inked(ink_t):
                out.append(Label(part, ts, x1, y, t0 + 0.12, "r", font_path))
            last = y
            y += 84 * kt
    if sub:
        y = bottom + 64 * kc if last is None else last + 16 * kt + 72 * kc
        for i, part in enumerate(wrap_label(sub, cs, span, font_path, SUB_WEIGHT)):
            with S.inked(ink_c):
                out.append(Label(part, cs, x1, y, t0 + 0.2 + 0.04 * i, "r", font_path,
                                 weight=SUB_WEIGHT))   # the credit isn't bold
            y += 56 * kc
    return out


# --------------------------------------------------------------------------
# sakura
# --------------------------------------------------------------------------
SAKURA_IMAGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "sakura.png")
SAKURA_SPIN = -99.0         # degrees per second, clockwise (about one turn every 3.6 s)


class Sakura:
    """The user's dithered sakura, re-inked pink: line work and dither in pink, fill stays white."""

    def __init__(self, image: str | None = None):
        self.K = ACC_K                         # (the colour it's made in: the page's, or its part's)
        src = Image.open(image or SAKURA_IMAGE).convert("RGBA")
        a = np.asarray(src, np.float32) / 255.0
        alpha = a[..., 3]
        lum = a[..., :3].mean(-1)
        ys, xs = np.nonzero(alpha * lum > 0.5)
        self.c = (float(xs.mean()), float(ys.mean()))
        oy, ox = np.nonzero(alpha > 0)
        self.reach = float(np.hypot(ox - self.c[0], oy - self.c[1]).max())
        dark = alpha * (1 - lum)
        self.D = Image.fromarray(dark / max(float(dark.max()), 1e-6), "F")

    def ink(self, size: float, angle: float):
        k = size / (2 * self.reach)
        n = int(math.ceil(size)) + 4
        th = math.radians(angle)
        c, s_ = math.cos(th), math.sin(th)
        h = n / 2
        a, b = c / k, s_ / k
        coeffs = (a, -b, self.c[0] - a * h + b * h, b, a, self.c[1] - b * h - a * h)
        d = np.asarray(self.D.transform((n, n), Image.AFFINE, coeffs, Image.BILINEAR), F32)
        return np.clip(d * 1.9, 0, 1)[..., None] * self.K


class Flower(El):
    def __init__(self, cx, cy, size, t0, fps, side="right"):
        self.cx, self.cy, self.size, self.t0, self.fps, self.side = cx, cy, size, t0, fps, side
        self.s = Sakura()

    def draw(self, ct, arr, op):
        if ct < self.t0:
            return
        K = self.s.ink(self.size, SAKURA_SPIN * ct)
        n = K.shape[0]
        x, blur = slide_x(ct, self.t0, self.cx - n / 2, n, self.side, self.fps)
        M.lay(arr, K, x, self.cy - n / 2, op, blur)


# --------------------------------------------------------------------------
# the visualizer: the pink box with the sound's waveform under the playlist (titles.WaveBox)
# --------------------------------------------------------------------------
class Analysis:
    """Per-frame band levels of the scene audio (the 3D page's spectrum)."""

    def __init__(self, audio, rate, nb=6):
        mono = np.asarray(audio, F32).mean(axis=1) if len(audio) else np.zeros(1, F32)
        self.mono = mono
        hop, N = SR // rate, 2048
        nfr = len(mono) // hop + 1
        pad = np.concatenate([np.zeros(N, F32), mono, np.zeros(N, F32)])
        starts = np.arange(nfr) * hop + N - N // 2
        win = np.hanning(N).astype(F32)
        edges = np.geomspace(40, 12000, nb + 1)
        df = SR / N
        i0 = np.clip(np.floor(edges[:-1] / df).astype(int), 1, N // 2 - 1)
        i1 = np.maximum(i0 + 1, np.ceil(edges[1:] / df).astype(int))
        db = np.empty((nfr, nb), F32)
        for c0 in range(0, nfr, 512):
            idx = starts[c0:c0 + 512]
            fr = np.stack([pad[s:s + N] for s in idx]) * win
            pw = np.abs(np.fft.rfft(fr, axis=1)) ** 2
            cs = np.concatenate([np.zeros((len(idx), 1)), np.cumsum(pw, axis=1)], axis=1)
            db[c0:c0 + len(idx)] = 10 * np.log10((cs[:, i1] - cs[:, i0]) / (i1 - i0) + 1e-12)
        ref = np.percentile(db, 97, axis=0) if len(db) else np.zeros(nb)
        val = np.clip((db - (ref - 24)) / 24, 0, 1) ** 1.6
        sm = np.empty_like(val)
        prev = np.zeros(nb, F32)
        rel = 0.78 ** (60.0 / rate)
        for i in range(nfr):
            prev = np.where(val[i] > prev, val[i], prev * rel + val[i] * (1 - rel))
            sm[i] = prev
        self.vals, self.nfr, self.rate = sm, nfr, rate
        self.gain = 1.0 / max(1e-4, float(np.percentile(np.abs(mono), 99.5)))


class Visualizer(El):
    """draws a titles.WaveBox: in float, just the box's rows (its top up to 60 px below it, as it drops in)"""

    def __init__(self, box):
        self.box = box

    def draw(self, ct, arr, op):
        b, k = self.box, M.SCALE
        drop = int(math.ceil(b.drop)) + 1
        if k != 1.0:
            r0, r1 = max(0, int(round(b.y0 * k))), min(arr.shape[0], int(round((b.y0 + b.dh + drop) * k)) + 1)
            c0, c1 = max(0, int(round(b.x0 * k))), min(arr.shape[1], int(round((b.x0 + b.dw) * k)) + 1)
            f = arr[r0:r1, c0:c1].astype(np.float32)
            b.draw(f, ct, op, origin=(c0, r0), s=k)
        else:
            r0, r1 = max(0, b.y0), min(arr.shape[0], b.y0 + b.dh + drop)
            c0, c1 = max(0, b.x0), min(arr.shape[1], b.x0 + b.dw)
            f = arr[r0:r1, c0:c1].astype(np.float32)
            b.draw(f, ct, op, origin=(c0, r0))
        arr[r0:r1, c0:c1] = np.clip(f + 0.5, 0, 255).astype(np.uint8)


# --------------------------------------------------------------------------
# hook
# --------------------------------------------------------------------------
STOP = {"how", "to", "like", "for", "a", "the", "of", "in", "with", "by", "on"}


def key_word_indices(words: list[str], accent) -> list[int]:
    """Which words of the hook are key words. accent: one word, several ("crazy, beats" or a list),
    or an empty list for none; unset (or a word the hook doesn't have) means the word after "make"."""
    keys = [re.sub(r"[^a-z0-9]", "", w.lower()) for w in words]
    if isinstance(accent, str):
        accent = [a for a in accent.split(",") if a.strip()] or None
    if isinstance(accent, (list, tuple)):
        want = {re.sub(r"[^a-z0-9]", "", str(a).lower()) for a in accent}
        hit = [i for i, k in enumerate(keys) if k and k in want]
        if hit or not accent:
            return hit
    return [keys.index("make") + 1] if "make" in keys[:-1] else []


class Hook:
    """The hook, sung: each word cuts in on its syllable (two frames of RGB split, then clean),
    stacked loose and left-leaning in three sizes; the key word gets the sakura. A word too long for
    the frame ("MELODIES") is drawn smaller until its line fits. A few frames of tearing take it out."""

    ACCENT_FPS = 12           # the key word boils faster and harder than the rest of the page
    ACCENT_DRAWINGS = 4
    PIC_BIG = 1.3             # a picture with no room beside its word goes on its own line this much bigger
    MARGIN = 60               # the words (and the sakura) keep this far from the frame's sides
    FLOWER_REACH = 110        # the sakura's far edge past the last key word: centred 58 px out, 104 across

    def __init__(self, text: str, times: list[float], dur: float, fps: int, font_path=None,
                 accent_font: str | None = None, accent_color=None, accent_word: str | None = None,
                 images=None, restrikes=None, scale: float = 1.0, flower=None):
        """scale: the words' size (1: as usual). accent_word: the key word, or several (each in its own font, colour and boil, on lines of
        their own; default the word after "make"). images: [{"word", "path", "size"}], a picture that pops in beside a word
        the moment it's sung. restrikes: times the first word cuts in again (the voice's stutter)."""
        self.dur, self.fps = dur, fps
        words = text.split()
        low = [w.lower() for w in words]
        keyed = key_word_indices(words, accent_word)
        acc = set(keyed)
        fit = {}                  # word -> scale, for a word too wide for the frame (a long key word: "MELODIES")

        def size(i):
            base = 196 if i in acc else (120 if low[i] in STOP else 168)
            base = base if scale == 1.0 else int(round(base * scale))
            return int(base * fit[i]) if i in fit else base

        def mask(i):
            if i in acc:              # a key word ("BEATS") in its own font, in caps
                an = accent_font or S.ACCENT_FONT
                az = int(size(i) * S.ACCENT_SCALE.get(an, 1.0))
                return S.text_mask(words[i].upper(), az, fobj=S.accent_font(an, az))
            return S.text_mask(low[i], size(i), font_path)

        # the pictures, each laid out right after its word as if it were one more word
        pics = {}
        for im in images or []:
            wd = str(im.get("word", "")).lower()
            if wd not in low or not os.path.exists(str(im.get("path", ""))):
                continue
            pic = Image.open(im["path"]).convert("RGBA")
            bb = pic.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
            pics.setdefault(low.index(wd), []).append((pic.crop(bb) if bb else pic, int(im.get("size", 260))))

        def sized(pic, n):
            k = n / max(pic.size)
            return np.asarray(pic.resize((max(1, round(pic.width * k)), max(1, round(pic.height * k))),
                                         Image.LANCZOS), np.float32)

        tokens = []                                   # (word index, None, None) or (its word's, picture, source)
        for i in range(len(words)):
            tokens += [(i, None, None)] + [(i, sized(pc, n), (pc, n)) for pc, n in pics.get(i, [])]

        def width(tk):
            return (tk[1] if tk[1] is not None else masks[tk[0]][0]).shape[1]

        def gap(a, b):
            return (26 if a[1] is not None or b[1] is not None else 18) * scale

        maxw = 900
        room = W - 2 * self.MARGIN
        indents = [v * scale for v in (0, 64, 18, 80)]
        flower_word = keyed[-1] if keyed else None

        def reach(ln, x):
            """how far right a line starting at x reaches, the sakura beside the last key word included"""
            far = x
            for k, tk in enumerate(ln):
                x += (gap(ln[k - 1], tk) if k else 0) + width(tk)
                far = max(far, x + (self.FLOWER_REACH * scale if tk[1] is None and tk[0] == flower_word else 0))
            return far

        for _ in range(8):
            masks = [mask(i) for i in range(len(words))]
            # lines: greedy up to maxw (less where the line's indent would take it into the margin), key
            # words on a line of their own (side by side if they fit); a picture sits beside its word, or
            # starts the next line when there's no room for it
            lines, cur, cw, alone = [], [], 0, set()
            for tk in tokens:
                lim = min(maxw, room - indents[(len(lines) - len(alone)) % len(indents)])
                w, g = width(tk), (gap(cur[-1], tk) if cur else 0)
                if cur and tk[1] is not None and cw + g + w > lim:
                    # no room beside its word: a line of its own, a little bigger and centred
                    pc, n = tk[2]
                    lines += [cur, [(tk[0], sized(pc, n * self.PIC_BIG), None)]]
                    alone.add(len(lines) - 1)
                    cur, cw = [], 0
                    continue
                if cur and (cw + g + w > lim or (tk[0] in acc) != (cur[-1][0] in acc)):
                    lines.append(cur)
                    cur, cw, g = [], 0, 0
                cur.append(tk)
                cw += g + w
            if cur:
                lines.append(cur)
            # a line still too wide is a word too long for the frame on its own (or key words side by
            # side, with the sakura): its words get drawn smaller until it fits
            far, tl, fitted = 0, 0, True
            for li, ln in enumerate(lines):
                if li in alone:
                    continue
                r = reach(ln, indents[tl % len(indents)])
                tl += 1
                far = max(far, r)
                ws = [tk[0] for tk in ln if tk[1] is None]
                if r > room and ws:
                    tot = sum(masks[i][0].shape[1] for i in ws)
                    k = max(0.2, (tot - (r - room)) / tot) * 0.99
                    for i in ws:
                        fit[i] = fit.get(i, 1.0) * k
                    fitted = False
            if fitted:
                break

        self.items = []
        made, placed = [], []                         # words (i, mask, x, y), pictures (i, pic, x, y)
        y, right, tl = 0.0, 0, 0
        for li, ln in enumerate(lines):
            if li in alone:
                i, pc, _ = ln[0]
                placed.append((i, pc, None, y))       # x: centred on the frame, once the block's place is known
                y += pc.shape[0] + 14
                continue
            x, xs = indents[tl % len(indents)], []
            tl += 1
            for k, tk in enumerate(ln):
                x += gap(ln[k - 1], tk) if k else 0
                xs.append(x)
                x += width(tk)
            right = max(right, x)
            wds = [(tk[0], *masks[tk[0]], x0) for tk, x0 in zip(ln, xs) if tk[1] is None]
            base = max((b for _, _, b, _ in wds), default=0.0)
            depth = max((m.shape[0] - b for _, m, b, _ in wds), default=0.0)
            mids = {i: base - b + m.shape[0] / 2 for i, m, b, _ in wds}
            # a picture centres on its word, else on the line's words, else hangs from the line's top
            ps = []
            for tk, x0 in zip(ln, xs):
                if tk[1] is not None:
                    ph = tk[1].shape[0]
                    c = mids.get(tk[0], (base + depth) / 2 if wds else ph / 2)
                    ps.append((tk[0], tk[1], x0, c - ph / 2))
            top = min([0.0] + [py for *_, py in ps])
            bot = max([base + depth] + [py + pc.shape[0] for _, pc, _, py in ps])
            for i, m, b, x0 in wds:
                made.append((i, m, x0, y - top + base - b))
            for i, pc, x0, py in ps:
                placed.append((i, pc, x0, y - top + py))
            y += bot - top + 14 * scale               # a little air between lines
        # leaning a little left of centre, but never into the margin on either side
        ox = min(max((W - right) / 2 - 30, self.MARGIN), W - self.MARGIN - far)
        oy = CENTER_Y - y / 2 - 40

        def when(i):
            return times[i] if i < len(times) else (times[-1] if times else 0.0)

        def hits(i):
            return sorted({when(i), *(restrikes or [])}) if i == 0 and restrikes else [when(i)]

        for i, m, x0, y0 in made:
            if i in acc:            # ...in its own colour, boiling harder: several wobbly drawings
                sz = size(i)
                amp, rough = 0.05 * sz, 0.012 * sz
                p = int(math.ceil(amp + rough)) + 2
                mp = np.pad(m, p)
                sd = 401 + 50 * keyed.index(i)        # each key word wobbles its own way
                ks = [M.ink_mask(np.clip(B.warp(B.warp(mp, sd + d, amp, int(0.22 * sz)), sd + 100 + d, rough,
                                                    max(3, int(0.045 * sz))), 0, 1),
                                 tuple(accent_color) if accent_color else S.ACCENT_COLOR)
                      for d in range(self.ACCENT_DRAWINGS)]
                self.items.append((ks, ox + x0 - p, oy + y0 - p, hits(i), mp.shape, self.ACCENT_FPS))
            else:
                self.items.append(([M.ink_mask(S.letter_mask(m, size(i)), S.PINK)], ox + x0, oy + y0, hits(i),
                                   m.shape, 0))
        self.flower, self.flower_size = None, 104 * scale
        if acc:                       # the sakura beside the last key word
            for i, m, x0, y0 in made:
                if i == keyed[-1]:
                    self.flower = (ox + x0 + m.shape[1] + 58 * scale, oy + y0 + 30 * scale, when(i) + 0.1)
            with S.inked(flower):
                self.sakura = Sakura()
        # the pictures pop in as their word is sung
        self.pics = [(pc, W / 2 if x0 is None else ox + x0 + pc.shape[1] / 2, oy + y0 + pc.shape[0] / 2, when(i))
                     for i, pc, x0, y0 in placed]

    def draw(self, t: float, arr: np.ndarray) -> np.ndarray:
        for Ks, x, y, hs, shp, bfps in self.items:
            if t < hs[0]:
                continue
            tw = max(h for h in hs if h <= t)      # the latest cut-in: a stuttered word glitches on every hit
            K = Ks[int(t * bfps) % len(Ks)] if bfps else Ks[0]
            k = int((t - tw) * self.fps)
            split = [10, 5, 2][k] if k < 3 else 0
            M.lay(arr, M.rgb_split(K, split) if split else K, x - split, y)
        for pic, cx, cy, tp in self.pics:
            if t < tp:
                continue
            g = M.quint_out((t - tp) / 0.18)           # pops in on the word
            sc = 0.55 + 0.45 * g
            if M.SCALE != 1.0:                           # (a smaller frame: smaller, and where it'd be)
                sc, cx, cy = sc * M.SCALE, cx * M.SCALE, cy * M.SCALE
            h, w = pic.shape[:2]
            im = Image.fromarray(pic.astype(np.uint8), "RGBA").resize((max(1, int(w * sc)), max(1, int(h * sc))),
                                                                     Image.BILINEAR)
            a = np.asarray(im, np.float32)
            x0, y0 = int(round(cx - a.shape[1] / 2)), int(round(cy - a.shape[0] / 2))
            xa, ya = max(0, x0), max(0, y0)
            xb, yb = min(arr.shape[1], x0 + a.shape[1]), min(arr.shape[0], y0 + a.shape[0])
            if xb > xa and yb > ya:
                sub = a[ya - y0:yb - y0, xa - x0:xb - x0]
                al = sub[..., 3:] / 255 * min(1.0, g * 1.6)
                reg = arr[ya:yb, xa:xb].astype(np.float32)
                arr[ya:yb, xa:xb] = (reg + (sub[..., :3] - reg) * al + 0.5).astype(np.uint8)
        if self.flower and t >= self.flower[2]:
            fx, fy, tf = self.flower
            g = M.quint_out((t - tf) / 0.25)
            K = self.sakura.ink(self.flower_size * max(0.05, g), SAKURA_SPIN * t)
            n = K.shape[0]
            M.lay(arr, K, fx - n / 2, fy - n / 2)
        left = self.dur - t
        if left < 3.0 / self.fps:
            arr = M.glitch(arr, 0.4 + 0.3 * (3 - left * self.fps), seed=int(t * 1000))
        return arr


# --------------------------------------------------------------------------
# base scene
# --------------------------------------------------------------------------
class SceneView:
    """A scene's own clock: `lead` seconds of blank + silence (or the hook), then the content.
    Content time 0 is the first frame AND the first sample of its audio; the fade-out ramps
    picture and sound with the same curve."""

    def __init__(self, ctx, spec, index):
        self.ctx, self.spec, self.index = ctx, spec, index
        self.proj: Project = ctx.proj
        plan = ctx.plan
        self.fade_out = float(spec.get("fade_out", plan.get("fade", 0.3)))
        self.fade_in = float(spec.get("fade_in", plan.get("fade_in", 0.05)))
        enter = spec.get("enter", "build")
        self.enter = {"pop": "build", "rise": "build"}.get(enter, enter)      # build | drop | cut
        self.intro_text = spec.get("intro_text") if index == 0 else None
        self.word_times: list[float] = []
        self.stutter_hits: list[float] = []              # when the voice's stutter re-hits the first word
        self.hook = None
        self.lead = 0.0 if index == 0 else float(spec.get("gap", plan.get("gap", 0.4)))
        self.content_dur = 0.0
        self.audio = None
        self.font_path = plan.get("font")
        self.fps = int(plan.get("fps", 60))
        self.bar_sec = self.proj.bars_to_sec(1)
        self.step = self.bar_sec / 16                    # 16th note
        self.elements: list[El] = []
        # the parts' sizes, and the screen's column at its size (centred, like the usual one)
        self.ks = {part: size_of(plan, spec, part) for part in ("title", "credit", "screen", "box")}
        self.inks = {part: colour_of(plan, spec, part) for part in COLOR_PARTS}   # (the screen's: render.build_scenes)
        self.bw = BW if self.ks["screen"] == 1.0 else int(round(BW * self.ks["screen"]))
        self.bx0 = (W - self.bw) // 2
        self.bx1 = self.bx0 + self.bw

    @property
    def duration(self) -> float:
        return self.lead + self.content_dur

    def t(self, k: float) -> float:
        """k sixteenth notes into the scene (0 when the scene drops in whole)."""
        return 0.0 if self.enter in ("drop", "cut") else k * self.step

    def side(self, s: str) -> str:
        return "none" if self.enter in ("drop", "cut") else s

    def build(self):
        pass

    def titles(self, top: float, bottom: float, t0: float) -> list[El]:
        """the title and credit around the screen (top to bottom), at their sizes"""
        return title_layout(self.spec, top, bottom, t0, self.font_path, self.bx0, self.bx1,
                            self.ks["title"], self.ks["credit"], self.inks["title"], self.inks["credit"])

    def prepare(self):
        """Called once the audio and timing are known (render.build_scenes)."""
        if self.intro_text:
            with S.inked(self.inks["hook"]):
                self.hook = Hook(self.intro_text, self.word_times, self.lead, self.fps, self.font_path,
                                 self.spec.get("hook_font"), self.spec.get("hook_color"),
                                 self.spec.get("hook_accent"), self.spec.get("hook_images"),
                                 restrikes=self.stutter_hits, scale=size_of(self.ctx.plan, self.spec, "hook"),
                                 flower=self.inks["flower"])
        self.build()

    def alpha(self, ct: float) -> float:
        """picture (and sound) level from the fade-out; same formula the audio envelope uses"""
        if self.fade_out <= 0:
            return 1.0
        return float(np.clip((self.content_dur - ct) / self.fade_out, 0.0, 1.0))

    def render(self, lt: float) -> np.ndarray:
        if lt < self.lead:
            if self.hook is not None:
                return self.hook.draw(lt, self.ctx.canvas().copy())
            return self.ctx.canvas()
        ct = lt - self.lead
        op = self.alpha(ct)
        arr = self.ctx.canvas().copy()
        for e in self.elements:
            e.draw(ct, arr, op)
        if self.enter == "drop":
            arr = self.drop_fx(ct, arr)
        return arr

    def drop_fx(self, ct: float, arr: np.ndarray) -> np.ndarray:
        """Zoom punch + shake on the drop, a few frames of glitch, then a small bump every bar."""
        f = int(ct * self.fps)
        if f < 3:
            arr = M.glitch(arr, [0.9, 0.55, 0.25][f], seed=991 + f)
        if ct < 0.4:
            d = 1 - M.expo_out(ct / 0.4)
            rng = np.random.default_rng(f + 5)
            return M.punch(arr, 1 + 0.075 * d, *(rng.normal(0, 9 * d, 2)))
        tb = ct % self.bar_sec
        if tb < 0.25:
            return M.punch(arr, 1 + 0.014 * math.exp(-tb / 0.07))
        return arr


# --------------------------------------------------------------------------
# playlist: one strip per track
# --------------------------------------------------------------------------
class Row(El):
    def __init__(self, view, strip_K, y, t0, side):
        self.v, self.K, self.y, self.t0, self.side = view, strip_K, y, t0, side

    def draw(self, ct, arr, op):
        if ct < self.t0:
            return
        v = self.v
        sx = v.scroll(ct)
        K = self.K[:, sx:sx + v.bw]
        x, blur = slide_x(ct, self.t0, v.bx0, v.bw, self.side, v.fps)
        M.lay(arr, K, x, self.y, op, blur)


class Playhead(El):
    def __init__(self, x, y0, y1, t0):
        self.x, self.y0, self.y1, self.t0 = x, y0, y1, t0
        self.K = np.empty((y1 - y0, 2, 3), F32)
        self.K[:] = DEEP_K

    def draw(self, ct, arr, op):
        if ct >= self.t0:
            M.lay(arr, self.K, self.x, self.y0, op * 0.85)


class PlaylistView(SceneView):
    def __init__(self, ctx, spec, index):
        super().__init__(ctx, spec, index)
        p = self.proj
        tr = spec.get("tracks", "all")
        if tr == "all" or not tr:
            used = p.used_tracks()
            self.tracks = sorted(used) if used else [0]
        else:
            self.tracks = list(tr)
        self.vis_bars = float(spec.get("visible_bars", 3))
        self.ppb = self.bw / self.vis_bars
        self.ph_frac = float(spec.get("playhead", 0.33))
        self.start_bar = float(spec.get("start_bar", 0))
        self.bars = float(spec["bars"])
        self.b0 = math.floor(self.start_bar - self.vis_bars)
        self.b1 = math.ceil(self.start_bar + self.bars + self.vis_bars)
        n = len(self.tracks)
        k = self.ks["screen"]
        self.gap = 10 if n <= 12 else 9
        if k != 1.0:
            self.gap = max(2, int(round(self.gap * k)))
        self.rh = int(np.clip((560 * k - (n - 1) * self.gap) / max(n, 1), 12 * k, 36 * k))
        self.block_h = n * self.rh + (n - 1) * self.gap
        self.top = int(CENTER_Y - self.block_h / 2)
        self.strips = [self._strip(t) for t in self.tracks]

    def scroll(self, ct: float) -> int:
        cur = self.start_bar + ct / self.bar_sec
        left = cur - self.ph_frac * self.vis_bars
        sx = int(round((left - self.b0) * self.ppb))
        return max(0, min(self.strips[0].shape[1] - self.bw, sx))

    def _bx(self, bar: float) -> float:
        return (bar - self.b0) * self.ppb

    def _strip(self, track: int) -> np.ndarray:
        p = self.proj
        tpb = p.ticks_per_bar
        sw = int(math.ceil((self.b1 - self.b0) * self.ppb)) + 2
        K = np.zeros((self.rh, sw, 3), F32)
        own = clip_colours(self.ctx.plan)
        for clip in p.clips:
            if clip.track != track:
                continue
            cb0, cb1 = clip.pos / tpb, (clip.pos + clip.length) / tpb
            if cb1 < self.b0 or cb0 > self.b1:
                continue
            x0, x1 = int(round(self._bx(cb0))) + 2, int(round(self._bx(cb1))) - 2
            if x1 - x0 < 3 or x1 <= 0 or x0 >= sw:        # (one that ends right at the strip's edge too)
                continue
            body = np.ones((self.rh, x1 - x0), F32)
            if clip.kind == "pattern":
                self._pattern(body, clip)
            else:
                self._audio(body, clip)
            a, b = max(0, x0), min(sw, x1)
            K[:, a:b] = S.block(1 - body, color=own.get(p.clip_name(clip)))[:, a - x0:b - x0]
        return K

    def _pattern(self, body, clip):
        """notes cut out of the clip in white"""
        p = self.proj
        pat = p.patterns.get(clip.ref)
        if not pat or not pat.notes:
            return
        tpb = p.ticks_per_bar
        bh = body.shape[0]
        lo = min(n.key for n in pat.notes)
        hi = max(n.key for n in pat.notes)
        span = hi - lo
        th = 2 if bh < 24 else 3
        loop = pat.length_ticks()
        loop = int(math.ceil(loop / tpb) * tpb) if loop else clip.length
        off = 0 if math.isnan(clip.start_off) or clip.start_off < 0 else clip.start_off
        ppt = self.ppb / tpb
        rep = 0
        while rep * loop < clip.length + off and loop > 0:
            for n in pat.notes:
                t = n.pos + rep * loop - off
                if t < 0 or t >= clip.length:
                    continue
                y = int(4 + (hi - n.key) / span * (bh - 8 - th)) if span else int(bh / 2 - 1)
                x = int(t * ppt)
                x2 = int(min(clip.length, t + max(n.length, tpb // 32)) * ppt)
                body[y:y + th, max(0, x):max(x + 3, x2 - 1)] = 0
            rep += 1

    def _audio(self, body, clip):
        a = self.ctx.sample_for(clip.ref)
        if a is None:
            return
        p = self.proj
        start = clip_start(p, clip)
        dur = p.ticks_to_sec(clip.length)
        seg = mono_of(a[int(start * SR):int((start + dur) * SR)])
        cw = body.shape[1]
        ncols = min(cw, int(round(len(seg) / SR / dur * cw))) if dur > 0 else 0
        if ncols <= 0 or body.shape[0] <= 4:
            return
        pk, rms = wave_cols(seg, ncols)
        body[2:-2, :ncols] *= 1 - clip_wave(pk, rms, clip_ref(pk), body.shape[0] - 4)

    def build(self):
        n = len(self.tracks)
        k = 1.0 if n <= 10 else 0.5
        self.elements = []
        for i, strip in enumerate(self.strips):
            y = self.top + i * (self.rh + self.gap)
            self.elements.append(Row(self, strip, y, self.t(i * k), self.side("right")))
        t_end = self.t((n - 1) * k) + SLIDE * 0.6
        self.elements.append(Playhead(self.bx0 + int(self.ph_frac * self.bw), self.top - 10,
                                      self.top + self.block_h + 10, 0 if self.enter == "drop" else t_end))
        words = self.titles(self.top, self.top + self.block_h, self.t(2))
        self.elements += words
        kt = self.ks["title"]
        if self.spec.get("flower"):
            y0 = self.top - float(self.spec.get("title_gap", 26))          # level with the title
            fsz = 92 if kt == 1.0 else int(round(92 * kt))
            right = self.bx0 + max(self.bw, TEXT_MIN)                       # the title's far end
            with S.inked(self.inks["flower"]):
                self.elements.append(Flower(right - 34 * kt, y0 - 36 * kt, fsz, self.t(4), self.fps, self.side("right")))
        self.box = None
        if self.spec.get("visualizer") and self.audio is not None:
            from .titles import WaveBox
            mono = np.asarray(self.audio, np.float32).mean(1)
            bottom = self.top + self.block_h
            under = bottom + 100                            # below the credit
            kb = self.ks["box"]
            cy = under + (H - under) / 2
            # (a big credit or box: the box keeps clear of the words under the screen, and on the page)
            half = 85 * kb
            below = [w.y + w.h for w in words if isinstance(w, Label) and w.y > bottom]
            if below and cy - half < max(below) + 24:
                cy = max(below) + 24 + half
            cy = min(cy, H - 24 - half)
            with S.inked(self.inks["box"]):
                self.box = WaveBox(mono, W / 2, cy, color=S.PINK,
                                   delay=0.0 if self.enter in ("drop", "cut") else 0.25, k=kb)
            self.elements.append(Visualizer(self.box))


# --------------------------------------------------------------------------
# piano roll: notes + a tiny gray keyboard
# --------------------------------------------------------------------------
class Notes(El):
    def __init__(self, view, roll, t0, side):
        self.v, self.r, self.t0, self.side = view, roll, t0, side
        self.deep = DEEP_K                     # what's playing: the screen's deeper shade

    def draw(self, ct, arr, op):
        if ct < self.t0:
            return
        v, r = self.v, self.r
        sx = v.scroll(ct)
        if M.SCALE != 1.0:
            self._draw_scaled(ct, arr, op, sx)
            return
        K = r.K[:, sx:sx + v.nw].copy()
        tick = (v.start_bar + ct / v.bar_sec) * v.proj.ticks_per_bar
        for s, ln, key, x0, y0, w0 in r.boxes:
            if s <= tick < s + ln:
                a, b = max(0, x0 - sx), min(v.nw, x0 - sx + w0)
                if b > a:
                    K[y0:y0 + r.row - 2, a:b] = self.deep
        x, blur = slide_x(ct, self.t0, v.nx, v.nw, self.side, v.fps)
        M.lay(arr, K, x, r.top, op, blur)

    def _draw_scaled(self, ct, arr, op, sx):
        """draw() on a smaller frame (motion.SCALE): the window cut from the lane shrunk once, the
        notes that are playing coloured in on it at that size"""
        v, r, k = self.v, self.r, M.SCALE
        K = M.at_scale(r.K[:, sx:sx + v.nw], k)[0].copy()
        tick = (v.start_bar + ct / v.bar_sec) * v.proj.ticks_per_bar
        for s, ln, key, x0, y0, w0 in r.boxes:
            if s <= tick < s + ln:
                a, b = max(0, x0 - sx), min(v.nw, x0 - sx + w0)
                if b > a:
                    K[int(round(y0 * k)):int(round((y0 + r.row - 2) * k)), int(round(a * k)):int(round(b * k))] = self.deep
        x, blur = slide_x(ct, self.t0, v.nx, v.nw, self.side, v.fps)
        M.lay(arr, K, x, r.top, op, blur, ready=True)


class Keys(El):
    def __init__(self, view, roll, t0, side):
        self.v, self.r, self.t0, self.side = view, roll, t0, side
        self._cache = {}

    def draw(self, ct, arr, op):
        if ct < self.t0:
            return
        v, r = self.v, self.r
        tick = (v.start_bar + ct / v.bar_sec) * v.proj.ticks_per_bar
        active = frozenset(k for s, ln, k in r.notes if s <= tick < s + ln)
        if active not in self._cache:
            self._cache[active] = r.keyboard(active)
        x, blur = slide_x(ct, self.t0, v.bx0, v.kw, self.side, v.fps)
        M.lay(arr, self._cache[active], x, r.top, op, blur)


ROLL_H = 600             # px a piano roll may take
ROLLS_H = 780            # ...and several stacked, all lanes together (each still gets room for its notes)
ROLL_GAP = 46            # px between the lanes


class Roll:
    """one pattern's lane in a piano roll scene: its notes where the playlist plays them over the
    scene's bars (or looped from the scene's start if it isn't in the playlist), its own keyboard
    range, its place on the page"""

    def __init__(self, view, pat, chans, budget: float, min_row: float, max_row: float = 18):
        p = view.proj
        tpb = p.ticks_per_bar
        self.v, self.pat = view, pat
        notes = []
        clips = [c for c in p.clips if c.kind == "pattern" and c.ref == pat.id and not c.muted]
        loop = pat.length_ticks()
        loop = int(math.ceil(loop / tpb) * tpb) if loop else tpb * 4
        if not clips:
            clips = [type("C", (), {"pos": int(view.start_bar * tpb), "length": int(view.bars * tpb + loop),
                                    "start_off": math.nan})()]
        for c in clips:
            if (c.pos + c.length) / tpb < view.b0 or c.pos / tpb > view.b1:
                continue
            off = 0 if math.isnan(c.start_off) or c.start_off < 0 else c.start_off
            rep = 0
            while rep * loop < c.length + off:
                for n in pat.notes:
                    if n.channel not in chans:
                        continue
                    t = n.pos + rep * loop - off
                    if 0 <= t < c.length:
                        notes.append((c.pos + t, max(n.length, tpb // 16), n.key))
                rep += 1
        self.notes = notes
        keys = [n.key for n in pat.notes if n.channel in chans] or [60]
        lo, hi = min(keys) - 3, max(keys) + 3
        while hi - lo < 24:
            lo -= 1
            hi += 1
        self.lo, self.hi = lo, hi
        self.acc = ACC_K                       # the keys that are down: the screen's colour
        nk = hi - lo + 1
        self.row = int(np.clip(budget / nk, min_row, max_row))
        self.h = self.row * nk
        self.top = 0
        self._render()

    def _ky(self, key):
        return (self.hi - key) * self.row

    def _render(self):
        v = self.v
        tpb = v.proj.ticks_per_bar
        sw = int(math.ceil((v.b1 - v.b0) * v.ppb)) + 2
        K = np.zeros((self.h, sw, 3), F32)
        self.boxes = []
        for start, length, key in self.notes:
            x0 = int(round(v._bx(start / tpb))) + 1
            x1 = int(round(v._bx((start + length) / tpb))) - 1
            if x1 < 0 or x0 > sw:
                continue
            y = self._ky(key) + 1
            w0 = max(3, x1 - x0)
            a, b = max(0, x0), min(sw, x0 + w0)
            if b > a:
                K[y:y + self.row - 2, a:b] = S.block(None, self.row - 2, w0)[:, a - x0:b - x0]
            self.boxes.append((start, length, key, x0, y, w0))
        self.K = K

    def keyboard(self, active):
        kw = self.v.kw
        K = np.empty((self.h, kw, 3), F32)
        kw_ink, kb_ink, pk = M.ink(S.KEY_WHITE), M.ink(S.KEY_BLACK), self.acc
        K[:] = kw_ink
        bx = int(kw * 0.6)
        for key in range(self.lo, self.hi + 1):
            y = self._ky(key)
            if not S.is_black(key) and key in active:
                K[y:y + self.row] = pk
            if key % 12 in (5, 0):                                   # E|F and B|C meet flat
                K[y + self.row - 1:y + self.row] = 0
        for key in range(self.lo, self.hi + 1):
            if S.is_black(key):
                y = self._ky(key)
                K[y + self.row // 2:y + self.row // 2 + 1, bx:] = 0      # white-key seam behind it
                K[y + 1:y + self.row - 1, :bx] = pk if key in active else kb_ink
        return K


def scene_patterns(spec: dict) -> list[int]:
    """the patterns a piano roll scene shows: "patterns": [ids] (stacked, top to bottom), or the one
    "pattern" """
    ids = spec.get("patterns")
    if isinstance(ids, list) and ids:
        return [int(i) for i in ids]
    return [int(spec["pattern"])]


class PianoRollView(SceneView):
    """FL's piano roll: one pattern, or several stacked (each its own lane and keyboard), scrolling
    together under one title. "channels" picks which sounds' notes show (all of each pattern's by
    default)."""

    def __init__(self, ctx, spec, index):
        super().__init__(ctx, spec, index)
        p = self.proj
        pats = [p.patterns[i] for i in scene_patterns(spec) if i in p.patterns]
        if not pats:
            raise ValueError(f"scene {index + 1}: pattern {scene_patterns(spec)} isn't in the project")
        want = set(spec.get("channels") or [])
        self.start_bar = float(spec.get("start_bar", 0))
        self.bars = float(spec["bars"])
        self.vis_bars = float(spec.get("visible_bars", 2))
        self.ph_frac = float(spec.get("playhead", 0.3))
        k = self.ks["screen"]
        self.kw = 44 if k == 1.0 else int(round(44 * k))
        self.nx = self.bx0 + self.kw + (10 if k == 1.0 else int(round(10 * k)))
        self.nw = self.bx1 - self.nx
        self.ppb = self.nw / self.vis_bars
        self.b0 = math.floor(self.start_bar - self.vis_bars)
        self.b1 = math.ceil(self.start_bar + self.bars + self.vis_bars)
        n = len(pats)
        self.lane_gap = ROLL_GAP if k == 1.0 else int(round(ROLL_GAP * k))
        budget = ROLL_H * k if n == 1 else (ROLLS_H * k - self.lane_gap * (n - 1)) / n
        self.rolls = []
        for pat in pats:
            chans = (want & pat.channels()) or pat.channels()
            self.rolls.append(Roll(self, pat, chans, budget, (9 if n == 1 else 6) * k, 18 * k))
        self.h = sum(r.h for r in self.rolls) + self.lane_gap * (n - 1)
        self.top = int(CENTER_Y - self.h / 2)
        y = self.top
        for r in self.rolls:
            r.top = y
            y += r.h + self.lane_gap
        self.pat = pats[0]

    def _bx(self, bar):
        return (bar - self.b0) * self.ppb

    def scroll(self, ct):
        cur = self.start_bar + ct / self.bar_sec
        left = cur - self.ph_frac * self.vis_bars
        sx = int(round((left - self.b0) * self.ppb))
        return max(0, min(self.rolls[0].K.shape[1] - self.nw, sx))

    def build(self):
        n = len(self.rolls)
        px = self.nx + int(self.ph_frac * self.nw)
        self.elements = []
        for i, r in enumerate(self.rolls):            # each lane slides in a sixteenth after the one above
            self.elements += [Notes(self, r, self.t(i), self.side("right")),
                              Keys(self, r, self.t(1 + i), self.side("left"))]
        self.elements += [Playhead(px, r.top - 10, r.top + r.h + 10, self.t(2 + n)) for r in self.rolls]
        self.elements += self.titles(self.top, self.top + self.h, self.t(1 + n))


# --------------------------------------------------------------------------
# sample view: the whole loop + a close-up that scrolls
# --------------------------------------------------------------------------
class WaveStrip(El):
    def __init__(self, view, kind, y, h, t0, side):
        self.v, self.kind, self.y, self.h, self.t0, self.side = view, kind, y, h, t0, side

    def draw(self, ct, arr, op):
        if ct < self.t0:
            return
        v = self.v
        frac = min(1.0, ct / max(v.content_dur, 1e-3))
        if M.SCALE != 1.0:
            self._draw_scaled(ct, arr, op, frac)
            return
        if self.kind == "all":
            px = int(frac * v.bw)
            K = v.unplayed.copy()
            K[:, :px] = v.played[:, :px]
            w = min(3, v.bw - px)                   # the playhead runs off the right edge at the end
            if w > 0:
                K[:, px:px + w] = v.cursor[:, :w]
        else:
            c = int(frac * v.zoom.shape[1])
            sx = c - v.bw // 2
            K = np.zeros((self.h, v.bw, 3), F32)
            a, b = max(0, sx), min(v.zoom.shape[1], sx + v.bw)
            if b > a:
                K[:, a - sx:b - sx] = v.zoom[:, a:b]
            K[:, v.bw // 2:v.bw // 2 + 3] = v.cursor[:self.h]
        x, blur = slide_x(ct, self.t0, v.bx0, v.bw, self.side, v.fps)
        M.lay(arr, K, x, self.y, op, blur)

    def _draw_scaled(self, ct, arr, op, frac):
        """draw() on a smaller frame (motion.SCALE), put together from the strips shrunk once"""
        v, k = self.v, M.SCALE
        cur = M.fitted(v.cursor, k)
        if self.kind == "all":
            px = int(frac * v.bw)
            K = M.fitted(v.unplayed, k).copy()
            pxs = int(round(px * k))
            K[:, :pxs] = M.fitted(v.played, k)[:, :pxs]
            w = min(3, v.bw - px)
            wc = min(max(1, int(round(w * k))), K.shape[1] - pxs, cur.shape[1])
            if w > 0 and wc > 0:
                K[:, pxs:pxs + wc] = cur[:K.shape[0], :wc]
        else:
            Z = M.fitted(v.zoom, k)
            bw = max(1, int(round(v.bw * k)))
            sx = int(round((int(frac * v.zoom.shape[1]) - v.bw // 2) * k))
            K = np.zeros((Z.shape[0], bw, 3), F32)
            a, b = max(0, sx), min(Z.shape[1], sx + bw)
            if b > a:
                K[:, a - sx:b - sx] = Z[:, a:b]
            c = int(round((v.bw // 2) * k))
            K[:, c:c + cur.shape[1]] = cur[:K.shape[0], :bw - c]
        x, blur = slide_x(ct, self.t0, v.bx0, v.bw, self.side, v.fps)
        M.lay(arr, K, x, self.y, op, blur, ready=True)


class WaveformView(SceneView):
    def __init__(self, ctx, spec, index, display_audio: np.ndarray):
        super().__init__(ctx, spec, index)
        k, bw = self.ks["screen"], self.bw
        self.ha, self.hz, self.g = (132, 78, 14) if k == 1.0 else (int(round(132 * k)), int(round(78 * k)),
                                                                   int(round(14 * k)))
        self.h = self.ha + self.g + self.hz
        self.top = int(CENTER_Y - self.h / 2)
        a = display_audio
        pk, rms = wave_cov(a, bw, self.ha)
        bars = float(spec["bars"])
        grid = np.zeros(bw, F32)
        for beat in range(1, int(bars * 4)):
            grid[int(beat / (bars * 4) * bw)] = 0.10 if beat % 4 else 0.22
        cut = np.maximum(pk * 0.5, rms)
        self.played = S.block(np.maximum(cut, grid[None]))
        self.unplayed = S.block(np.maximum(cut * 0.45, grid[None]))
        self.cursor = S.block(np.ones((self.ha, 3), F32))         # the play line: cut out, or drawn
        secs = len(a) / SR
        zw = int(max(bw * 2, secs / max(self.bar_sec / 2, 1e-3) * bw))
        zpk, zrms = wave_cov(a, zw, self.hz, gain=0.9)
        self.zoom = S.block(np.maximum(zpk * 0.5, zrms))

    def build(self):
        self.elements = [WaveStrip(self, "all", self.top, self.ha, self.t(0), self.side("right")),
                         WaveStrip(self, "zoom", self.top + self.ha + self.g, self.hz, self.t(2),
                                   self.side("right"))]
        self.elements += self.titles(self.top, self.top + self.h, self.t(3))
