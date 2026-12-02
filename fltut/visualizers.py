"""Visualizers: drawings that move with the sound, laid over a scene (or the hook) like the other
overlay presets ("src": "viz_bars"... in "overlays", see overlays.py), so they're placed, sized,
timed, turned and faded the same way, as many as you like. Each one listens to its scene's music
(not the reactions' sound effects) and boils with the page.

  viz_wave    Waveform box: the box under the playlist (titles.WaveBox), anywhere
  viz_bars    Bars: the spectrum as bars standing on a line, lows on the left
  viz_mirror  Mirrored bars: bars both ways from a middle line, lows in the middle
  viz_line    Waveform line: the sound's wave as one line, like a scope
  viz_ring    Ring: bars around a circle that swells on the kick
  viz_blocks  Blocks: columns of squares that light up, like a hardware EQ

On the overlay: "bars", how many bars (columns for the blocks); each kind has its own default.
Filled, outlined or tinted in the page's look, like the playlist's clips."""
from __future__ import annotations

import math

import numpy as np
from PIL import Image, ImageDraw

from . import style as S
from .audio import SR

F32 = np.float32
RATE = 60                      # level frames a second


def levels(mono: np.ndarray, nb: int, rate: int = RATE) -> np.ndarray:
    """(frames, nb) band levels 0-1 of the sound, lows first: each band against its own loud
    moments, jumping up at once and falling back over a few frames"""
    hop, N = SR // rate, 2048
    nfr = len(mono) // hop + 1
    pad = np.concatenate([np.zeros(N, F32), mono, np.zeros(N, F32)])
    starts = np.arange(nfr) * hop + N - N // 2
    win = np.hanning(N).astype(F32)
    edges = np.geomspace(40, 14000, nb + 1)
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
    ref = np.percentile(db, 97, axis=0)
    val = np.clip((db - (ref - 26)) / 26, 0, 1) ** 1.5
    out = np.empty_like(val)
    prev = np.zeros(nb, F32)
    rel = 0.8 ** (60.0 / rate)
    for i in range(nfr):
        prev = np.where(val[i] > prev, val[i], prev * rel + val[i] * (1 - rel))
        out[i] = prev
    return out


def _mask(dw: int, dh: int, ss: int = 2):
    im = Image.new("L", (dw * ss, dh * ss), 0)
    return im, ImageDraw.Draw(im)


def _down(im: Image.Image, dw: int, dh: int) -> np.ndarray:
    return np.asarray(im.resize((dw, dh), Image.BOX), F32) / 255


def _ink(cov: np.ndarray, line: int, solid: bool = False) -> np.ndarray:
    """RGBA of shapes covering cov, in the look: filled (and mono) solid ink; outline: an ink
    border, white inside; tint: pale inside, an ink border. solid: always the ink (lines)"""
    h, w = cov.shape
    out = np.empty((h, w, 4), np.uint8)
    pink = np.asarray(S.PINK, F32)
    if solid or S.LOOK not in ("outline", "tint"):
        out[..., :3] = pink.astype(np.uint8)
    else:
        border = np.clip(cov - S.erode(cov, line if S.LOOK == "outline" else max(1, line - 1)), 0, 1)
        fill = np.full(3, 255, F32) if S.LOOK == "outline" else np.asarray(S.PINK_SOFT, F32)
        k = np.clip(border / np.maximum(cov, 1e-3), 0, 1)[..., None]
        out[..., :3] = (fill + (pink - fill) * k + 0.5).astype(np.uint8)
    out[..., 3] = (np.clip(cov, 0, 1) * 255 + 0.5).astype(np.uint8)
    return out


class Viz:
    """one kind: where it starts out (as overlays.Preset), how many bars, and its drawing at t
    seconds into its scene (from the hook's start)"""
    label = ""
    aspect = 0.3          # height / width
    w, x, y = 0.62, 0.5, 0.17
    blend = "normal"
    enter = "fade"
    opacity = 1.0
    feather = 0.0
    listens = True
    count = 0             # bars by default (0: it has none)
    lo, hi = 2, 128       # how many it can have

    def __init__(self, seed: int):
        self.seed = seed
        self.n = self.count
        self.mono = np.zeros(SR, F32)
        self.vals = np.zeros((1, max(1, self.bands())), F32)

    def bands(self) -> int:
        return self.n

    def listen(self, v, n=None) -> None:
        """scene v's music; n: how many bars. Shared by all of the scene's visualizers"""
        if self.count and n:
            self.n = int(min(self.hi, max(self.lo, round(float(n)))))
        memo = v.__dict__.setdefault("_viz", {})
        if "mono" not in memo:
            nl = int(round(v.lead * SR))
            lead = np.asarray(v.track[:nl], F32).mean(1) if nl else np.zeros(0, F32)
            music = np.asarray(v.audio, F32).mean(1) if len(v.audio) else np.zeros(0, F32)
            memo["mono"] = np.concatenate([lead, music, np.zeros(SR // 10, F32)])
        self.mono = memo["mono"]
        if self.count:
            nb = self.bands()
            if nb not in memo:
                memo[nb] = levels(self.mono, nb)
            self.vals = memo[nb]
        self.ready()

    def ready(self) -> None:
        pass

    def at(self, t: float) -> np.ndarray:
        return self.vals[int(min(len(self.vals) - 1, max(0, round(t * RATE))))]

    def frame(self, t: float, dw: int, dh: int, beat: float) -> np.ndarray:
        raise NotImplementedError


class WaveBoxV(Viz):
    label = "Waveform box"
    aspect, w = 170 / 560, 560 / 1080

    def ready(self):
        from .titles import WaveBox
        self.box = WaveBox(self.mono, 280, 85, color=S.PINK, delay=-1.0)

    def frame(self, t, dw, dh, beat):
        s = dw / 560
        f = np.full((dh, dw, 3), 255, F32)
        self.box.draw(f, t, 1.0, s=s)
        out = np.zeros((dh, dw, 4), np.uint8)
        out[..., :3] = np.clip(f + 0.5, 0, 255).astype(np.uint8)
        out[:min(dh, round(170 * s)), :min(dw, round(560 * s)), 3] = 255
        return out


class Bars(Viz):
    label = "Bars"
    aspect, w = 0.4, 0.62
    count, lo, hi = 24, 4, 96

    def frame(self, t, dw, dh, beat):
        v = self.at(t)
        n, ss = len(v), 2
        im, dr = _mask(dw, dh, ss)
        pitch = dw / n
        bw = max(1.0, pitch * 0.64)
        foot = max(2.0, dh * 0.035)
        for i in range(n):
            x0 = i * pitch + (pitch - bw) / 2
            hh = foot + float(v[i]) * (dh - foot)
            dr.rectangle((round(x0 * ss), round((dh - hh) * ss), round((x0 + bw) * ss) - 1, dh * ss - 1), fill=255)
        return _ink(_down(im, dw, dh), max(1, round(dw * 0.004)))


class Mirror(Viz):
    label = "Mirrored bars"
    aspect, w = 0.32, 0.72
    count, lo, hi = 32, 6, 128

    def bands(self):
        return (self.n + 1) // 2

    def frame(self, t, dw, dh, beat):
        v = self.at(t)
        n, half, ss = self.n, len(v), 2
        im, dr = _mask(dw, dh, ss)
        pitch = dw / n
        bw = max(1.0, pitch * 0.62)
        foot = max(1.5, dh * 0.025)
        c = (n - 1) / 2
        for j in range(n):
            b = min(half - 1, int(abs(j - c)))                  # lows in the middle, highs out to the sides
            x0 = j * pitch + (pitch - bw) / 2
            hh = foot + float(v[b]) * (dh / 2 - foot)
            dr.rectangle((round(x0 * ss), round((dh / 2 - hh) * ss), round((x0 + bw) * ss) - 1,
                          round((dh / 2 + hh) * ss) - 1), fill=255)
        return _ink(_down(im, dw, dh), max(1, round(dw * 0.004)))


class Line(Viz):
    label = "Waveform line"
    aspect, w = 0.26, 0.72
    SPAN = 0.045                     # s of the wave across it

    def ready(self):
        self.peak = float(np.percentile(np.abs(self.mono), 99.8)) or 1.0

    def frame(self, t, dw, dh, beat):
        n = int(self.SPAN * SR)
        i0 = int(t * SR) - n // 2
        seg = self.mono[max(0, i0):max(0, i0 + n)]
        if len(seg) < n:
            seg = np.concatenate([np.zeros(n - len(seg), F32), seg]) if i0 < 0 else np.pad(seg, (0, n - len(seg)))
        k = 200
        u = np.linspace(0, 1, k)
        fade = np.clip(np.minimum(u, 1 - u) / 0.14, 0, 1)
        fade = fade * fade * (3 - 2 * fade)
        wave = np.tanh(np.interp(np.linspace(0, n - 1, k), np.arange(n), seg) / self.peak * 1.3) * fade
        lw = max(2.0, dh * 0.03)
        xs = lw + u * (dw - 2 * lw)
        ys = dh / 2 - wave * (dh / 2 - lw * 1.5)
        ss = 3
        im, dr = _mask(dw, dh, ss)
        dr.line([(x * ss, y * ss) for x, y in zip(xs, ys)], fill=255, width=max(1, round(lw * ss)), joint="curve")
        return _ink(_down(im, dw, dh), 1, solid=True)


class Ring(Viz):
    label = "Ring"
    aspect, w, y = 1.0, 0.34, 0.16
    enter = "pop"
    count, lo, hi = 48, 12, 128

    def bands(self):
        return self.n // 2 + 1

    def frame(self, t, dw, dh, beat):
        v = self.at(t)
        n, ss = self.n, 2
        R = min(dw, dh) / 2
        cx, cy = dw / 2, dh / 2
        kick = float(v[:2].mean())
        r0 = R * 0.42 * (1 + 0.1 * kick)
        half = 0.5 * math.pi * r0 / n * 1.1                     # half a bar's width, at the circle
        im, dr = _mask(dw, dh, ss)
        for k in range(n):
            a = -math.pi / 2 + 2 * math.pi * k / n               # from the top, round both ways: lows at the top
            b = min(k, n - k)
            ln = R * 0.03 + float(v[min(b, len(v) - 1)]) * R * 0.5
            ca, sa = math.cos(a), math.sin(a)
            px, py = -sa * half, ca * half
            r1 = r0 + ln
            pts = [(cx + ca * r0 + px, cy + sa * r0 + py), (cx + ca * r1 + px, cy + sa * r1 + py),
                   (cx + ca * r1 - px, cy + sa * r1 - py), (cx + ca * r0 - px, cy + sa * r0 - py)]
            dr.polygon([(x * ss, y * ss) for x, y in pts], fill=255)
        rc = r0 - R * 0.07
        lw = max(2.0, R * 0.035)
        dr.ellipse(((cx - rc) * ss, (cy - rc) * ss, (cx + rc) * ss, (cy + rc) * ss), outline=255,
                   width=max(1, round(lw * ss)))
        return _ink(_down(im, dw, dh), 1, solid=True)              # (thin spokes: always the ink)


class Blocks(Viz):
    label = "Blocks"
    aspect, w = 0.6, 0.46
    count, lo, hi = 12, 3, 32
    ROWS = 8

    def frame(self, t, dw, dh, beat):
        v = self.at(t)
        n, rows, ss = len(v), self.ROWS, 2
        lit, dr = _mask(dw, dh, ss)
        dim, dd = _mask(dw, dh, ss)
        px, py = dw / n, dh / rows
        gx, gy = px * 0.2, py * 0.22
        for i in range(n):
            on = max(1, int(math.ceil(float(v[i]) * rows - 0.15)))
            x0 = i * px + gx / 2
            for r in range(rows):
                y1 = dh - r * py - gy / 2
                box = (round(x0 * ss), round((y1 - py + gy) * ss), round((x0 + px - gx) * ss) - 1, round(y1 * ss) - 1)
                (dr if r < on else dd).rectangle(box, fill=255)
        cov = np.maximum(_down(lit, dw, dh), _down(dim, dw, dh) * 0.16)
        return _ink(cov, max(1, round(dw * 0.004)))


KINDS: dict[str, type[Viz]] = {
    "viz_wave": WaveBoxV,
    "viz_bars": Bars,
    "viz_mirror": Mirror,
    "viz_line": Line,
    "viz_ring": Ring,
    "viz_blocks": Blocks,
}
