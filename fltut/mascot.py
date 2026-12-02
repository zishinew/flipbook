"""The peeking mascot: a watermark that turns up now and then (every 11 to 19 s). Ziova, the eye from
your yearofziova.com logo, peeks in from an edge of the frame, looks at what's playing (the notes, the playlist, the hook), darts its pupil around
it, maybe looks at you, looks at you before it goes, and slides back out, then peeks in somewhere else. It only
peeks where nothing is drawn, so it never covers the FL picture, the titles or the hook. Idle the
whole time like on the site: it bobs, the iris glances around, it blinks, and it boils like the rest
of the page.

Layers, from the site (src/components/eye-sun.tsx, globals.css): fltut/assets/eye/lids.png
(eye-lids-2) over iris.png (eye-iris-3), the iris clipped to the eye opening and slid around in it;
the blink is the site's keyframes.

Your own mascot (a picture or GIF chosen in Flipbook, for all your projects: kept in MASCOT_DIR) peeks,
bobs, leans and boils the same way, and squishes a little where Ziova blinks; only Ziova has a pupil to
look at things with.

Plan: "peek_eye": false turns it off; "peek_size" is the eye's width in px (default 300; your mascot is
sized to cover as much of the page as Ziova would)."""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from . import boil as B
from . import motion as M

DIR = Path(__file__).parent / "assets" / "eye"
# your own mascot, the same for every project: Flipbook keeps a copy of the file you chose here
MASCOT_DIR = Path.home() / "Library" / "Application Support" / "Flipbook" / "Mascot"
MASCOT_EXT = (".png", ".gif", ".webp", ".apng", ".jpg", ".jpeg")
SIZE = 300                            # the eye's width in px

# the eye opening the iris shows through, in % of the eye art (globals.css .eye-iris-socket)
SOCKET = [(25.00, 47.20), (26.12, 37.77), (27.25, 34.04), (28.38, 31.29), (29.50, 30.25), (30.63, 29.97),
          (31.75, 29.70), (32.88, 29.45), (34.00, 29.23), (35.12, 29.01), (36.25, 28.82), (37.38, 28.65),
          (38.50, 28.49), (39.62, 28.36), (40.75, 28.24), (41.88, 28.14), (43.00, 28.05), (44.12, 27.99),
          (45.25, 27.94), (46.38, 27.92), (47.50, 27.91), (48.62, 27.92), (49.75, 27.94), (50.88, 27.99),
          (52.00, 28.05), (53.12, 28.14), (54.25, 28.24), (55.38, 28.36), (56.50, 28.49), (57.62, 28.65),
          (58.75, 28.82), (59.88, 29.01), (61.00, 29.23), (62.12, 29.45), (63.25, 29.70), (64.38, 29.97),
          (65.50, 30.25), (66.62, 31.29), (67.75, 34.04), (68.88, 37.77), (70.00, 47.20), (68.88, 56.63),
          (67.75, 60.36), (66.62, 63.11), (65.50, 65.32), (64.38, 67.18), (63.25, 68.77), (62.12, 70.15),
          (61.00, 71.36), (59.88, 72.42), (58.75, 73.35), (57.62, 74.17), (56.50, 74.88), (55.38, 75.49),
          (54.25, 76.01), (53.12, 76.44), (52.00, 76.79), (50.88, 77.06), (49.75, 77.25), (48.62, 77.36),
          (47.50, 77.40), (46.38, 77.36), (45.25, 77.25), (44.12, 77.06), (43.00, 76.79), (41.88, 76.44),
          (40.75, 76.01), (39.62, 75.49), (38.50, 74.88), (37.38, 74.17), (36.25, 73.35), (35.12, 72.42),
          (34.00, 71.36), (32.88, 70.15), (31.75, 68.77), (30.63, 67.18), (29.50, 65.32), (28.38, 63.11),
          (27.25, 60.36), (26.12, 56.63)]
IRIS_LEFT, IRIS_TOP, IRIS_W = 0.3042, 0.186, 0.3417
LOOK_X, LOOK_Y = 0.3, 0.09            # how far the iris slides, as a fraction of its size: well across, but
LOOK_DOWN = 0.05                      # barely up or down (the lids would swallow it, or its shaded top show)
ART_ASPECT = 430 / 720

# the site's idle loop
BOB_PERIOD, BOB = 5.0, 0.03           # bob height as a fraction of the eye's width
BLINK = [(0.0, 1.0, 1.0), (0.108, 1.05, 0.08), (0.243, 0.98, 1.04), (0.351, 1.0, 1.0)]   # (s, sx, sy)
SACCADE = 0.15                        # s: the iris glides quickly to what it looks at next
TURN = 0.24                           # s: ...and turns to you a little slower
DRIFT = 0.02                          # it never holds perfectly still

# the peek
SLIDE_IN, SLIDE_OUT = 0.62, 0.4
HOLD = (2.6, 3.9)
GAP = (11.0, 19.0)                    # rare: a watermark that turns up now and then
FIRST = 2.5
FREE = 0.004                          # how much of its spot may already have something drawn in it
BOIL_PX, BOIL_GRAIN = 2.0, 36


# --------------------------------------------------------------------------
# drawing the layers once
# --------------------------------------------------------------------------
def _boiled(im: Image.Image, seed: int) -> list[Image.Image]:
    """the page's few drawings of a layer"""
    a = np.asarray(im, np.float32).copy()
    a[..., :3] *= a[..., 3:] / 255
    out = []
    for d in range(B.DRAWINGS):
        g = B.warp(a, seed * 31 + d, BOIL_PX, BOIL_GRAIN)
        g[..., :3] /= np.maximum(g[..., 3:], 1e-3) / 255
        out.append(Image.fromarray(np.clip(g + 0.5, 0, 255).astype(np.uint8), "RGBA"))
    return out


def _smooth(p: float) -> float:
    p = min(1.0, max(0.0, p))
    return p * p * (3 - 2 * p)


def _back_out(p: float, s: float = 1.9) -> float:
    p = min(1.0, max(0.0, p)) - 1
    return 1 + (s + 1) * p ** 3 + s * p ** 2


def _back_in(p: float, s: float = 1.4) -> float:
    p = min(1.0, max(0.0, p))
    return (s + 1) * p ** 3 - s * p * p


class Logo:
    """Ziova, the eye, drawn at any moment of its idle loop"""
    tracks = True                                           # it has a pupil to look at things with

    def __init__(self, E: int = SIZE):
        self.E = E                                          # its width
        self.wu = self.hu = E                               # the size its peeks and room are measured in
        aw = int(E)
        ah = round(aw * ART_ASPECT)
        self.aw, self.ah = aw, ah
        self.pad = p = int(math.ceil(BOIL_PX)) + 2 + round(0.03 * aw)   # room for the boil and the blink's widening
        lids = Image.open(DIR / "lids.png").convert("RGBA").resize((aw, ah), Image.LANCZOS)
        iw = round(IRIS_W * aw)
        iris = Image.open(DIR / "iris.png").convert("RGBA").resize((iw, iw), Image.LANCZOS)
        self.iw = iw
        self.lids = _boiled(self._padded(lids, p), 13)
        self.iris = _boiled(iris, 14)
        sock = Image.new("L", (aw + 2 * p, ah + 2 * p), 0)
        ImageDraw.Draw(sock).polygon([(p + x / 100 * aw, p + y / 100 * ah) for x, y in SOCKET], fill=255)
        self.socket = np.asarray(sock, np.float32) / 255

    @staticmethod
    def _padded(im: Image.Image, p: int) -> Image.Image:
        out = Image.new("RGBA", (im.width + 2 * p, im.height + 2 * p), (0, 0, 0, 0))
        out.paste(im, (p, p))
        return out

    def draw(self, t: float, look=(0.0, 0.0), blink=(1.0, 1.0)) -> Image.Image:
        d = B.index(t)
        aw, ah, iw, p = self.aw, self.ah, self.iw, self.pad
        cw, ch = aw + 2 * p, ah + 2 * p
        ix = p + IRIS_LEFT * aw + look[0] * LOOK_X * iw
        iy = p + IRIS_TOP * ah + look[1] * (LOOK_Y if look[1] < 0 else LOOK_DOWN) * iw
        layer = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        layer.paste(self.iris[d], (round(ix), round(iy)))
        a = np.asarray(layer).copy()
        a[..., 3] = (a[..., 3] * self.socket).astype(np.uint8)
        art = Image.alpha_composite(Image.fromarray(a, "RGBA"), self.lids[d])
        sx, sy = blink
        if abs(sx - 1) > 1e-3 or abs(sy - 1) > 1e-3:        # the blink squashes the whole eye
            w, h = max(1, round(cw * sx)), max(1, round(ch * sy))
            sq = art.resize((w, h), Image.BILINEAR)
            art = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
            art.paste(sq, ((cw - w) // 2, (ch - h) // 2))
        return art


def chosen() -> str | None:
    """your own mascot's file, or None for Ziova"""
    if MASCOT_DIR.is_dir():
        for f in sorted(MASCOT_DIR.iterdir()):
            if f.suffix.lower() in MASCOT_EXT and not f.name.startswith("."):
                return str(f)
    return None


SQUISH = 0.12                         # how much of Ziova's blink your mascot does: a little squish
MASCOT_CACHE = 240                    # boiled drawings of your mascot kept per process


class Mascot:
    """your own mascot (a picture or a GIF, which plays), drawn at any moment like Ziova: as much of the
    page as Ziova at the same size, its see-through margins trimmed off"""
    tracks = False

    def __init__(self, path: str, E: int = SIZE):
        from .overlays import load_media
        m = load_media(path)
        frames = [np.asarray(f) for f in m.frames]
        al = np.zeros(frames[0].shape[:2], bool)
        for f in frames:
            al |= f[..., 3] > 8
        if not al.any():
            raise ValueError(f"nothing to see in {Path(path).name}")
        ys, xs = np.nonzero(al)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        w0, h0 = x1 - x0, y1 - y0
        k = math.sqrt(E * E * ART_ASPECT / (w0 * h0))
        k = min(k, 1.25 * E / max(w0, h0))                 # a long thin one doesn't run off the page
        aw, ah = max(1, round(w0 * k)), max(1, round(h0 * k))
        self.E, self.aw, self.ah = E, aw, ah
        self.wu, self.hu = float(aw), ah / ART_ASPECT       # (in Ziova's units: its width, its height / aspect)
        self.pad = p = int(math.ceil(BOIL_PX)) + 2 + round(0.03 * max(aw, ah))
        self.frames = [np.asarray(Logo._padded(Image.fromarray(f[y0:y1, x0:x1]).resize((aw, ah), Image.LANCZOS), p))
                       for f in frames]
        self.starts, self.length = m.starts, m.length
        self.cache: dict = {}

    def _drawing(self, i: int, d: int) -> Image.Image:
        k = (i, d)
        if k not in self.cache:
            if len(self.cache) >= MASCOT_CACHE:
                self.cache.pop(next(iter(self.cache)))
            a = self.frames[i].astype(np.float32)
            a[..., :3] *= a[..., 3:] / 255
            g = B.warp(a, 13 * 31 + d, BOIL_PX, BOIL_GRAIN)
            g[..., :3] /= np.maximum(g[..., 3:], 1e-3) / 255
            self.cache[k] = Image.fromarray(np.clip(g + 0.5, 0, 255).astype(np.uint8), "RGBA")
        return self.cache[k]

    def draw(self, t: float, look=None, blink=(1.0, 1.0)) -> Image.Image:
        i = 0
        if len(self.frames) > 1:
            i = int(np.searchsorted(self.starts, t % self.length, side="right")) - 1
            i = max(0, min(i, len(self.frames) - 1))
        art = self._drawing(i, B.index(t))
        sx, sy = 1 + (blink[0] - 1) * SQUISH, 1 + (blink[1] - 1) * SQUISH
        if abs(sx - 1) > 1e-3 or abs(sy - 1) > 1e-3:
            cw, ch = art.size
            w, h = max(1, round(cw * sx)), max(1, round(ch * sy))
            sq = art.resize((w, h), Image.BILINEAR)
            art = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
            art.paste(sq, ((cw - w) // 2, (ch - h) // 2))
        return art


# --------------------------------------------------------------------------
# where and when it peeks
# --------------------------------------------------------------------------
def spots(W: int, H: int, wu: float, hu: float) -> list[dict]:
    """edges it can peek from: anchor on the edge, the way in, and how far in it comes (wu, hu: the
    mascot's size in Ziova's units). The lower right and the very bottom are left alone:
    Shorts/Reels/TikTok put their buttons and caption there."""
    out = []
    for fy in (0.1, 0.2, 0.32, 0.45, 0.58, 0.7):
        out.append({"edge": "left", "at": (0.0, fy * H), "n": (1.0, 0.0), "in": 0.3 * wu})
    for fy in (0.1, 0.2, 0.32, 0.45):
        out.append({"edge": "right", "at": (float(W), fy * H), "n": (-1.0, 0.0), "in": 0.3 * wu})
    for fx in (0.2, 0.42, 0.62, 0.82):
        out.append({"edge": "top", "at": (fx * W, 0.0), "n": (0.0, 1.0), "in": 0.2 * hu})
    r = math.sqrt(0.5)
    E = (wu + hu) / 2
    out.append({"edge": "corner", "at": (0.0, 0.0), "n": (r, r), "in": 0.38 * E})
    out.append({"edge": "corner", "at": (float(W), 0.0), "n": (-r, r), "in": 0.38 * E})
    return out


def _footprint(W: int, H: int, wu: float, hu: float, cx: float, cy: float, q: int) -> tuple[np.ndarray, tuple]:
    """where the mascot (leaning either way) would be, over a q-times-smaller grid"""
    x0, x1 = max(0, int((cx - 0.6 * wu) / q)), min(W // q, int((cx + 0.6 * wu) / q) + 1)
    y0, y1 = max(0, int((cy - 0.45 * hu) / q)), min(H // q, int((cy + 0.45 * hu) / q) + 1)
    if x1 <= x0 or y1 <= y0:
        return np.zeros((0, 0), np.float32), (0, 0, 0, 0)
    yy, xx = np.mgrid[y0:y1, x0:x1]
    r = np.hypot(((xx + 0.5) * q - cx) / (0.56 * wu), ((yy + 0.5) * q - cy) / (0.4 * hu))
    w = (r < 1).astype(np.float32)
    return w, (x0, y0, x1, y1)


class Peek:
    """one peek: in from an edge, a look around, out again. sees(t) is what's drawn around then (the
    planner's ink grid, q px a cell), so it looks at the notes, the playlist, the hook."""

    def __init__(self, t0: float, hold: float, spot: dict, E: int, rng, sees=None, q: int = 6, units=None):
        self.t0, self.hold, self.spot, self.E = t0, hold, spot, E
        wu, hu = units or (E, E)
        self.reach = max(wu, hu)
        self.t1 = t0 + SLIDE_IN + hold + SLIDE_OUT
        n = spot["n"]
        ax, ay = spot["at"]
        out = (abs(n[0]) * 0.64 + abs(n[1]) * 0.5 * hu / wu) * wu     # far enough past the edge to be gone
        self.hide = (ax - n[0] * out, ay - n[1] * out)
        self.show = (ax + n[0] * spot["in"], ay + n[1] * spot["in"])
        # it leans out from behind the edge, top toward the middle of the frame
        side = n[0] if abs(n[0]) > 0.3 else float(rng.choice([-1, 1]))
        self.lean = float(side * rng.uniform(9, 15))
        h0, end = t0 + SLIDE_IN, t0 + SLIDE_IN + hold
        self.blinks = [h0 + rng.uniform(0.6, 1.4)]
        if rng.random() < 0.3:                              # sometimes a double blink
            self.blinks.append(self.blinks[0] + 0.42)
        if hold > 3.0:
            self.blinks.append(end - 0.42)                  # (right after it looks at you)
        self.phase = rng.uniform(0, 2 * math.pi, 2)

        # where it looks: it comes in already looking at what's playing, darts from spot to spot on it,
        # might look at you in between, looks at you before it goes, then glances at the way out
        prev = [None]

        def content(t):
            p = self._point(sees(t) if sees else None, q, rng, prev[0])
            prev[0] = p
            return self._dir(p)

        looks = [(t0, content(t0 + SLIDE_IN * 0.6), 0.0)]
        k = h0 + rng.uniform(0.2, 0.45)
        looked_up = False
        while k < end - 1.0:
            if not looked_up and h0 + 0.7 < k < end - 1.7 and rng.random() < 0.3:
                looks.append((k, (0.0, 0.0), TURN))         # a quick look at you
                looked_up = True
                k += rng.uniform(0.45, 0.7)
                continue
            looks.append((k, content(k), SACCADE))
            k += rng.uniform(0.35, 0.8)
        looks.append((end - 0.8, (0.0, 0.0), TURN))         # at you
        looks.append((end - 0.06, (-n[0], -n[1]) if abs(n[0]) > 0.3 else (float(-side), 0.0), SACCADE))
        self.looks = looks

    def _point(self, mask, q: int, rng, prev):
        """somewhere on what's drawn, away from the eye itself and from where it just looked"""
        cx, cy = self.show
        if mask is None or not mask.any():
            return (cx + (540 - cx) * 0.9, cy + (960 - cy) * 0.9)
        ys, xs = np.nonzero(mask)
        px, py = (xs + 0.5) * q, (ys + 0.5) * q
        far = np.hypot(px - cx, py - cy) > 0.75 * self.reach
        if far.any():
            px, py = px[far], py[far]
        pick = rng.integers(0, len(px), 10)
        best = None
        for i in pick:
            p = (float(px[i]), float(py[i]))
            if prev is None or math.hypot(p[0] - prev[0], p[1] - prev[1]) > 220:
                return p
            best = p
        return best

    def _dir(self, p) -> tuple[float, float]:
        """the iris offset for looking at frame point p from where it peeks (in the eye's own, leaning
        frame): all the way over for anything farther than about one and a half times its width"""
        vx, vy = p[0] - self.show[0], p[1] - self.show[1]
        d = math.hypot(vx, vy)
        if d < 1:
            return 0.0, 0.0
        a = math.radians(self.lean)
        lx, ly = math.cos(a) * vx + math.sin(a) * vy, -math.sin(a) * vx + math.cos(a) * vy
        m = min(1.0, d / (1.6 * self.E)) / d
        return lx * m, ly * m

    def look(self, t: float) -> tuple[float, float]:
        cur = self.looks[0][1]
        for tk, v, dur in self.looks[1:]:
            if t < tk:
                break
            x = min(1.0, (t - tk) / dur) if dur > 0 else 1.0
            p = x * x * x * (x * (6 * x - 15) + 10)        # eases in and out
            cur = (cur[0] + (v[0] - cur[0]) * p, cur[1] + (v[1] - cur[1]) * p)
        x = cur[0] + DRIFT * math.sin(t * 2.3 + self.phase[0])
        y = cur[1] + DRIFT * math.sin(t * 1.7 + self.phase[1])
        m = math.hypot(x, y)
        return (x / m, y / m) if m > 1 else (x, y)        # never past the edge of where it can look

    def blink(self, t: float) -> tuple[float, float]:
        for b in self.blinks:
            dt = t - b
            if 0 <= dt < BLINK[-1][0]:
                for (ta, xa, ya), (tb, xb, yb) in zip(BLINK[:-1], BLINK[1:]):
                    if dt < tb:
                        p = _smooth((dt - ta) / (tb - ta))
                        return xa + (xb - xa) * p, ya + (yb - ya) * p
        return 1.0, 1.0

    def place(self, t: float) -> tuple[float, float, float]:
        """centre and lean at time t"""
        a = t - self.t0
        out_at = SLIDE_IN + self.hold
        if a < SLIDE_IN:
            p = _back_out(a / SLIDE_IN)
            lean = self.lean * (0.3 + 0.7 * _back_out(min(1.0, a / (SLIDE_IN * 1.3)), 2.6))
        elif a < out_at:
            p = 1.0
            lean = self.lean * (1 + 0.06 * math.sin((a - SLIDE_IN) * 1.7))
        else:
            p = 1 - _back_in((a - out_at) / SLIDE_OUT)
            lean = self.lean * (1 - 0.5 * min(1.0, (a - out_at) / SLIDE_OUT))
        x = self.hide[0] + (self.show[0] - self.hide[0]) * p
        y = self.hide[1] + (self.show[1] - self.hide[1]) * p
        return x, y, lean


class PeekEye:
    """the schedule of peeks over the whole video and drawing them; plan it before the workers fork"""

    def __init__(self, W: int, H: int, size: int = SIZE, seed: int = 5, art: str | None = None):
        self.W, self.H, self.E = W, H, int(size)
        self.logo = Mascot(art, self.E) if art else Logo(self.E)
        self.seed = seed
        self.peeks: list[Peek] = []

    def plan(self, total: float, frame_at, log=print, busy=()) -> None:
        """frame_at(t): the frame without the eye, to see where's free. busy: (start, end) of things that
        come and go quickly (the reaction memes), looked at too so a peek never lands on one"""
        W, H, E = self.W, self.H, self.E
        q = 6
        rng = np.random.default_rng(self.seed)
        wu, hu = self.logo.wu, self.logo.hu
        cands = spots(W, H, wu, hu)
        cache = {}

        def ink(t):
            k = round(t, 2)
            if k not in cache:
                f = np.asarray(frame_at(t))
                m = (255 - f.min(axis=2)) > 28
                h, w = H // q, W // q
                m = m[:h * q, :w * q].reshape(h, q, w, q).any(axis=(1, 3))
                d = m.copy()                                # a little room around everything
                for dy in (-2, -1, 1, 2):
                    d |= np.roll(m, dy, 0)
                for dx in (-2, -1, 1, 2):
                    d |= np.roll(m, dx, 1)
                cache[k] = (m, d)
            return cache[k][1]

        t = FIRST + rng.uniform(0, 0.6)
        last = None
        while t < total - (SLIDE_IN + HOLD[0] + SLIDE_OUT) - 0.2:
            hold = float(rng.uniform(*HOLD))
            t1 = t + SLIDE_IN + hold + SLIDE_OUT
            if t1 > total - 0.2:
                hold = total - 0.2 - t - SLIDE_IN - SLIDE_OUT
                t1 = t + SLIDE_IN + hold + SLIDE_OUT
                if hold < 1.6:
                    break
            times = list(np.linspace(t + SLIDE_IN * 0.7, t1 - SLIDE_OUT * 0.5, 4))
            times += [x for a, b in busy if a < t1 and b > t for x in (max(a, t) + 0.25, (max(a, t) + min(b, t1)) / 2)]
            masks = [ink(x) for x in times]
            scored = []
            for s in cands:
                cx, cy = s["at"][0] + s["n"][0] * s["in"], s["at"][1] + s["n"][1] * s["in"]
                w, (x0, y0, x1, y1) = _footprint(W, H, wu, hu, cx, cy, q)
                if w.size == 0:
                    continue
                tot = float(w.sum())
                score = max(float((w * m[y0:y1, x0:x1]).sum()) / tot for m in masks)
                if last is not None and s["edge"] == last["edge"] and abs(s["at"][0] - last["at"][0]) + abs(s["at"][1] - last["at"][1]) < 0.3 * H:
                    score += 0.5                            # somewhere else each time
                scored.append((score, rng.random(), s))
            free = [x for x in scored if x[0] <= FREE]
            if not free:
                t += 0.8                                    # nowhere free right now: try a bit later
                continue
            s = min(free, key=lambda x: x[1])[2]
            seen = {float(x): cache[round(float(x), 2)][0] for x in times}

            def sees(tt, seen=seen):                        # what's drawn nearest then
                return seen[min(seen, key=lambda x: abs(x - tt))]

            self.peeks.append(Peek(t, hold, s, E, rng, sees, q, (wu, hu)))
            last = s
            t = t1 + float(rng.uniform(*GAP))
        log(f"{'Ziova' if self.logo.tracks else 'your mascot'}: {len(self.peeks)} peeks")

    def draw(self, t: float, frame: np.ndarray) -> np.ndarray:
        pk = next((p for p in self.peeks if p.t0 <= t < p.t1), None)
        if pk is None:
            return frame
        cx, cy, lean = pk.place(t)
        cy += -self.E * BOB * (0.5 - 0.5 * math.cos(2 * math.pi * t / BOB_PERIOD))
        im = self.logo.draw(t, pk.look(t) if self.logo.tracks else None, pk.blink(t))
        if M.SCALE != 1.0:                              # a smaller frame: shrunk first, so it turns quicker
            k = M.SCALE
            im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.BILINEAR)
            cx, cy = cx * k, cy * k
        im = im.rotate(-lean, Image.BICUBIC, expand=True)
        a = np.asarray(im, np.float32)
        H, W = frame.shape[:2]
        x0, y0 = int(round(cx - a.shape[1] / 2)), int(round(cy - a.shape[0] / 2))
        xa, ya, xb, yb = max(0, x0), max(0, y0), min(W, x0 + a.shape[1]), min(H, y0 + a.shape[0])
        if xb <= xa or yb <= ya:
            return frame
        frame = np.array(frame, copy=True)
        sub = a[ya - y0:yb - y0, xa - x0:xb - x0]
        al = sub[..., 3:] / 255
        reg = frame[ya:yb, xa:xb].astype(np.float32)
        frame[ya:yb, xa:xb] = (reg + (sub[..., :3] - reg) * al + 0.5).clip(0, 255).astype(np.uint8)
        return frame
