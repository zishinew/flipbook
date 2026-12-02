"""The hand-drawn boil every element of the 3D beat preview page shares: each line exists as a few
"drawings", each pushed around by its own smooth random field, cycled a few times a second (a
light boil, like the osunn wordmark redrawn). One place for the look's numbers, so the page
(titles.py) and the Blender petals (stage3d.py) boil alike."""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageChops

FPS = 10                 # drawings per second
DRAWINGS = 3             # drawings cycled

PAGE_AMP = 1.9           # px: the whole page's wobble (a touch stronger than the first 1.6)
PAGE_GRAIN = 40          # px between the wobble field's control points
PAGE_SPECKS = 0.55       # dry-brush specks on the page's ink (0 none, 1 the title's full strength)
VIEW_SPECKS = 0.4        # ...lighter on the FL picture itself
TEXT_AMP = 0.027         # title/credit wobble, times the type size in px (1.75 px became ~2 on the title)

EDGE_AMP = 4.5           # px: the FL picture's (invisible) edges wander this far, coarse...
EDGE_GRAIN = 90
EDGE_ROUGH = 2.0         # ...plus a fine dry-brush roughness
EDGE_ROUGH_GRAIN = 6

SPRITE_AMP = 0.045       # petals: wobble as a fraction of the sprite's size (they're small on screen)
SPRITE_GRAIN = 0.16
DECAL_AMP = 0.022        # the corner sakura is big, so it wobbles less, relatively


def field(rng, h: int, w: int, amp: float, scale: int) -> np.ndarray:
    """a smooth random displacement field, peaking at `amp` px"""
    scale = max(2, int(scale))
    f = rng.standard_normal((h // scale + 2, w // scale + 2)).astype(np.float32)
    f = np.asarray(Image.fromarray(f).resize((w, h), Image.BICUBIC), np.float32)
    return f / (np.abs(f).max() + 1e-6) * amp


def warp(a: np.ndarray, seed: int, amp: float, scale: int) -> np.ndarray:
    """`a` (h, w) or (h, w, c) pushed around by a smooth random field: one drawing of a boiled line"""
    rng = np.random.default_rng(seed)
    h, w = a.shape[:2]
    dx, dy = field(rng, h, w, amp, scale), field(rng, h, w, amp, scale)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    xs = np.clip(xx + dx, 0, w - 1.001)
    ys = np.clip(yy + dy, 0, h - 1.001)
    x0, y0 = xs.astype(int), ys.astype(int)
    fx, fy = xs - x0, ys - y0
    if a.ndim == 3:
        fx, fy = fx[..., None], fy[..., None]
    a = a.astype(np.float32)
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy)
            + a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy)


def sprite_drawings(rgba: np.ndarray, seed: int, n: int = DRAWINGS, amp: float = SPRITE_AMP) -> list[np.ndarray]:
    """n boiled drawings of an RGBA sprite (uint8), its wobble scaled to its size; padded so the
    wobble never clips"""
    h, w = rgba.shape[:2]
    s = max(h, w)
    p = int(np.ceil(amp * s)) + 1
    a = np.pad(rgba, ((p, p), (p, p), (0, 0))).astype(np.float32)
    a[..., :3] *= a[..., 3:] / 255                    # premultiplied, so edges don't pick up dark fringes
    out = []
    for d in range(n):
        g = warp(a, seed * 31 + d, amp * s, max(3, int(SPRITE_GRAIN * s)))
        g[..., :3] /= np.maximum(g[..., 3:], 1e-3) / 255
        out.append(np.clip(g + 0.5, 0, 255).astype(np.uint8))
    return out


def index(t: float) -> int:
    """which drawing is up at time t"""
    return int(t * FPS) % DRAWINGS


FRAME_SPECKS = 0.45      # dry-brush specks over every frame of the 2D scenes
MESH = 20                # px: the frame boil's mesh cell


class FrameBoil:
    """The boil over a whole finished frame: every line wobbles a little, redrawn DRAWINGS times
    and cycled at FPS, and the ink gets the dry-brush specks. Fast: the wobble is a bilinear mesh
    warp done by PIL in C, the specks one screen; and both only touch the mesh cells with ink in
    or next to them (the wobble moves nothing more than PAGE_AMP px, and a white page warps and
    specks to the same white page), so a mostly empty frame costs little."""

    def __init__(self, w: int, h: int, amp: float = PAGE_AMP, grain: int = PAGE_GRAIN,
                 drawings: int = DRAWINGS, specks: float = FRAME_SPECKS, seed: int = 21):
        from .titles import _specks
        assert amp + 2 < MESH, "the ink test only looks one mesh cell around"
        self.size = (w, h)
        self.grid = (-(-h // MESH), -(-w // MESH))     # rows, columns of mesh cells
        # the ink test reads 4 bytes at a time: needs whole cells of whole words
        self.words = w % MESH == 0 and h % MESH == 0 and MESH * 3 % 4 == 0
        self.boxes, self.quads, self.screens = [], [], []
        xs = np.arange(0, w + MESH, MESH)
        ys = np.arange(0, h + MESH, MESH)
        for d in range(drawings):
            rng = np.random.default_rng(seed * 13 + d)
            dx, dy = field(rng, h + MESH, w + MESH, amp, grain), field(rng, h + MESH, w + MESH, amp, grain)
            gx = xs[None, :] + dx[np.ix_(ys, xs)]
            gy = ys[:, None] + dy[np.ix_(ys, xs)]
            boxes, quads = [], []
            for j in range(len(ys) - 1):               # every cell, row by row (none is empty)
                for i in range(len(xs) - 1):
                    box = (int(xs[i]), int(ys[j]), int(min(w, xs[i + 1])), int(min(h, ys[j + 1])))
                    quad = (gx[j, i], gy[j, i], gx[j + 1, i], gy[j + 1, i],
                            gx[j + 1, i + 1], gy[j + 1, i + 1], gx[j, i + 1], gy[j, i + 1])
                    if box[2] - box[0] < MESH or box[3] - box[1] < MESH:     # clipped edge cell
                        fx, fy = (box[2] - box[0]) / MESH, (box[3] - box[1]) / MESH
                        x0, y0 = gx[j, i], gy[j, i]
                        quad = (x0, y0, x0, y0 + MESH * fy, x0 + MESH * fx, y0 + MESH * fy, x0 + MESH * fx, y0)
                    boxes.append(box)
                    quads.append(quad)
            self.boxes.append(np.array(boxes, np.int64))
            self.quads.append(np.array(quads, np.float64))
            # the specks as a screen: out = 255 - (255 - ink) * keep, keep = 1 - specks * (1 - speck)
            keep = 1 - specks * (1 - _specks((h, w), seed * 17 + d, spread=0.12))
            cover = np.clip((1 - keep) * 255 + 0.5, 0, 255).astype(np.uint8)
            self.screens.append(Image.fromarray(np.repeat(cover[..., None], 3, 2)))

    def _ink(self, frame: np.ndarray) -> np.ndarray:
        """(rows, cols) bool: the mesh cells with anything but white in them"""
        h, w = frame.shape[:2]
        ny, nx = self.grid
        if self.words:
            u = np.ascontiguousarray(frame).reshape(h, -1).view(np.uint32)
            return (u != 0xFFFFFFFF).reshape(ny, MESH, nx, MESH * 3 // 4).any(axis=(1, 3))
        m = np.zeros((ny * MESH, nx * MESH), bool)
        m[:h, :w] = (frame != 255).any(axis=2)
        return m.reshape(ny, MESH, nx, MESH).any(axis=(1, 3))

    def apply(self, frame: np.ndarray, t: float) -> np.ndarray:
        k = index(t)
        w, h = self.size
        ink = self._ink(frame)
        near = ink.copy()                              # the cells whose wobble could pull ink in
        near[1:] |= ink[:-1]
        near[:-1] |= ink[1:]
        near[:, 1:] |= near[:, :-1].copy()
        near[:, :-1] |= near[:, 1:].copy()
        rows = np.flatnonzero(near.any(axis=1))
        out = np.empty((h, w, 3), np.uint8)
        if not len(rows):
            out.fill(255)
            return out
        # only the band of rows with ink: warped from the band plus a cell either side
        y0, y1 = int(rows[0]) * MESH, min(h, (int(rows[-1]) + 1) * MESH)
        s0, s1 = max(0, y0 - MESH), min(h, y1 + MESH)
        cells = np.flatnonzero(near.ravel())
        boxes = self.boxes[k][cells] - np.array([0, y0, 0, y0])
        quads = self.quads[k][cells] - np.array([0, s0] * 4, np.float64)
        mesh = list(zip(map(tuple, boxes.tolist()), map(tuple, quads.tolist())))
        band = Image.fromarray(frame[s0:s1]).transform((w, y1 - y0), Image.MESH, mesh, resample=Image.BILINEAR,
                                                       fillcolor=(255, 255, 255))
        band = ImageChops.screen(band, self.screens[k].crop((0, y0, w, y1)))
        out[:y0] = 255
        out[y1:] = 255
        out[y0:y1] = np.asarray(band)
        return out


CELL = 20                # px of a quick preview's frame: the cells its ink test looks at
_QUICK: dict = {}


class QuickBoil:
    """FrameBoil for a quick preview, on a frame s times the full size: the very same wobble (the
    same random fields, at that size) and the same specks (the full-size ones, shrunk), warped
    without smoothing as one lookup per frame instead of one small warp per mesh cell. Building one
    takes a moment; quick_boil() keeps them."""

    def __init__(self, W: int, H: int, s: float, amp: float = PAGE_AMP, grain: int = PAGE_GRAIN,
                 drawings: int = DRAWINGS, specks: float = FRAME_SPECKS, seed: int = 21):
        from .titles import _specks
        w, h = int(round(W * s)), int(round(H * s))
        self.size, self.s = (w, h), s
        self.grid = (-(-h // CELL), -(-w // CELL))
        self.words = w % CELL == 0 and h % CELL == 0 and CELL * 3 % 4 == 0
        xs = np.arange(0, W + MESH, MESH)
        ys = np.arange(0, H + MESH, MESH)
        # each pixel's middle in full-frame px, and where that is in FrameBoil's mesh
        u = (np.arange(w) + 0.5) / s / MESH
        v = (np.arange(h) + 0.5) / s / MESH
        i = np.clip(np.floor(u).astype(int), 0, len(xs) - 2)
        j = np.clip(np.floor(v).astype(int), 0, len(ys) - 2)
        fu, fv = (u - i)[None, :], (v - j)[:, None]
        self.luts, self.screens = [], []
        for d in range(drawings):
            rng = np.random.default_rng(seed * 13 + d)        # (FrameBoil's fields, drawn the same way)
            dx, dy = field(rng, H + MESH, W + MESH, amp, grain), field(rng, H + MESH, W + MESH, amp, grain)
            gx = xs[None, :] + dx[np.ix_(ys, xs)]
            gy = ys[:, None] + dy[np.ix_(ys, xs)]

            def mesh(g):                                  # the mesh's bilinear map, at every pixel
                a, b = g[j][:, i], g[j][:, i + 1]
                c, e = g[j + 1][:, i], g[j + 1][:, i + 1]
                return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + e * fu) * fv

            sx = np.clip(np.floor(mesh(gx) * s), 0, w - 1).astype(np.int32)
            sy = np.clip(np.floor(mesh(gy) * s), 0, h - 1).astype(np.int32)
            self.luts.append((sy * w + sx).ravel())
            keep = 1 - specks * (1 - _specks((H, W), seed * 17 + d, spread=0.12))
            cover = Image.fromarray(np.clip((1 - keep) * 255 + 0.5, 0, 255).astype(np.uint8)).resize((w, h), Image.BOX)
            self.screens.append(Image.merge("RGB", (cover, cover, cover)))

    def _ink(self, frame: np.ndarray) -> np.ndarray:
        """(rows, cols) bool: the cells with anything but white in them"""
        h, w = frame.shape[:2]
        ny, nx = self.grid
        if self.words:
            u = np.ascontiguousarray(frame).reshape(h, -1).view(np.uint32)
            return (u != 0xFFFFFFFF).reshape(ny, CELL, nx, CELL * 3 // 4).any(axis=(1, 3))
        m = np.zeros((ny * CELL, nx * CELL), bool)
        m[:h, :w] = (frame != 255).any(axis=2)
        return m.reshape(ny, CELL, nx, CELL).any(axis=(1, 3))

    def apply(self, frame: np.ndarray, t: float) -> np.ndarray:
        k = index(t)
        w, h = self.size
        rows = np.flatnonzero(self._ink(frame).any(axis=1))
        out = np.empty((h, w, 3), np.uint8)
        if not len(rows):
            out.fill(255)
            return out
        # the rows with ink and a cell either side (the wobble moves nothing that far): everything
        # else is white page, which warps and specks to white page
        y0, y1 = max(0, (int(rows[0]) - 1) * CELL), min(h, (int(rows[-1]) + 2) * CELL)
        src = np.ascontiguousarray(frame).reshape(-1, 3).view(np.dtype((np.void, 3))).ravel()
        band = src[self.luts[k][y0 * w:y1 * w]].view(np.uint8).reshape(y1 - y0, w, 3)
        band = ImageChops.screen(Image.fromarray(band), self.screens[k].crop((0, y0, w, y1)))
        out[:y0] = 255
        out[y1:] = 255
        out[y0:y1] = np.asarray(band)
        return out


def quick_boil(W: int, H: int, s: float) -> QuickBoil:
    """the QuickBoil for frames s times W x H, made once per process"""
    k = (W, H, s)
    if k not in _QUICK:
        _QUICK[k] = QuickBoil(W, H, s)
    return _QUICK[k]
