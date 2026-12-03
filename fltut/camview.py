"""The beat preview with a camera on it. It looks like every other scene (pink strips on the
white page, the condensed title, the spinning sakura, the waveform box), but the
playlist strips sit on a plane that a camera films: a new angle every 2 bars, whipping and
zoom-slamming into each one, punching in on every kick and tilting up on every clap (timed from
the notes). The camera's picture stays inside the strips' own column, so the page around it is
laid out exactly like the other scenes. Plan: a playlist scene with "style": "cam".

"aims": [{"track", "bar", "at", "beats", "zoom", "off"}] points the camera at one pattern for a while
instead of the usual angles: the clip on playlist track `track` that starts at song bar `bar` (none:
whichever of the track's clips is playing or coming next), from `at` beats into the scene for `beats`
beats (8 by default), at the usual shots' distance (`zoom` times as close: 0.5 to 2, 1 by default).
It's one of the camera's angles, only aimed: it whips in, holds on the clip just ahead
of the playhead as it plays (the clip's start while it's still coming), and whips back out.
An aim with "all": true is the whole playlist instead (the scene's bars and every track shown, straight
on: zoomed out the way FL's playlist zooms, the bars squeezed together, the tracks as tall as ever). "glide": beats makes it a smooth zoom there and back, straight on, taking
that long (centered on its start and end) instead of the whip.

"cam_zoom" (0.5 to 2, 1 by default) brings the usual angles closer or further back, and "cam_between":
"all" holds the whole playlist between the aims instead of cutting between angles: zoom in on a pattern
for a while, back out to it all."""
from __future__ import annotations

import math

import numpy as np
from PIL import Image

from . import motion as M
from .stage3d import hit_times
from .views import Playhead, PlaylistView, Row, slide_x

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
AIM_ZOOM = 2.05          # how close an aim is: the usual shots' distance
AIM_BEATS = 8.0


class Aim:
    """the camera on one pattern (or the whole playlist) from t0 to t1 (seconds into the scene);
    target(t) -> (tx, ty). glide: seconds of a smooth zoom there and back (0: it whips)"""

    def __init__(self, t0: float, t1: float, zoom: float, side: int, target, straight: bool = False,
                 glide: float = 0.0):
        self.t0, self.t1, self.zoom, self.target, self.glide = t0, t1, zoom, target, glide
        self.wide = False                              # (the whole playlist)
        self.sq = 1.0                                  # how much the bars are squeezed together
        # like the usual shots: from low left looking along the strips, or from the right; or straight on
        self.yaw, self.pitch, self.roll, self.swing = ((0.0, 0.0, 0.0, 0.0) if straight else
                                                       (-30.0, 6.0, -4.0, 8.0) if side > 0 else (27.0, -10.0, 3.0, -7.0))


def _smooth(x: float) -> float:
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def _expo_out(x: float) -> float:
    x = min(1.0, max(0.0, x))
    return 1 - 2 ** (-10 * x)


def _toward(p: dict, q: dict, w: float) -> dict:
    """p moved w of the way to q as a smooth zoom: the zoom (and the bars' squeeze) evenly, in steps of
    the same ratio, and q's spot on a straight line across the picture, so what it zooms in on stays in view"""
    z0, z1 = p["zoom"], q["zoom"]
    s0, s1 = p.get("sq", 1.0), q.get("sq", 1.0)
    z = z0 * (z1 / z0) ** w
    sq = s0 * (s1 / s0) ** w
    out = dict(p)
    out["tx"] = q["tx"] - (1 - w) * (q["tx"] - p["tx"]) * (z0 * s0) / (z * sq)
    out["ty"] = q["ty"] - (1 - w) * (q["ty"] - p["ty"]) * z0 / z
    for key in ("yaw", "pitch", "roll"):
        out[key] = p[key] + (q[key] - p[key]) * w
    out["zoom"] = z
    out["sq"] = sq
    return out


class PlaneCamera:
    """Where the camera is at time t (seconds into the scene): the same cut, whip, slam, punch and
    clap timing as the Blender stage's camera, aimed at a flat plane."""

    def __init__(self, fps: int, bar_sec: float, kicks, claps, shot_bars: float = SHOT_BARS,
                 shots=None, intro: float = 0.9, drop: bool = False, aims=(), close: float = 1.0, rest=None):
        self.fps = fps
        self.shot_sec = shot_bars * bar_sec
        self.kicks = sorted(kicks)
        self.claps = sorted(claps)
        self.shots = shots or SHOTS
        self.intro = 0.0 if drop else intro
        self.drop = drop                               # the scene hits on a drop: slam in from the first frame
        self.whip = 3.5 / fps                          # half the whip, seconds
        self.aims = list(aims)
        self.close = close                             # the usual angles this many times as close
        self.rest = rest                               # (zoom, squeeze, target) to hold between the aims, not the angles

    def _params(self, k: int, t: float) -> dict:
        s = dict(self.shots[k % len(self.shots)])
        p = min(1.0, max(0.0, (t - k * self.shot_sec) / self.shot_sec))
        e = 1 - (1 - p) ** 3                           # fast off the cut, settling into the shot
        s["zoom"] *= 1 + s["push"] * e
        s["yaw"] += s["swing"] * e
        if self.close != 1.0:
            s["zoom"] *= self.close
        return s

    def _held(self, t: float) -> dict:
        """the whole playlist, straight on, between the aims ("cam_between": "all")"""
        zoom, sq, target = self.rest
        tx, ty = target(t)
        p = dict(tx=tx, ty=ty, zoom=zoom, sq=sq, yaw=0.0, pitch=0.0, roll=0.0)
        if self.drop:
            p["zoom"] /= 1 + 0.45 * math.exp(-t / 0.11)
        return p

    def pose(self, t: float) -> dict:
        t = max(0.0, t)
        sec, whip = self.shot_sec, self.whip
        if self.rest is not None:
            return self._finish(self._held(t), t)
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
        return self._finish(p, t)

    def _finish(self, p: dict, t: float) -> dict:
        whip = self.whip
        for a in self.aims:                            # on a pattern: whip in, hold on it, whip out
            if a.glide > 0:                            # (or a smooth zoom there and back)
                g = a.glide
                w_in = 1.0 if a.t0 <= 0 else _smooth((t - (a.t0 - g / 2)) / g)
                w = min(w_in, 1 - _smooth((t - (a.t1 - g / 2)) / g))
                if w <= 0:
                    continue
                e = 1 - (1 - min(1.0, max(0.0, (t - a.t0) / max(1e-3, a.t1 - a.t0)))) ** 3
                tx, ty = a.target(t)
                q = dict(tx=tx, ty=ty, zoom=a.zoom * (1 + 0.06 * e), sq=a.sq, yaw=a.yaw, pitch=a.pitch, roll=a.roll)
                p = _toward(p, q, w)
                continue
            w_in = 1.0 if a.t0 <= 0 else _smooth((t - (a.t0 - whip)) / (2 * whip))
            w = min(w_in, 1 - _smooth((t - (a.t1 - whip)) / (2 * whip)))
            if w <= 0:
                continue
            e = 1 - (1 - min(1.0, max(0.0, (t - a.t0) / max(1e-3, a.t1 - a.t0)))) ** 3
            tx, ty = a.target(t)
            q = dict(tx=tx, ty=ty, zoom=a.zoom * (1 + 0.15 * e), yaw=a.yaw + a.swing * e, pitch=a.pitch, roll=a.roll)
            if a.t0 > 0 and t >= a.t0:                 # it slams in like a new angle
                q["zoom"] /= 1 + 0.28 * math.exp(-(t - a.t0) / 0.11)
            s0 = p.get("sq", 1.0)
            p = {key: p[key] + (q[key] - p[key]) * w if key in KEYS else p[key] for key in p}
            if a.sq != 1.0 or s0 != 1.0:
                p["sq"] = s0 * (a.sq / s0) ** w
        # handheld
        p["yaw"] += 0.55 * math.sin(2 * math.pi * 0.31 * t + 1.3) + 0.25 * math.sin(2 * math.pi * 0.83 * t)
        p["pitch"] += 0.45 * math.sin(2 * math.pi * 0.27 * t + 0.4) + 0.2 * math.sin(2 * math.pi * 0.97 * t + 2)
        p["roll"] += 0.35 * math.sin(2 * math.pi * 0.19 * t + 2.2)
        p["near"] = p["zoom"]                          # (how close, before the kicks punch it)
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


def _fewer(z: float) -> int:
    """how many times smaller the playlist can be drawn for a picture z times its size: the most
    halvings that still leave it as sharp as the picture"""
    r = 1
    while r < 32 and z * r * 2 <= 1.0:
        r *= 2
    return r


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
        self.overlay = [e for e in self.elements if not isinstance(e, (Row, Playhead))]   # (the waveform box last)
        # where the camera's picture shows: the strips' own column, from under the title to over the credit
        # (a bigger screen: all of it bigger, the camera further back, so the shots frame it the same)
        k = self.ks["screen"]
        self.mx, self.my = (MX, MY) if k == 1.0 else (int(round(MX * k)), int(round(MY * k)))
        self.dist = DIST * k
        self.vp = (self.bx0, self.top - 16, self.bx1, self.top + self.block_h + 24)
        self.tex0 = (self.bx0 - self.mx, self.top - self.my)
        self.tsize = (self.bw + 2 * self.mx, self.block_h + 2 * self.my)
        p, bs = self.proj, self.bar_sec
        b0, b1 = self.start_bar - 1, self.start_bar + self.bars + 1
        kicks = hit_times(p, lambda nm: "kick" in nm.lower(), b0, b1, self.start_bar, bs)
        claps = hit_times(p, lambda nm: any(w in nm.lower() for w in ("clap", "snare")), b0, b1,
                          self.start_bar, bs)
        close = min(2.0, max(0.5, float(self.spec.get("cam_zoom") or 1.0)))
        held = self.spec.get("cam_between") == "all"
        aims = self._aims()
        self.cam = PlaneCamera(self.fps, bs, kicks, claps, float(self.spec.get("shot_bars", SHOT_BARS)),
                               drop=self.enter == "drop", aims=aims, close=close,
                               rest=self._whole() if held else None)
        # the camera can show more than the usual window round the playhead: further back, or all of it
        self.further = held or close < 1.0 or any(a.wide for a in aims)
        self._mips: dict = {}

    def _aims(self) -> list[Aim]:
        """the scene's "aims": the camera on a pattern for a while"""
        p, tpb = self.proj, self.proj.ticks_per_bar
        beat = self.bar_sec / 4
        out = []
        for a in self.spec.get("aims") or []:
            if not isinstance(a, dict) or a.get("off"):
                continue
            glide = max(0.0, float(a.get("glide") or 0)) * beat
            if a.get("all"):                           # the whole playlist
                t0 = float(a.get("at", 0) or 0) * beat
                t1 = t0 + max(0.25, float(a.get("beats") or AIM_BEATS)) * beat
                zoom, sq, target = self._whole()
                aim = Aim(t0, t1, zoom, 1, target, straight=True, glide=glide)
                aim.wide, aim.sq = True, sq
                out.append(aim)
                continue
            if a.get("track") is None:
                continue
            track = int(a["track"])
            if track not in self.tracks:
                continue
            clips = sorted((c.pos / tpb, (c.pos + c.length) / tpb) for c in p.clips if c.track == track and not c.muted)
            if not clips:
                continue
            if a.get("bar") is not None:               # that one clip (the nearest start, if it moved)
                clips = [min(clips, key=lambda c: abs(c[0] - float(a["bar"])))]
            t0 = float(a.get("at", 0) or 0) * beat
            t1 = t0 + max(0.25, float(a.get("beats") or AIM_BEATS)) * beat
            zoom = AIM_ZOOM * min(2.0, max(0.5, float(a.get("zoom") or 1.0)))
            row = self.tracks.index(track)
            ease = max(1.0, glide / self.bar_sec) if glide > 0 else 0.0
            aim = Aim(t0, t1, zoom, 1 if len(out) % 2 == 0 else -1, self._target(clips, row, zoom, ease),
                      straight=glide > 0, glide=glide)
            out.append(aim)
        return out

    def _whole(self):
        """the whole playlist: the scene's bars and every track shown, straight on, the way FL zooms out
        (the bars squeezed together, the tracks as tall): (zoom, squeeze, target(t)). It stays put while
        the playhead goes across it"""
        vx0, vy0, vx1, vy1 = self.vp
        cx, cy = (vx0 + vx1) / 2, (vy0 + vy1) / 2
        xs, xe = self._bx(self.start_bar), self._bx(self.start_bar + self.bars)
        zoom = min(1.0, (vy1 - vy0) / (self.block_h + 40))
        sq = min(1.0, (vx1 - vx0) / max(1.0, (xe - xs) * 1.06 * zoom))
        mid = (xs + xe) / 2
        y = self.top + self.block_h / 2

        def at(t: float):
            return (self.bx0 + mid - self.scroll(t) - cx) / self.bw, (y - cy) / self.block_h
        return zoom, sq, at

    def _target(self, clips, row: int, zoom: float, ease: float = 0.0):
        """where the camera looks at time t: just ahead of the playhead on the clip that's playing (or
        coming next; or the last one, once they've all gone by), as (tx, ty). A glide's (`ease` bars)
        takes clips a bar or less apart as one run, so it follows the playhead along them instead of
        hopping clip to clip, and eases over to the next run"""
        vx0, vy0, vx1, vy1 = self.vp
        cx, cy = (vx0 + vx1) / 2, (vy0 + vy1) / 2
        y = self.top + row * (self.rh + self.gap) + self.rh / 2
        wide = self.strips[0].shape[1] - self.bw
        if ease > 0:
            runs = []
            for a, b in clips:
                if runs and a - runs[-1][1] <= 1.0:
                    runs[-1] = (runs[-1][0], max(runs[-1][1], b))
                else:
                    runs.append((a, b))
            clips = runs

        def spot(a: float, b: float, cur: float) -> float:
            ahead = 0.3 * self.vis_bars / zoom
            x_bar = (a + b) / 2 if b - a < 2 * ahead else min(max(cur + ahead, a + ahead), b - ahead)
            sx = min(max(0.0, (cur - self.ph_frac * self.vis_bars - self.b0) * self.ppb), wide)
            x = self.bx0 + (x_bar - self.b0) * self.ppb - sx
            x = min(max(x, self.bx0 - self.mx / 2), self.bx1 + self.mx / 2)
            return (x - cx) / self.bw

        def at(t: float):
            cur = self.start_bar + t / self.bar_sec    # the bar at the playhead
            i = next((k for k, (a, b) in enumerate(clips) if b > cur), len(clips) - 1)
            x = spot(*clips[i], cur)
            if ease > 0 and i > 0 and clips[i - 1][1] <= cur:   # from the run just gone by
                x0 = spot(*clips[i - 1], cur)
                x = x0 + (x - x0) * _smooth((cur - clips[i - 1][1]) / ease)
            return x, (y - cy) / self.block_h
        return at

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
                a, b = sx - self.mx, sx + self.bw + self.mx
                if a < 0 or b > K.shape[1]:
                    pad = np.zeros((K.shape[0], b - a, 3), np.float32)
                    lo, hi = max(0, a), min(K.shape[1], b)
                    if hi > lo:
                        pad[:, lo - a:hi - a] = K[:, lo:hi]
                    K = pad
                else:
                    K = K[:, a:b]
                x, blur = slide_x(ct, e.t0, self.bx0 - self.mx, K.shape[1], e.side, self.fps)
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
                a, ws = int(round((sx - self.mx) * k)), int(round((self.bw + 2 * self.mx) * k))
                K = np.zeros((Ks.shape[0], ws, 3), np.float32)
                lo, hi = max(0, a), min(Ks.shape[1], a + ws)
                if hi > lo:
                    K[:, lo - a:hi - a] = Ks[:, lo:hi]
                x, blur = slide_x(ct, e.t0, self.bx0 - self.mx, self.bw + 2 * self.mx, e.side, self.fps)
                M.lay(tex, K, x - x0, e.y - y0, op, blur, ready=True)
            else:
                M.lay(tex, e.K, e.x - x0, e.y0 - y0, op * 0.85)
        return Image.fromarray(tex)

    def _homography(self, t: float, x0: float | None = None) -> np.ndarray:
        """3x3: texture px -> picture px (inside the viewport); x0: the texture's left edge on the page,
        when it isn't the usual window's"""
        p = self.cam.pose(t)
        vx0, vy0, vx1, vy1 = self.vp
        cx, cy = (vx0 + vx1) / 2, (vy0 + vy1) / 2
        sq = p.get("sq", 1.0)                          # the bars squeezed together round the middle
        tx, ty = cx + p["tx"] * self.bw * (sq if sq != 1.0 else 1), cy + p["ty"] * self.block_h
        R = _rot(p["yaw"], p["pitch"], p["roll"])
        f = self.dist * p["zoom"]
        t3 = np.array([0.0, 0.0, self.dist]) - R @ np.array([tx, ty, 0.0])
        Kc = np.array([[f, 0, cx - vx0], [0, f, cy - vy0], [0, 0, 1.0]])
        Hp = Kc @ np.column_stack([R[:, 0], R[:, 1], t3])
        T = np.array([[1, 0, self.tex0[0] if x0 is None else x0], [0, 1, self.tex0[1]], [0, 0, 1.0]])
        if sq != 1.0:
            return Hp @ np.array([[sq, 0, cx * (1 - sq)], [0, 1.0, 0], [0, 0, 1.0]]) @ T
        return Hp @ T

    def _picture(self, tex: Image.Image, ct: float, wide=None) -> np.ndarray:
        """wide: (its left edge on the page, (how many times narrower, shorter), its full size) for a
        texture wider than the usual window (_texture_wide)"""
        vx0, vy0, vx1, vy1 = self.vp
        size = (vx1 - vx0, vy1 - vy0)
        dt = 0.5 / self.fps                            # half-frame shutter either side
        x0 = None if wide is None else wide[0]
        ha, hb = self._homography(ct - dt, x0), self._homography(ct + dt, x0)
        tw, th = self.tsize if wide is None else wide[2]
        pts = np.array([[0, 0, 1], [tw, 0, 1], [0, th, 1], [tw, th, 1], [tw / 2, th / 2, 1]], float).T

        def proj(Hm):
            q = Hm @ pts
            return q[:2] / q[2]

        move = float(np.abs(proj(ha) - proj(hb)).max())
        n = 1 if move < 3 else min(QUICK_BLUR if self.ctx.plan.get("quick") else 9, int(math.ceil(move / 3)))
        k = M.SCALE
        kx, ky = (k, k) if wide is None else (k / wide[1][0], k / wide[1][1])   # the texture's size
        if k != 1.0:                                   # a smaller frame: the same shot at its size
            size = (int(round(size[0] * k)), int(round(size[1] * k)))
        if k != 1.0 or kx != 1.0 or ky != 1.0:
            Sk, Si = np.diag([kx, ky, 1.0]), np.diag([1 / k, 1 / k, 1.0])
        acc = None
        for i in range(n):
            ts = ct if n == 1 else ct - dt + 2 * dt * i / (n - 1)
            Hi = np.linalg.inv(self._homography(ts, x0))
            if k != 1.0 or kx != 1.0 or ky != 1.0:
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

    def _span(self, ct: float):
        """the strips' px (from b0) the camera shows round ct, when it's more than the usual window
        round the playhead: (a, b); else None"""
        sx = self.scroll(ct)
        lo, hi = sx - self.mx, sx + self.bw + self.mx
        vw, vh = self.vp[2] - self.vp[0], self.vp[3] - self.vp[1]
        sw = self.strips[0].shape[1]
        a, b = math.inf, -math.inf
        dt = 0.5 / self.fps
        for t in (ct - dt, ct + dt):
            Hi = np.linalg.inv(self._homography(t))
            for px, py in ((0, 0), (vw, 0), (0, vh), (vw, vh), (vw / 2, 0), (vw / 2, vh)):
                q = Hi @ np.array([px, py, 1.0])
                if q[2] <= 1e-9:                       # (looking out past the plane's horizon: all of it)
                    a, b = -math.inf, math.inf
                    break
                x = q[0] / q[2] + lo
                a, b = min(a, x), max(b, x)
        a, b = max(0.0, a - 8), min(float(sw), b + 8)
        if a >= lo and b <= hi:
            return None
        a, b = int(math.floor(a)), int(math.ceil(b))
        return (a, b) if b > a else None

    def _mip(self, K: np.ndarray, rx: int, ry: int) -> np.ndarray:
        """K at the frame's size (motion.SCALE), then rx times narrower and ry times shorter, kept"""
        key = (id(K), rx, ry)
        m = self._mips.get(key)
        if m is None or m[0] is not K or m[1] != M.SCALE:
            small = K if M.SCALE == 1.0 else M.fitted(K, M.SCALE)
            fx, fy = min(rx, small.shape[1]), min(ry, small.shape[0])   # (a thin line stays a line)
            if fx > 1 or fy > 1:
                h, w = small.shape[0] // fy, small.shape[1] // fx
                b = np.asarray(small[:h * fy, :w * fx], np.float32)
                small = b.reshape(h, fy, w, fx, *b.shape[2:]).mean(axis=(1, 3), dtype=np.float32)
            m = (K, M.SCALE, small)
            self._mips[key] = m
        return m[2]

    def _texture_wide(self, ct: float, op: float, a: int, b: int, rx: int, ry: int) -> Image.Image:
        """_texture() over the strips' px a..b, rx times narrower and ry times shorter: the playlist from
        further back"""
        k = M.SCALE
        left = self.bx0 + a - self.scroll(ct)          # its left edge on the page
        y0 = self.tex0[1]
        tex = np.full((max(1, int(round(self.tsize[1] * k / ry))), max(1, int(round((b - a) * k / rx))), 3), 255, np.uint8)
        for e in self.layers:
            if ct < e.t0:
                continue
            if isinstance(e, Row):
                Ks = self._mip(e.K, rx, ry)
                ia, ws = int(round(a * k / rx)), tex.shape[1]
                K = np.zeros((Ks.shape[0], ws, 3), np.float32)
                lo, hi = max(0, ia), min(Ks.shape[1], ia + ws)
                if hi > lo:
                    K[:, lo - ia:hi - ia] = Ks[:, lo:hi]
                x, blur = slide_x(ct, e.t0, left, b - a, e.side, self.fps)
                M.lay(tex, K, (x - left) / rx, (e.y - y0) / ry, op, blur / rx, ready=True)
            else:
                M.lay(tex, self._mip(e.K, rx, ry), (e.x - left) / rx, (e.y0 - y0) / ry, op * 0.85, ready=True)
        return Image.fromarray(tex)

    def render(self, lt: float) -> np.ndarray:
        if lt < self.lead:
            if self.hook is not None:
                return self.hook.draw(lt, self.ctx.canvas().copy())
            return self.ctx.canvas()
        ct = lt - self.lead
        op = self.alpha(ct)
        arr = self.ctx.canvas().copy()
        vx0, vy0, vx1, vy1 = self.vp
        span = self._span(ct) if self.further else None
        if span is None:
            pic = self._picture(self._texture(ct, op), ct)
        else:                                          # further back: more of the playlist, smaller
            a, b = span
            pose = self.cam.pose(ct)
            rx, ry = _fewer(pose["near"] * pose.get("sq", 1.0)), _fewer(pose["near"])
            left = self.bx0 + a - self.scroll(ct)
            pic = self._picture(self._texture_wide(ct, op, a, b, rx, ry), ct, (left, (rx, ry), (b - a, self.tsize[1])))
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
        if self.enter == "drop" and ct < 0.4:          # the hit; after that the camera punches on the kicks
            arr = self.drop_fx(ct, arr)
        return arr
