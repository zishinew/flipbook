"""Editing toolkit: curves, ink compositing, motion blur, glitch, zoom punch.

The page is white, so every element is kept as "ink" K = 255 - rgb (float32, h x w x 3) and laid
down by multiplying: dst *= 1 - K * op / 255. White inside an element is see-through, overlaps
mix like printed ink, and a fade is just a smaller op.

Everything is laid out in the full frame's pixels (1080 x 1920). A quick preview draws the same
layout on a smaller frame: SCALE is that frame's size over the full one, and lay() (with glitch()
and punch()) take positions and sprites in full-frame pixels and put them down at the frame's
size, each sprite shrunk once and kept. At SCALE 1 nothing here changes how a frame is drawn."""
from __future__ import annotations

import math
import weakref
from contextlib import contextmanager

import numpy as np
from PIL import Image

SCALE = 1.0              # the frame being drawn, over the full frame (set around each frame by scaled())


@contextmanager
def scaled(s: float):
    """draw at s times the full frame's size inside the block"""
    global SCALE
    old, SCALE = SCALE, float(s)
    try:
        yield
    finally:
        SCALE = old


SHRINK_PAD = 2           # px of empty ink kept round a shrunk sprite, so its edges shrink soft
_SHRUNK: dict[int, tuple] = {}


def _resize_ink(K: np.ndarray, s: float) -> np.ndarray:
    """K (full-frame px, padded) at s times the size, each channel smoothly"""
    h, w = K.shape[:2]
    nh, nw = max(1, int(math.ceil(h * s - 1e-6))), max(1, int(math.ceil(w * s - 1e-6)))
    bw, bh = nw / s, nh / s                          # the region the shrunk sprite shows, exactly s times
    ph, pw = max(0, int(math.ceil(bh)) - h), max(0, int(math.ceil(bw)) - w)
    planes = [K] if K.ndim == 2 else [K[..., c] for c in range(K.shape[2])]
    out = []
    for p in planes:
        p = np.ascontiguousarray(p, np.float32)
        if ph or pw:
            p = np.pad(p, ((0, ph), (0, pw)))
        im = Image.fromarray(p, "F").resize((nw, nh), Image.BICUBIC, box=(0, 0, bw, bh))
        out.append(np.asarray(im, np.float32))
    r = out[0] if K.ndim == 2 else np.stack(out, axis=2)
    return np.clip(r, 0, 255)


def shrink(K: np.ndarray, s: float):
    """(K at s times the size, the pad in full-frame px it has round it), kept for as long as K is"""
    key = id(K)
    e = _SHRUNK.get(key)
    if e is not None and e[0]() is K and e[1] == s and e[2] == K.shape:
        return e[3], SHRINK_PAD
    p = SHRINK_PAD
    pad = ((p, p), (p, p)) + ((0, 0),) * (K.ndim - 2)
    Ks = _resize_ink(np.pad(np.asarray(K, np.float32), pad), s)
    try:
        def gone(r, key=key):
            if _SHRUNK.get(key, (None,))[0] is r:
                del _SHRUNK[key]
        _SHRUNK[key] = (weakref.ref(K, gone), s, K.shape, Ks)
    except TypeError:                                 # (not one that can be kept)
        pass
    return Ks, p


def _view(K: np.ndarray):
    """(the array K is a plain rectangle of, its top row, its left column), or None"""
    b = K.base
    if not isinstance(b, np.ndarray) or b.base is not None or b.ndim != K.ndim or b.dtype != K.dtype:
        return None
    if K.strides != b.strides or K.shape[2:] != b.shape[2:]:
        return None
    off = K.__array_interface__["data"][0] - b.__array_interface__["data"][0]
    if off < 0:
        return None
    y0, r = divmod(off, b.strides[0])
    x0, r = divmod(r, b.strides[1])
    if r or y0 + K.shape[0] > b.shape[0] or x0 + K.shape[1] > b.shape[1]:
        return None
    return b, y0, x0


def fitted(K: np.ndarray, s: float) -> np.ndarray:
    """K (full-frame px) shrunk to s times its size, without the pad: for cutting windows from"""
    Ks, p = shrink(K, s)
    q = int(round(p * s))
    return Ks[q:q + max(1, int(round(K.shape[0] * s))), q:q + max(1, int(round(K.shape[1] * s)))]


def at_scale(K: np.ndarray, s: float):
    """K (full-frame px) for a frame s times the size: (the sprite, where its corner sits, in that
    frame's px, relative to K's). A window onto a bigger sprite (a playlist strip scrolling by) is
    cut from that sprite shrunk once."""
    v = _view(K)
    if v is not None:
        b, y0, x0 = v
        Bs, p = shrink(b, s)
        ys, xs = int(round((y0 + p) * s)), int(round((x0 + p) * s))
        hs, ws = max(1, int(round(K.shape[0] * s))), max(1, int(round(K.shape[1] * s)))
        return Bs[ys:ys + hs, xs:xs + ws], 0.0
    Ks, p = shrink(K, s)
    return Ks, -p * s


def clamp01(x: float) -> float:
    return 0.0 if x <= 0 else (1.0 if x >= 1 else x)


def expo_out(t: float) -> float:
    t = clamp01(t)
    return 1.0 if t >= 1 else 1 - 2 ** (-10 * t)


def quint_out(t: float) -> float:
    t = clamp01(t)
    return 1 - (1 - t) ** 5


def cubic_in(t: float) -> float:
    t = clamp01(t)
    return t * t * t


def ink(rgb) -> np.ndarray:
    return 255.0 - np.asarray(rgb, np.float32)


def ink_mask(mask: np.ndarray, color) -> np.ndarray:
    return mask[..., None] * ink(color)


def hblur(K: np.ndarray, length: float):
    """Horizontal box blur (motion blur along x). Returns (K', x-offset of K' vs K)."""
    n = int(round(length))
    if n < 2:
        return K, 0
    h, w = K.shape[:2]
    pad = np.zeros((h, n) + K.shape[2:], np.float32)
    Kp = np.concatenate([pad, K, pad], 1)
    cs = np.cumsum(Kp, axis=1, dtype=np.float32)
    cs = np.concatenate([np.zeros_like(cs[:, :1]), cs], 1)
    out = (cs[:, n:] - cs[:, :-n]) / n            # width w + n + 1
    return out, -n // 2 - n // 2


def _shift(K: np.ndarray, f: float, axis: int) -> np.ndarray:
    """Shift by a fraction 0 < f < 1 of a pixel along axis (adds one row/column)."""
    z = np.zeros_like(np.take(K, [0], axis=axis))
    Kp = np.concatenate([z, K, z], axis)
    a = np.take(Kp, np.arange(1, Kp.shape[axis]), axis=axis)
    b = np.take(Kp, np.arange(0, Kp.shape[axis] - 1), axis=axis)
    return a * (1 - f) + b * f


def lay(dst: np.ndarray, K: np.ndarray, x: float, y: float, op: float = 1.0, blur: float = 0.0,
        clip=None, ready: bool = False) -> None:
    """Lay ink K onto the uint8 frame at (x, y) with optional motion blur along x.
    clip = (x0, y0, x1, y1) limits where it may land (for masked reveals).
    x, y, blur and clip are full-frame px. On a smaller frame (SCALE) K is shrunk to it, unless
    it's `ready`: already at the frame's size."""
    if op <= 0.003:
        return
    s = SCALE
    if s != 1.0:
        if ready:
            ox = oy = 0.0
        else:
            K, ox = at_scale(K, s)
            oy = ox
        x, y = float(round(x * s + ox)), float(round(y * s + oy))   # whole pixels: the shrunk sprite stays crisp
        blur = blur * s
        if clip is not None:
            clip = tuple(int(round(c * s)) for c in clip)
    if blur >= 2:
        K, ox = hblur(K, blur)
        x += ox / 2
    xi, yi = math.floor(x), math.floor(y)
    fx, fy = x - xi, y - yi
    if 0.03 < fx < 0.97:
        K = _shift(K, fx, 1)
    elif fx >= 0.97:
        xi += 1
    if 0.03 < fy < 0.97:
        K = _shift(K, fy, 0)
    elif fy >= 0.97:
        yi += 1
    h, w = K.shape[:2]
    X0, Y0, X1, Y1 = 0, 0, dst.shape[1], dst.shape[0]
    if clip is not None:
        X0, Y0, X1, Y1 = max(X0, clip[0]), max(Y0, clip[1]), min(X1, clip[2]), min(Y1, clip[3])
    x0, y0 = max(X0, xi), max(Y0, yi)
    x1, y1 = min(X1, xi + w), min(Y1, yi + h)
    if x1 <= x0 or y1 <= y0:
        return
    k = K[y0 - yi:y1 - yi, x0 - xi:x1 - xi]
    if k.ndim == 2:
        k = k[..., None]
    reg = dst[y0:y1, x0:x1].astype(np.float32)
    dst[y0:y1, x0:x1] = (reg * (1 - k * (op / 255.0)) + 0.5).clip(0, 255).astype(np.uint8)


def rgb_split(K: np.ndarray, px: int) -> np.ndarray:
    """Chromatic split of an ink sprite: red ink pushed right, blue ink left."""
    if px == 0:
        return K
    p = abs(px)
    h, w = K.shape[:2]
    out = np.zeros((h, w + 2 * p, 3), np.float32)
    out[:, p:p + w, 1] = K[..., 1]
    out[:, 2 * p:, 0] = K[..., 0]
    out[:, :w, 2] = K[..., 2]
    return out


def glitch(arr: np.ndarray, amt: float, seed: int) -> np.ndarray:
    """A few frames of datamosh-ish tearing: slices of the frame slip sideways and the color
    channels come apart. Deterministic per seed."""
    if amt <= 0:
        return arr
    if SCALE != 1.0:
        return _glitch_scaled(arr, amt, seed, SCALE)
    rng = np.random.default_rng(seed)
    out = arr.copy()
    h, w = out.shape[:2]
    rows = np.nonzero((arr < 250).any(axis=(1, 2)))[0]
    lo, hi = (int(rows.min()), int(rows.max())) if len(rows) else (0, h)
    for _ in range(int(5 + 9 * amt)):
        y0 = int(rng.integers(max(0, lo - 40), max(lo - 39, hi + 1)))
        hh = int(rng.integers(4, 46))
        dx = int(rng.normal(0, 60 * amt))
        out[y0:y0 + hh] = np.roll(out[y0:y0 + hh], dx, axis=1)
    s = int(round(9 * amt))
    if s:
        out[..., 0] = np.roll(out[..., 0], s, axis=1)
        out[..., 2] = np.roll(out[..., 2], -s, axis=1)
    return out


def _glitch_scaled(arr: np.ndarray, amt: float, seed: int, s: float) -> np.ndarray:
    """glitch() on a frame s times the full size: the same tearing, worked out in full-frame px"""
    rng = np.random.default_rng(seed)
    out = arr.copy()
    h, w = out.shape[:2]
    rows = np.nonzero((arr < 250).any(axis=(1, 2)))[0]
    lo, hi = (int(round(rows.min() / s)), int(round(rows.max() / s))) if len(rows) else (0, int(round(h / s)))
    for _ in range(int(5 + 9 * amt)):
        y0 = int(rng.integers(max(0, lo - 40), max(lo - 39, hi + 1)))
        hh = int(rng.integers(4, 46))
        dx = int(rng.normal(0, 60 * amt))
        a, b = int(round(y0 * s)), int(round((y0 + hh) * s))
        out[a:b] = np.roll(out[a:b], int(round(dx * s)), axis=1)
    k = int(round(int(round(9 * amt)) * s))
    if k:
        out[..., 0] = np.roll(out[..., 0], k, axis=1)
        out[..., 2] = np.roll(out[..., 2], -k, axis=1)
    return out


def punch(arr: np.ndarray, scale: float, dx: float = 0.0, dy: float = 0.0) -> np.ndarray:
    """Zoom the whole frame about its centre (plus a nudge), like a camera punch-in. dx, dy in
    full-frame px (see SCALE)"""
    if abs(scale - 1) < 1e-3 and abs(dx) < 0.3 and abs(dy) < 0.3:
        return arr
    if SCALE != 1.0:
        dx, dy = dx * SCALE, dy * SCALE
    h, w = arr.shape[:2]
    a = 1 / scale
    cx, cy = w / 2, h / 2
    coeffs = (a, 0, cx - a * cx - dx * a, 0, a, cy - a * cy - dy * a)
    return np.asarray(Image.fromarray(arr).transform((w, h), Image.AFFINE, coeffs, Image.BILINEAR,
                                                     fillcolor=(255, 255, 255)))
