"""Editing toolkit: curves, ink compositing, motion blur, glitch, zoom punch.

The page is white, so every element is kept as "ink" K = 255 - rgb (float32, h x w x 3) and laid
down by multiplying: dst *= 1 - K * op / 255. White inside an element is see-through, overlaps
mix like printed ink, and a fade is just a smaller op."""
from __future__ import annotations

import math

import numpy as np
from PIL import Image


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
        clip=None) -> None:
    """Lay ink K onto the uint8 frame at (x, y) with optional motion blur along x.
    clip = (x0, y0, x1, y1) limits where it may land (for masked reveals)."""
    if op <= 0.003:
        return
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


def punch(arr: np.ndarray, scale: float, dx: float = 0.0, dy: float = 0.0) -> np.ndarray:
    """Zoom the whole frame about its centre (plus a nudge), like a camera punch-in."""
    if abs(scale - 1) < 1e-3 and abs(dx) < 0.3 and abs(dy) < 0.3:
        return arr
    h, w = arr.shape[:2]
    a = 1 / scale
    cx, cy = w / 2, h / 2
    coeffs = (a, 0, cx - a * cx - dx * a, 0, a, cy - a * cy - dy * a)
    return np.asarray(Image.fromarray(arr).transform((w, h), Image.AFFINE, coeffs, Image.BILINEAR,
                                                     fillcolor=(255, 255, 255)))
