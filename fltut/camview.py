"""The beat preview with a camera on it. It looks like every other scene (pink strips on the
white page, the condensed title, the spinning sakura, the two little visualizer tiles), but the
playlist strips sit on a plane that a camera films: a new angle every 2 bars, whipping and
zoom-slamming into each one, punching in on every kick and tilting up on every clap (timed from
the notes). The camera's picture stays inside the strips' own column, so the page around it is
laid out exactly like the other scenes. Plan: a playlist scene with "style": "cam"."""
from __future__ import annotations

import math

import numpy as np
from PIL import Image

from . import motion as M
from . import style as S
from .stage3d import hit_times
from .titles import WaveBox
from .views import H, BW, BX0, BX1, BarTile, Playhead, PlaylistView, Row, ScopeTile, slide_x

SHOT_BARS = 2.0          # bars per camera angle
QUICK_BLUR = 3           # a quick preview's motion blur: up to this many moments of the shutter (the video: 9)
DIST = 850.0             # camera distance in px: how strong the perspective is
MX, MY = 340, 90         # px of playlist kept around the column, for the angled views

# targets are offsets from the column's center (fractions of its width / height); angles in degrees
SHOTS = [
    # tight on the playhead from low left, looking down the strips at what's coming
    dict(tx=-0.36, ty=0.02, zoom=1.95, yaw=-34.0, pitch=7.0, roll=-4.0, push=0.16, swing=8.0),
    # close on the top tracks, from the right
    dict(tx=0.12, ty=-0.24, zoom=2.15, yaw=27.0, pitch=-10.0, roll=3.0, push=0.14, swing=-7.0),
    # a quick wider sweep across the playlist, tipped back
    dict(tx=-0.08, ty=0.04, zoom=1.35, yaw=-20.0, pitch=-15.0, roll=-2.0, push=0.14, swing=10.0),
    # low and close on the bottom tracks (the drums)
    dict(tx=-0.22, ty=0.26, zoom=2.05, yaw=31.0, pitch=-18.0, roll=4.0, push=0.15, swing=-6.0),
]
KEYS = ("tx", "ty", "zoom", "yaw", "pitch", "roll")


def _smooth(x: float) -> float:
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def _expo_out(x: float) -> float:
    x = min(1.0, max(0.0, x))
    return 1 - 2 ** (-10 * x)


class PlaneCamera:
    """Where the camera is at time t (seconds into the scene): the same cut, whip, slam, punch and
    clap timing as the Blender stage's camera, aimed at a flat plane."""

    def __init__(self, fps: int, bar_sec: float, kicks, claps, shot_bars: float = SHOT_BARS,
                 shots=None, intro: float = 0.9, drop: bool = False):
        self.fps = fps
        self.shot_sec = shot_bars * bar_sec
        self.kicks = sorted(kicks)
        self.claps = sorted(claps)
        self.shots = shots or SHOTS
        self.intro = 0.0 if drop else intro
        self.drop = drop                               # the scene hits on a drop: slam in from the first frame
        self.whip = 3.5 / fps                          # half the whip, seconds

    def _params(self, k: int, t: float) -> dict:
        s = dict(self.shots[k % len(self.shots)])
        p = min(1.0, max(0.0, (t - k * self.shot_sec) / self.shot_sec))
        e = 1 - (1 - p) ** 3                           # fast off the cut, settling into the shot
        s["zoom"] *= 1 + s["push"] * e
        s["yaw"] += s["swing"] * e
        return s

    def pose(self, t: float) -> dict:
        t = max(0.0, t)
        sec, whip = self.shot_sec, self.whip
        k = int(t // sec)
        p = self._params(k, t)
        ta, tb = k * sec, (k + 1) * sec
        if t > tb - whip:                              # whip into the next angle, centered on the downbeat
            q = self._params(k + 1, t)
            s = _smooth((t - (tb - whip)) / (2 * whip))
            p = {key: p[key] + (q[key] - p[key]) * s if key in KEYS else p[key] for key in p}
        elif k > 0 and t < ta + whip:
            q = self._params(k - 1, t)
            s = _smooth((t - (ta - whip)) / (2 * whip))
            p = {key: q[key] + (p[key] - q[key]) * s if key in KEYS else p[key] for key in p}
        # whip overshoot: the camera swings past on the cut (motion blur smears it)
        dc = t - round(t / sec) * sec
        if t > sec * 0.5 and abs(dc) < 2 * whip:
            w = math.sin(math.pi * (dc / (2 * whip) + 1) / 2) ** 2
            sg = 1 if int(round(t / sec)) % 2 else -1
            p["yaw"] += sg * 16 * w
            p["roll"] += sg * 7 * w
        # zoom slam into every new angle: it lands a little wide and snaps in
        if k > 0 or self.drop:
            p["zoom"] /= 1 + (0.28 if k else 0.45) * math.exp(-max(0.0, t - ta) / 0.11)
        if self.intro > 0 and t < self.intro:          # fly in from a wider, turned view
            g = _expo_out(t / self.intro)
            p["zoom"] /= 1 + 1.2 * (1 - g)
            p["yaw"] += 22 * (1 - g)
            p["roll"] += -9 * (1 - g)
        # handheld
        p["yaw"] += 0.55 * math.sin(2 * math.pi * 0.31 * t + 1.3) + 0.25 * math.sin(2 * math.pi * 0.83 * t)
        p["pitch"] += 0.45 * math.sin(2 * math.pi * 0.27 * t + 0.4) + 0.2 * math.sin(2 * math.pi * 0.97 * t + 2)
        p["roll"] += 0.35 * math.sin(2 * math.pi * 0.19 * t + 2.2)
        # kick punch
        j = np.searchsorted(self.kicks, t, side="right") - 1
        if j >= 0:
            pk = math.exp(-(t - self.kicks[j]) / 0.09)
            p["zoom"] /= 1 - 0.085 * pk
            p["roll"] += (1.5 if j % 2 else -1.5) * pk
        # clap: a short tilt up
        j = np.searchsorted(self.claps, t, side="right") - 1
        if j >= 0:
            pc = math.exp(-(t - self.claps[j]) / 0.1)
            p["pitch"] += 1.8 * pc
            p["yaw"] += (0.9 if j % 2 else -0.9) * pc
        return p


def _rot(yaw: float, pitch: float, roll: float) -> np.ndarray:
    a, b, c = (math.radians(v) for v in (yaw, pitch, roll))
    ry = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    rx = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
    rz = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    return rz @ rx @ ry


class CameraPlaylistView(PlaylistView):
    def build(self):
        super().build()
        self.layers = [e for e in self.elements if isinstance(e, (Row, Playhead))]
        # the two little side tiles give way to the visualizer box under the playlist
        self.overlay = [e for e in self.elements if not isinstance(e, (Row, Playhead, BarTile, ScopeTile))]
        self.box = None
        if self.spec.get("visualizer") and self.audio is not None:
            mono = np.asarray(self.audio, np.float32).mean(1)
            under = self.top + self.block_h + 100           # below the credit
            self.box = WaveBox(mono, (BX0 + BX1) / 2, under + (H - under) / 2, color=S.PINK,
                               delay=0.0 if self.enter in ("drop", "cut") else 0.25)
        # where the camera's picture shows: the strips' own column, from under the title to over the credit
        self.vp = (BX0, self.top - 16, BX1, self.top + self.block_h + 24)
        self.tex0 = (BX0 - MX, self.top - MY)
        self.tsize = (BW + 2 * MX, self.block_h + 2 * MY)
        p, bs = self.proj, self.bar_sec
        b0, b1 = self.start_bar - 1, self.start_bar + self.bars + 1
        kicks = hit_times(p, lambda nm: "kick" in nm.lower(), b0, b1, self.start_bar, bs)
        claps = hit_times(p, lambda nm: any(w in nm.lower() for w in ("clap", "snare")), b0, b1,
                          self.start_bar, bs)
        self.cam = PlaneCamera(self.fps, bs, kicks, claps, float(self.spec.get("shot_bars", SHOT_BARS)),
                               drop=self.enter == "drop")

    def _texture(self, ct: float, op: float) -> Image.Image:
        """the playlist plane: the strips (wider than the column) and the playhead, as on the page"""
        tw, th = self.tsize
        x0, y0 = self.tex0
        if M.SCALE != 1.0:
            return self._texture_scaled(ct, op)
        tex = np.full((th, tw, 3), 255, np.uint8)
        sx = self.scroll(ct)
        for e in self.layers:
            if ct < e.t0:
                continue
            if isinstance(e, Row):
                K = e.K
                a, b = sx - MX, sx + BW + MX
                if a < 0 or b > K.shape[1]:
                    pad = np.zeros((K.shape[0], b - a, 3), np.float32)
                    lo, hi = max(0, a), min(K.shape[1], b)
                    if hi > lo:
                        pad[:, lo - a:hi - a] = K[:, lo:hi]
                    K = pad
                else:
                    K = K[:, a:b]
                x, blur = slide_x(ct, e.t0, BX0 - MX, K.shape[1], e.side, self.fps)
                M.lay(tex, K, x - x0, e.y - y0, op, blur)
            else:
                M.lay(tex, e.K, e.x - x0, e.y0 - y0, op * 0.85)
        return Image.fromarray(tex)

    def _texture_scaled(self, ct: float, op: float) -> Image.Image:
        """_texture() for a smaller frame (motion.SCALE): each strip's window cut from it shrunk once"""
        k = M.SCALE
        tw, th = self.tsize
        x0, y0 = self.tex0
        tex = np.full((int(round(th * k)), int(round(tw * k)), 3), 255, np.uint8)
        sx = self.scroll(ct)
        for e in self.layers:
            if ct < e.t0:
                continue
            if isinstance(e, Row):
                Ks = M.fitted(e.K, k)
                a, ws = int(round((sx - MX) * k)), int(round((BW + 2 * MX) * k))
                K = np.zeros((Ks.shape[0], ws, 3), np.float32)
                lo, hi = max(0, a), min(Ks.shape[1], a + ws)
                if hi > lo:
                    K[:, lo - a:hi - a] = Ks[:, lo:hi]
                x, blur = slide_x(ct, e.t0, BX0 - MX, BW + 2 * MX, e.side, self.fps)
                M.lay(tex, K, x - x0, e.y - y0, op, blur, ready=True)
            else:
                M.lay(tex, e.K, e.x - x0, e.y0 - y0, op * 0.85)
        return Image.fromarray(tex)

    def _homography(self, t: float) -> np.ndarray:
        """3x3: texture px -> picture px (inside the viewport)"""
        p = self.cam.pose(t)
        vx0, vy0, vx1, vy1 = self.vp
        cx, cy = (vx0 + vx1) / 2, (vy0 + vy1) / 2
        tx, ty = cx + p["tx"] * BW, cy + p["ty"] * self.block_h
        R = _rot(p["yaw"], p["pitch"], p["roll"])
        f = DIST * p["zoom"]
        t3 = np.array([0.0, 0.0, DIST]) - R @ np.array([tx, ty, 0.0])
        Kc = np.array([[f, 0, cx - vx0], [0, f, cy - vy0], [0, 0, 1.0]])
        Hp = Kc @ np.column_stack([R[:, 0], R[:, 1], t3])
        return Hp @ np.array([[1, 0, self.tex0[0]], [0, 1, self.tex0[1]], [0, 0, 1.0]])

    def _picture(self, tex: Image.Image, ct: float) -> np.ndarray:
        vx0, vy0, vx1, vy1 = self.vp
        size = (vx1 - vx0, vy1 - vy0)
        dt = 0.5 / self.fps                            # half-frame shutter either side
        ha, hb = self._homography(ct - dt), self._homography(ct + dt)
        pts = np.array([[0, 0, 1], [self.tsize[0], 0, 1], [0, self.tsize[1], 1],
                        [self.tsize[0], self.tsize[1], 1], [self.tsize[0] / 2, self.tsize[1] / 2, 1]], float).T

        def proj(Hm):
            q = Hm @ pts
            return q[:2] / q[2]

        move = float(np.abs(proj(ha) - proj(hb)).max())
        n = 1 if move < 3 else min(QUICK_BLUR if self.ctx.plan.get("quick") else 9, int(math.ceil(move / 3)))
        k = M.SCALE
        if k != 1.0:                                   # a smaller frame: the same shot at its size
            size = (int(round(size[0] * k)), int(round(size[1] * k)))
            Sk, Si = np.diag([k, k, 1.0]), np.diag([1 / k, 1 / k, 1.0])
        acc = None
        for i in range(n):
            ts = ct if n == 1 else ct - dt + 2 * dt * i / (n - 1)
            Hi = np.linalg.inv(self._homography(ts))
            if k != 1.0:
                Hi = Sk @ Hi @ Si
            Hi /= Hi[2, 2]
            im = tex.transform(size, Image.PERSPECTIVE, tuple(Hi.ravel()[:8]), resample=Image.BILINEAR,
                               fillcolor=(255, 255, 255))
            if n == 1:
                return np.asarray(im)
            if acc is None:
                acc = np.asarray(im).astype(np.uint16)  # (9 x 255 fits)
            else:
                acc += np.asarray(im)
        return ((acc * 2 + n) // (2 * n)).astype(np.uint8)   # the mean, rounded half up

    def render(self, lt: float) -> np.ndarray:
        if lt < self.lead:
            if self.hook is not None:
                return self.hook.draw(lt, self.ctx.canvas().copy())
            return self.ctx.canvas()
        ct = lt - self.lead
        op = self.alpha(ct)
        arr = self.ctx.canvas().copy()
        vx0, vy0, vx1, vy1 = self.vp
        pic = self._picture(self._texture(ct, op), ct)
        k = M.SCALE
        if k != 1.0:
            vx0, vy0 = int(round(vx0 * k)), int(round(vy0 * k))
            vx1, vy1 = vx0 + pic.shape[1], vy0 + pic.shape[0]
        reg = arr[vy0:vy1, vx0:vx1]
        if (reg == 255).all():                         # (on the white page: just the picture)
            reg[...] = pic
        else:                                          # multiplied, like ink: a * b / 255, rounded
            m = reg.astype(np.uint16) * pic + 128
            reg[...] = (m + (m >> 8)) >> 8
        for e in self.overlay:
            e.draw(ct, arr, op)
        if self.box is not None and k != 1.0:
            b = self.box
            r0, r1 = max(0, int(round(b.y0 * k))), min(arr.shape[0], int(round((b.y0 + b.h + 61) * k)) + 1)
            c0, c1 = max(0, int(round(b.x0 * k))), min(arr.shape[1], int(round((b.x0 + b.w) * k)) + 1)
            f = arr[r0:r1, c0:c1].astype(np.float32)
            b.draw(f, ct, op, origin=(c0, r0), s=k)
            arr[r0:r1, c0:c1] = np.clip(f + 0.5, 0, 255).astype(np.uint8)
        elif self.box is not None:                     # (in float, just the box's rows)
            b = self.box
            r0, r1 = max(0, b.y0), min(arr.shape[0], b.y0 + b.h + 61)
            c0, c1 = max(0, b.x0), min(arr.shape[1], b.x0 + b.w)
            f = arr[r0:r1, c0:c1].astype(np.float32)
            b.draw(f, ct, op, origin=(c0, r0))
            arr[r0:r1, c0:c1] = np.clip(f + 0.5, 0, 255).astype(np.uint8)
        if self.enter == "drop" and ct < 0.4:          # the hit; after that the camera punches on the kicks
            arr = self.drop_fx(ct, arr)
        return arr
