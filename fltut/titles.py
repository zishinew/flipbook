"""2D layer around a 3D shot, laid out like the user's own videos: the 3D playlist as a big,
centered picture inset with white padding around it, a small centered title over it in the osunn
wordmark's type (Geist 720, tight, with its dry-brush edge), the user's sakura turning in the
corner, sakura petals drifting over the page, a pink box at the bottom with the waveform running
through it, and a touch of lens fringing so the frame reads as one camera."""
from __future__ import annotations

import os
from functools import lru_cache

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from . import boil as B
from . import style as S
from .audio import SR
from .stage3d import FONT as GEIST, SAKURA_SHADOW, petal_image

W, H = 1080, 1920
PINK = np.array(S.PINK, np.float32)          # the plan's accent (see style.set_look)
PLUM = np.array([60, 10, 27], np.float32)
VIEW_Y = 390                     # top of the 3D picture
VIEW_SIZE = (984, 1110)          # the 3D picture, inset with padding like the user's video.mp4
BOX = PINK                       # the visualizer's box: the same pink as the title and petals


@S.on_change
def _recolor():
    global PINK, BOX
    PINK = BOX = np.array(S.PINK, np.float32)

DECAL = (150, 200)               # the corner sakura's center

FONTS = {                        # name -> (path, collection index[, weight])
    "osunn": (GEIST, 0, 720),
    "osunn credit": (GEIST, 0, 600),
    "new york": ("/System/Library/Fonts/NewYork.ttf", 0),
    "new york italic": ("/System/Library/Fonts/NewYorkItalic.ttf", 0),
    "didot italic": ("/System/Library/Fonts/Supplemental/Didot.ttc", 1),
    "bodoni italic": ("/System/Library/Fonts/Supplemental/Bodoni 72.ttc", 1),
    "big caslon": ("/System/Library/Fonts/Supplemental/BigCaslon.ttf", 0),
    "baskerville italic": ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 2),
    "avenir condensed": ("/System/Library/Fonts/Avenir Next Condensed.ttc", 5),
    "futura": ("/System/Library/Fonts/Supplemental/Futura.ttc", 0),
    "snell roundhand": ("/System/Library/Fonts/Supplemental/SnellRoundhand.ttc", 0),
    "pavisek": ("~/Library/Fonts/Pavisek.ttf", 0),
}


def expo_out(p: float) -> float:
    p = min(1.0, max(0.0, p))
    return 1.0 if p >= 1 else 1 - 2 ** (-10 * p)


@lru_cache(maxsize=32)
def _font(name: str, px: int):
    path, idx, *wght = FONTS[name]
    f = ImageFont.truetype(os.path.expanduser(path), px, index=idx)
    if wght:
        f.set_variation_by_axes(wght)
    return f


def _mask(text: str, font: str, px: int, track: float):
    f = _font(font, px)
    asc, desc = f.getmetrics()
    adv = [f.getlength(c) + track * px for c in text]
    pad = px // 2
    w = int(sum(adv)) + 2 * pad
    h = asc + desc + 2 * pad
    im = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(im)
    x = pad
    for c, a in zip(text, adv):
        d.text((x, pad), c, font=f, fill=255)
        x += a
    return np.asarray(im, np.float32) / 255


def _boil(m: np.ndarray, seed: int, amp: float, scale: int) -> np.ndarray:
    """the mask pushed around by a smooth random field: one 'drawing' of a hand-boiled line"""
    return B.warp(m, seed, amp, scale)


def _specks(shape, seed: int, spread: float = 0.17, mix: float = 1.0) -> np.ndarray:
    """where the paint skipped: fine noise, mostly 1, dropping toward 0 in small specks (the osunn
    wordmark's feTurbulence 0.75 + feColorMatrix -3.2 R + 3.02)"""
    rng = np.random.default_rng(seed)
    n = rng.standard_normal(shape).astype(np.float32)
    n = (4 * n + np.roll(n, 1, 0) + np.roll(n, -1, 0) + np.roll(n, 1, 1) + np.roll(n, -1, 1)) / 8   # a touch of blur
    r = 0.5 + n / (n.std() + 1e-6) * spread              # spread like a one-octave fractal noise
    return 1 - mix * (1 - np.clip(3.02 - 3.2 * r, 0, 1))


class InkText:
    """centered text in one solid color with the osunn wordmark's dry-brush edge: a slight wobble
    and a few specks where the paint skipped. Optionally boils (several drawings cycled)."""

    def __init__(self, text: str, font: str, px: int, cx: float, cy: float, color=None, track: float = 0.0,
                 drawings: int = 1, fps_boil: int = 12, shadow=PLUM, shadow_alpha: float = 0.16, seed: int = 0):
        m = _mask(text, font, px, track) if text else np.zeros((2, 2), np.float32)
        h, w = m.shape
        self.color = np.asarray(PINK if color is None else color, np.float32)
        cols = np.where(m.max(0) > 0.1)[0]
        rows = np.where(m.max(1) > 0.1)[0]
        a, b = (cols.min(), cols.max()) if len(cols) else (0, 1)
        r0, r1 = (rows.min(), rows.max()) if len(rows) else (0, 1)
        self.ox = int(round(cx - (a + b) / 2))
        self.oy = int(round(cy - (r0 + r1) / 2))
        # the site's wobble: displacement 3.5 at ~0.035 cycles/px, on an ~84-150 px wordmark
        amp = max(0.9, B.TEXT_AMP * px)                  # ~2 px of wobble on an ~84 px wordmark
        grain = max(6, int(0.33 * px))
        self.frames = [_boil(m, seed * 7 + d, amp, grain) * _specks(m.shape, seed * 11 + d) for d in range(drawings)]
        self.shadows = [np.asarray(Image.fromarray((fm * 255).astype(np.uint8)).filter(
            ImageFilter.GaussianBlur(max(2, px * 0.09))), np.float32) / 255 * shadow_alpha for fm in self.frames]
        self.shadow = None if shadow is None else np.asarray(shadow, np.float32)
        self.fps_boil = fps_boil
        self.h, self.w = h, w

    def draw(self, f: np.ndarray, t: float, op: float = 1.0, dy: float = 0.0):
        if op <= 0.01:
            return
        k = int(t * self.fps_boil) % len(self.frames)
        m, sh = self.frames[k], self.shadows[k]
        y0 = self.oy + int(round(dy))
        x0 = self.ox
        ya, yb = max(0, y0), min(f.shape[0], y0 + self.h)
        xa, xb = max(0, x0), min(f.shape[1], x0 + self.w)
        if yb <= ya or xb <= xa:
            return
        if self.shadow is not None:                  # soft shadow a couple of px down
            sy = max(2, self.h // 40)
            ys0, ys1 = max(0, ya + sy), min(f.shape[0], yb + sy)
            reg = f[ys0:ys1, xa:xb]
            sub = sh[ys0 - sy - y0:ys1 - sy - y0, xa - x0:xb - x0]
            reg += (self.shadow - reg) * (sub * op)[..., None]
        reg = f[ya:yb, xa:xb]
        reg += (self.color - reg) * (m[ya - y0:yb - y0, xa - x0:xb - x0] * op)[..., None]


def _paste(f: np.ndarray, rgba: np.ndarray, x0: int, y0: int, op: float = 1.0):
    """alpha-composite an RGBA array onto f at (x0, y0), clipped to the frame"""
    h, w = rgba.shape[:2]
    xa, ya = max(0, x0), max(0, y0)
    xb, yb = min(f.shape[1], x0 + w), min(f.shape[0], y0 + h)
    if xb <= xa or yb <= ya:
        return
    sub = rgba[ya - y0:yb - y0, xa - x0:xb - x0].astype(np.float32)
    al = sub[..., 3:4] / 255 * op
    f[ya:yb, xa:xb] += (sub[..., :3] - f[ya:yb, xa:xb]) * al


class PagePetals:
    """sakura petals in the pink drifting down over the page: each falls, sways, turns, and flips
    (squashed to its edge and back)"""

    def __init__(self, n: int = 14, seed: int = 3):
        rng = np.random.default_rng(seed)
        spr = petal_image(96, base=S.ACCENT, tip=S.ACCENT)
        self.front = [Image.fromarray(d) for d in B.sprite_drawings(spr, seed)]      # boiled like the page
        self.back = [im.transpose(Image.FLIP_LEFT_RIGHT) for im in self.front]
        self.p = [dict(x=rng.uniform(-40, W), y=rng.uniform(-200, H), vy=rng.uniform(70, 150),
                       vx=rng.uniform(15, 45), amp=rng.uniform(25, 70), fs=rng.uniform(0.25, 0.6),
                       ff=rng.uniform(0.4, 1.1), ph=rng.uniform(0, 6.28), size=rng.uniform(20, 40),
                       rot=rng.uniform(0, 360), spin=rng.choice([-1, 1]) * rng.uniform(30, 90)) for _ in range(n)]

    def draw(self, f: np.ndarray, t: float, op: float = 1.0):
        if op <= 0.01:
            return
        for q in self.p:
            y = (q["y"] + q["vy"] * t) % (H + 240) - 120
            x = (q["x"] + q["vx"] * t + q["amp"] * np.sin(2 * np.pi * q["fs"] * t + q["ph"])) % (W + 80) - 40
            c = np.cos(2 * np.pi * q["ff"] * t + q["ph"])
            spr = (self.front if c >= 0 else self.back)[B.index(t)]
            s = q["size"] * spr.height / 96               # the drawings carry padding for the wobble
            im = spr.resize((max(2, int(s * 0.72 * max(0.08, abs(c)))), int(s)), Image.BILINEAR)
            im = im.rotate(q["rot"] + q["spin"] * t, resample=Image.BICUBIC, expand=True)
            a = np.asarray(im)
            _paste(f, a, int(x) - a.shape[1] // 2, int(y) - a.shape[0] // 2, op)


class WaveBox:
    """the visualizer: a flat pink box at the bottom of the page with the music's waveform running
    through it as one jagged white line (the last quarter second, scrolling in from the right),
    settling flat toward the box's ends"""

    SS = 3

    def __init__(self, mono: np.ndarray, cx: float, cy: float, w: int = 560, h: int = 170,
                 color=None, span: float = 0.5, gain: float = 0.95, delay: float = 0.25, k: float = 1.0):
        """k: the whole box (its line, border and drop-in too) k times its size, still centred on (cx, cy)"""
        self.k = k
        m = np.asarray(mono, np.float32)
        # the top end only (the mix minus a ~0.6 ms moving average): hats, snares and the edges of
        # every hit, so the line is spiky and alive instead of riding the 808 at full scale
        k = 30
        c = np.concatenate([[0.0], np.cumsum(m, dtype=np.float64)])
        avg = np.empty_like(m)
        avg[k // 2:len(m) - k // 2] = ((c[k:] - c[:-k]) / k)[:len(m) - 2 * (k // 2)]
        avg[:k // 2], avg[len(m) - k // 2:] = m[:k // 2], m[len(m) - k // 2:]
        self.mono = m - avg
        self.peak = float(np.percentile(np.abs(self.mono), 99.8)) or 1.0
        k = self.k
        self.dw, self.dh = (w, h) if k == 1.0 else (max(1, int(round(w * k))), max(1, int(round(h * k))))
        self.drop = 60 * k                                     # px it drops in from
        self.x0, self.y0 = int(round(cx - self.dw / 2)), int(round(cy - self.dh / 2))
        self.w, self.h, self.span, self.gain = w, h, span, gain
        self.color = np.asarray(BOX if color is None else color, np.float32)
        self.delay = delay
        self.inset = 26
        self.n = (w - 2 * self.inset) // 2
        u = np.linspace(0, 1, self.n)
        self.fade = np.clip(np.minimum(u, 1 - u) / 0.16, 0, 1)
        self.fade = self.fade * self.fade * (3 - 2 * self.fade)

    def _line(self, t):
        """zigzag between each column's highest and lowest sample: the dense, spiky look of a
        zoomed-out waveform drawn as one line"""
        s1 = int(t * SR)
        s0 = s1 - int(self.span * SR)
        seg = self.mono[max(0, s0):max(0, s1)]
        need = self.n * 8
        if len(seg) < need:
            seg = np.concatenate([np.zeros(need - len(seg), np.float32), seg])
        cols = np.array_split(seg, self.n)
        hi = np.array([c.max() for c in cols], np.float32)
        lo = np.array([c.min() for c in cols], np.float32)
        v = np.where(np.arange(self.n) % 2 == 0, hi, lo) / self.peak
        return np.tanh(v * 1.2) * self.gain * self.fade

    def draw(self, f, t, op: float = 1.0, origin=(0, 0), s: float = 1.0):
        """f: the float frame, or just the part of it from `origin` (x, y) that holds the box's rows
        (its top up to 60 px below it, as it drops in). s: f is a frame s times the full size"""
        g = expo_out((t - self.delay) / 0.45) * op
        if g <= 0.01:
            return
        if s != 1.0 or self.k != 1.0:
            self._draw_scaled(f, t, g, origin, s)
            return
        x0, w, h = self.x0 - origin[0], self.w, self.h
        y0 = self.y0 - origin[1] + int(round((1 - g) * 60))   # the box drops in from below
        # filled / mono: a solid box, the wave cut out in white; outline: the box's border and the wave
        # in the colour on white; tint: a pale box, the wave and border in the colour
        c = self.color
        fill, wave = {"outline": (np.full(3, 255, np.float32), c),
                      "tint": (c + (255 - c) * 0.72, c)}.get(S.LOOK, (c, np.full(3, 255, np.float32)))
        reg = f[y0:y0 + h, x0:x0 + w]
        reg += (fill - reg) * g
        if S.LOOK in ("outline", "tint"):
            e = S.edge(h, w, 3 if S.LOOK == "outline" else 2)
            reg += (c - reg) * (e * g)[..., None]
        ss = self.SS
        amp = (h / 2 - 22) * g
        y = h / 2 - self._line(t) * amp
        xs = self.inset + np.arange(self.n) * 2
        im = Image.new("L", (w * ss, h * ss), 0)
        ImageDraw.Draw(im).line([(x * ss, yy * ss) for x, yy in zip(xs, y)], fill=255, width=int(1.6 * ss),
                                joint="curve")
        m = np.asarray(im.resize((w, h), Image.BOX), np.float32) / 255
        reg += (wave - reg) * (m * g)[..., None]

    def _draw_scaled(self, f, t, g, origin, s):
        """draw() on a frame s times the full size (and the box k times its own): the same box, line
        and wave, at that size"""
        q = s * self.k
        w, h = max(1, int(round(self.w * q))), max(1, int(round(self.h * q)))
        x0 = int(round(self.x0 * s)) - origin[0]
        y0 = int(round((self.y0 + int(round((1 - g) * self.drop))) * s)) - origin[1]
        c = self.color
        fill, wave = {"outline": (np.full(3, 255, np.float32), c),
                      "tint": (c + (255 - c) * 0.72, c)}.get(S.LOOK, (c, np.full(3, 255, np.float32)))
        reg = f[y0:y0 + h, x0:x0 + w]
        h, w = reg.shape[:2]
        if h <= 0 or w <= 0:
            return
        reg += (fill - reg) * g
        if S.LOOK in ("outline", "tint"):
            e = S.edge(h, w, max(1, int(round((3 if S.LOOK == "outline" else 2) * q))))
            reg += (c - reg) * (e * g)[..., None]
        ss = self.SS
        amp = (self.h / 2 - 22) * g * q
        y = h / 2 - self._line(t) * amp
        xs = (self.inset + np.arange(self.n) * 2) * q
        im = Image.new("L", (w * ss, h * ss), 0)
        ImageDraw.Draw(im).line([(x * ss, yy * ss) for x, yy in zip(xs, y)], fill=255,
                                width=max(1, int(1.6 * ss * q)), joint="curve")
        m = np.asarray(im.resize((w, h), Image.BOX), np.float32) / 255
        reg += (wave - reg) * (m * g)[..., None]


class PageBoil:
    """the hand-drawn pass over the whole page: everything wobbles a little, redrawn a few times a
    second (a light boil), and every inked pixel gets the dry-brush specks where the paint
    skipped, like the osunn wordmark"""

    def __init__(self, drawings: int = B.DRAWINGS, amp: float = B.PAGE_AMP, grain: int = B.PAGE_GRAIN,
                 fps: int = B.FPS, seed: int = 21, calm=None, calm_specks: float = B.VIEW_SPECKS):
        """calm: (x0, y0, x1, y1), a region whose specks are lighter (the FL picture)"""
        self.fps = fps
        mix = np.full((H, W), B.PAGE_SPECKS, np.float32)
        if calm is not None:
            x0, y0, x1, y1 = (int(v) for v in calm)
            mix[max(0, y0):y1, max(0, x0):x1] = calm_specks
        self.maps = []
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        for d in range(drawings):
            rng = np.random.default_rng(seed * 13 + d)

            def field():
                f = rng.standard_normal((H // grain + 2, W // grain + 2)).astype(np.float32)
                f = np.asarray(Image.fromarray(f).resize((W, H), Image.BICUBIC), np.float32)
                return f / (np.abs(f).max() + 1e-6) * amp

            xs = np.clip(xx + field(), 0, W - 1.001)
            ys = np.clip(yy + field(), 0, H - 1.001)
            x0, y0 = xs.astype(np.int32), ys.astype(np.int32)
            self.maps.append(((y0 * W + x0).ravel(), (xs - x0).ravel()[:, None], (ys - y0).ravel()[:, None],
                              (1 - mix * (1 - _specks((H, W), seed * 17 + d, spread=0.12)))[..., None]))

    def apply(self, f: np.ndarray, t: float) -> np.ndarray:
        i0, fx, fy, sp = self.maps[int(t * self.fps) % len(self.maps)]
        flat = f.reshape(-1, 3)
        top = flat[i0] * (1 - fx) + flat[i0 + 1] * fx
        bot = flat[i0 + W] * (1 - fx) + flat[i0 + W + 1] * fx
        g = (top * (1 - fy) + bot * fy).reshape(H, W, 3)
        return 255 - (255 - g) * sp


class ShotTitles:
    """The page around a 3D picture: the picture inset and centered (no border), the small
    title and credit over it, the sakura in the corner, petals drifting over the page, the
    waveform box at the bottom."""

    def __init__(self, title: str, credit: str, spectrum=None, view_y: int = VIEW_Y, font: str = "osunn",
                 credit_font: str = "osunn credit", title_w: int = 380, credit_px: int = 30, color=None,
                 credit_color=(156, 156, 162), petals: bool = True):
        self.view_y = view_y
        self.spectrum = spectrum
        px = max(12, int(100 * title_w / max(1.0, _font(font, 100).getlength(title) * (1 - 0.055))))
        # a light boil: three drawings of the dry-brush wobble, cycled at 10 fps
        # a long credit wraps (centred, evened out); the lines stack upward and lift the title with them
        f = _font(credit_font, credit_px)
        parts = S.wrap(credit, 820, lambda s: sum(f.getlength(c) - 0.02 * credit_px for c in s)) or [""]
        lh = round(credit_px * 1.3)
        lift = (len(parts) - 1) * lh
        self.title = InkText(title, font, px, W / 2, view_y - 104 - lift, color, track=-0.055, drawings=3,
                             fps_boil=10, seed=1)
        self.credits = [InkText(p, credit_font, credit_px, W / 2, view_y - 46 - lift + i * lh, credit_color,
                                track=-0.02, drawings=3, fps_boil=10, shadow=None, seed=5 + i)
                        for i, p in enumerate(parts)]
        sak = np.asarray(Image.open(SAKURA_SHADOW).convert("RGBA").resize((440, 440), Image.LANCZOS))
        self.sakura = [Image.fromarray(d) for d in B.sprite_drawings(sak, 7, amp=B.DECAL_AMP)]       # the corner sakura boils too
        self.petals = PagePetals() if petals else None
        self.boil = None                     # made on the first frame, once the picture's size is known
        self._edges = None
        self._box = None

    def draw(self, view: np.ndarray, t: float, fps: int) -> np.ndarray:
        f = np.full((H, W, 3), 255, np.float32)
        vh, vw = view.shape[:2]
        x0, y0 = (W - vw) // 2, self.view_y
        # the picture, clipped to its area with no visible border, but its edges boil like a hand-drawn
        # frame: a few drawings of a wobbly, dry-brushed rectangle, cycled with the page's boil
        P = int(B.EDGE_AMP + B.EDGE_ROUGH) + 3
        if self._edges is None or self._edges[0].shape != (vh + 2 * P, vw + 2 * P):
            m = np.zeros((vh + 2 * P, vw + 2 * P), np.float32)
            m[P:P + vh, P:P + vw] = 1
            self._edges = [B.warp(B.warp(m, 70 + d, B.EDGE_AMP, B.EDGE_GRAIN), 90 + d, B.EDGE_ROUGH,
                                  B.EDGE_ROUGH_GRAIN) for d in range(B.DRAWINGS)]
            self.boil = PageBoil(calm=(x0 - P, y0 - P, x0 + vw + P, y0 + vh + P))
        em = self._edges[B.index(t)][..., None]
        vp = np.pad(view[..., :3], ((P, P), (P, P), (0, 0)), mode="edge").astype(np.float32)
        reg = f[y0 - P:y0 + vh + P, x0 - P:x0 + vw + P]
        reg += (vp - reg) * em
        # the sakura in the corner, cropped by the frame, turning slowly (pops in on the first beat)
        g = expo_out((t - 0.05) / 0.35)
        if g > 0.01:
            size = int(440 * (0.6 + 0.4 * g))
            sk = self.sakura[B.index(t)]
            size = int(round(size * sk.width / 440))     # the drawings carry a little padding for the wobble
            im = sk.rotate(-t * 100 / 3.6, resample=Image.BICUBIC).resize((size, size), Image.BICUBIC)
            _paste(f, np.asarray(im), DECAL[0] - size // 2, DECAL[1] - size // 2, g)
        if self.petals is not None:
            self.petals.draw(f, t, op=expo_out((t - 0.2) / 0.6))
        if self.spectrum is not None:
            if self._box is None:
                bottom = y0 + vh
                self._box = WaveBox(self.spectrum.mono, W / 2, bottom + (H - bottom) / 2 + 10)
            self._box.draw(f, t)
        f = lens(self.boil.apply(f, t)).astype(np.float32)
        # title and credit rise in, over the lens fringing so their specks stay clean
        for k, txt in enumerate([self.title] + self.credits):
            p = expo_out((t - 0.06 - 0.08 * k) / 0.4)
            txt.draw(f, t, op=p, dy=(1 - p) * 26)
        return np.clip(f, 0, 255).astype(np.uint8)


def lens(f: np.ndarray, k: float = 0.0011) -> np.ndarray:
    """lateral chromatic aberration: red a hair bigger, blue a hair smaller, about the center"""
    out = np.empty_like(f)
    out[..., 1] = f[..., 1]
    for c, s in ((0, 1 + k), (2, 1 - k)):
        im = Image.fromarray(f[..., c])
        cx, cy = W / 2, H / 2
        im = im.transform((W, H), Image.AFFINE, (1 / s, 0, cx - cx / s, 0, 1 / s, cy - cy / s),
                          resample=Image.BILINEAR, fillcolor=255)
        out[..., c] = np.asarray(im, np.float32)
    return np.clip(out, 0, 255).astype(np.uint8)
