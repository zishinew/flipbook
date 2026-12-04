"""Reactions: a meme and its sound effect on a scene, like the type-beat videos where every sound
that comes in gets a reaction. The library is fltut/assets/reactions: each `<name>.wav` with an
image of the same name (.png .jpg .webp .gif). Drop in a pair to add one.

On a scene: "reactions": [{"name", "at", "beats", "enter", "image", "sound", "db", "where", "rotate", "size", "duck"}]
  name   which one from the library (its sound and picture)
  at     beats from the start of the scene's music (default 4: one bar in)
  beats  how long the picture's up (default: while its sound plays, and a little after)
  enter  "pop" (default: in with a bounce, out by shrinking), "slide" (in from the nearest side of the
         frame and back out that way) or "cut" (just there, then gone)
  image / sound   a file of your own in place of the library's
  db     the sound's level on top of the default (0)
  where  "below" (default: in the free space under the FL picture, never over the notes), "center",
         "top", "left", "right", or [x, y] as fractions of the frame (its middle, just there)
  rotate degrees, clockwise, it rests at (default: each one leans a little its own way)
  size   the picture's longer side in px (default 540, each one a little bigger or smaller around it;
         set, just that)
  duck   dB the music dips under the sound (default 3)
"reaction": "name" is the short form of one reaction one bar in.

The sound is mixed into the scene's soundtrack (not what the visualizer hears). The picture comes in
on its sound (pops in with an overshoot and a tilt, unless it slides or cuts), holds while it plays
(or its beats), and goes; it boils like the rest
of the page, drawn over the frame after the page's own boil. Under the picture, it goes in the biggest
empty band below the middle of the frame for the whole time it's up (place_all, before drawing), shrunk
to fit if the band is short."""
from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
from PIL import Image

from . import audio as A
from . import boil as B
from . import motion as M
from .audio import SR

DIR = Path(__file__).parent / "assets" / "reactions"
IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp", ".gif")
AT_BEATS = 4.0
SIZE = 540
PEAK = 0.5               # every sound effect peaks here (-6 dBFS) before its db
DUCK_DB = 3.0
POP_IN = 0.24            # s
POP_OUT = 0.16
SLIDE_IN = 0.3
SLIDE_OUT = 0.22
ENTERS = ("pop", "slide", "cut")
HOLD_PAD = 0.3           # the picture stays this long past its sound
MIN_HOLD = 0.9
BOIL_PX = 2.2            # its own boil, about the page's
BOTTOM = 0.9             # px fraction: lowest it goes (under the platforms' captions it'd be lost anyway)
MARGIN = 24              # px kept clear above and below it
MIN_FIT = 0.55
VARY = (0.65, 1.10)      # each one's size, around `size`
EDGE = 36                # px it keeps from the sides when it's pushed over
BOIL_GRAIN = 46


def _image_for(stem: Path) -> str | None:
    for ext in IMAGE_EXT:
        p = stem.with_suffix(ext)
        if p.exists():
            return str(p)
    return None


def library() -> list[dict]:
    """every reaction: {"name", "sound", "image", "seconds"}"""
    out = []
    if not DIR.is_dir():
        return out
    for wav in sorted(DIR.glob("*.wav")):
        img = _image_for(wav.with_suffix(""))
        try:
            import wave
            with wave.open(str(wav)) as w:
                secs = w.getnframes() / float(w.getframerate())
        except Exception:
            secs = 0.0
        out.append({"name": wav.stem, "sound": str(wav), "image": img, "seconds": round(secs, 3)})
    return out


def specs(scene: dict) -> list[dict]:
    """a scene's reactions, filled in from the library; ones that can't be found are dropped"""
    raw = scene.get("reactions")
    if raw is None and scene.get("reaction"):
        raw = [{"name": scene["reaction"]}]
    lib = {r["name"]: r for r in library()}
    out = []
    for i, r in enumerate(raw or []):
        if isinstance(r, str):
            r = {"name": r}
        if not isinstance(r, dict) or r.get("off"):
            continue
        base = lib.get(str(r.get("name", "")), {})
        sound = r.get("sound") or base.get("sound")
        image = r.get("image") or base.get("image")
        if sound and not os.path.exists(str(sound)):
            sound = None
        if image and not os.path.exists(str(image)):
            image = None
        if not sound and not image:
            continue
        out.append({**r, "sound": sound, "image": image, "at": float(r.get("at", AT_BEATS)), "_i": i})   # (its place in the list)
    return out


def _sound(path: str, db: float) -> np.ndarray:
    a = A.load_audio(path).copy()
    pk = float(np.abs(a).max()) if len(a) else 0.0
    if pk > 0:
        a *= PEAK / pk * 10 ** (db / 20)
    f = min(len(a), int(0.004 * SR))                 # no click where it starts or stops
    if f:
        a[:f] *= np.linspace(0, 1, f, dtype=np.float32)[:, None]
        a[-f:] *= np.linspace(1, 0, f, dtype=np.float32)[:, None]
    return a


def mix(track: np.ndarray, lead: float, beat: float, rs: list[dict]) -> tuple[np.ndarray, list[tuple]]:
    """the scene's track with each reaction's sound in it (the music ducked a little under it), and
    when each one sits, in scene time: [(spec, start s, sound s)]"""
    out = track.copy()
    when = []
    for r in rs:
        t0 = lead + r["at"] * beat
        i0 = int(round(t0 * SR))
        if i0 >= len(out):
            continue
        secs = 0.0
        if r.get("sound"):
            s = _sound(r["sound"], float(r.get("db", 0) or 0))[:len(out) - i0]
            secs = len(s) / SR
            duck = float(r.get("duck", DUCK_DB) or 0)
            if duck > 0:                               # the music dips under it, smoothly
                env = np.zeros(len(out), np.float32)
                env[i0:i0 + len(s)] = A.envelope(s)
                k = int(0.03 * SR)
                env = np.convolve(env, np.ones(k, np.float32) / k, mode="same")
                out *= (10 ** (-duck * env / 20))[:, None]
            out[i0:i0 + len(s)] += s
        when.append((r, t0, secs))
    return A.soft_limit(out).astype(np.float32), when


def back_out(p: float, s: float = 2.2) -> float:
    p = min(1.0, max(0.0, p)) - 1
    return 1 + (s + 1) * p ** 3 + s * p ** 2


def _ease(p: float) -> float:
    p = min(1.0, max(0.0, p))
    return 1 - (1 - p) ** 3


def _smooth(p: float) -> float:
    p = min(1.0, max(0.0, p))
    return p * p * (3 - 2 * p)


class Reaction:
    """one meme on screen: comes in on its sound (pops, slides or cuts), holds, goes"""

    def __init__(self, spec: dict, t0: float, secs: float, seed: int, end: float | None = None,
                 beat: float | None = None):
        self.t0 = t0
        n = float(spec.get("beats") or 0)
        self.t1 = t0 + (n * beat if n > 0 and beat else max(MIN_HOLD, secs + HOLD_PAD))
        self.enter = str(spec.get("enter") or "pop")
        if self.enter not in ENTERS:
            self.enter = "pop"
        if end is not None:
            self.t1 = min(self.t1, end)
        self.index = spec.get("_i")
        self.where = spec.get("where") or "below"
        self.fit = None                                # its size, once it's fitted (the varied size until then)
        self.at = None                                 # (x, y) once place() found it a spot
        rng = np.random.default_rng(seed)
        self.tilt = float(rng.choice([-1, 1]) * rng.uniform(3.0, 6.5))     # its swing coming in, and its lean
        rot = spec.get("rotate")
        self.turn = 0.0 if rot is None else -float(rot) - self.tilt          # turned: from its lean to there
        # never quite the same twice: its size, how far to the left or right, how high in the free space
        self.vary = float(rng.uniform(*VARY))
        self.side = float(rng.choice([-1, 1]) * rng.uniform(0.35, 1.0)) if rng.random() < 0.8 else float(rng.uniform(-0.3, 0.3))
        self.drop = float(rng.uniform(0, 1))
        if spec.get("size") is not None:               # sized: just that
            self.vary = 1.0
        self.px = float(spec.get("size") or SIZE)
        self.drawings = []
        if spec.get("image"):
            pic = Image.open(spec["image"])
            pic.seek(0)
            pic = pic.convert("RGBA")
            n = float(spec.get("size", SIZE))           # the longer side, at a 4:3 picture's area
            k = min(n * 1.08 / max(pic.size), math.sqrt(n * n * 0.75 / (pic.width * pic.height)))
            pic = pic.resize((max(1, round(pic.width * k)), max(1, round(pic.height * k))), Image.LANCZOS)
            a = np.asarray(pic, np.float32)
            p = int(math.ceil(BOIL_PX)) + 2
            a = np.pad(a, ((p, p), (p, p), (0, 0)))
            a[..., :3] *= a[..., 3:] / 255
            for d in range(B.DRAWINGS):             # its own few drawings, cycled like the page
                g = B.warp(a, seed * 17 + d, BOIL_PX, BOIL_GRAIN)
                g[..., :3] /= np.maximum(g[..., 3:], 1e-3) / 255
                self.drawings.append(Image.fromarray(np.clip(g + 0.5, 0, 255).astype(np.uint8), "RGBA"))

    def active(self, lt: float) -> bool:
        return bool(self.drawings) and self.t0 <= lt < self.t1

    def _centre(self, W: int, H: int) -> tuple[float, float]:
        w = self.where
        if isinstance(w, (list, tuple)) and len(w) == 2:
            return float(w[0]) * W, float(w[1]) * H
        if self.at is not None:
            return self.at
        x, y = {"top": (0.5 * W, 0.3 * H), "left": (0.32 * W, 0.5 * H), "right": (0.68 * W, 0.5 * H),
                "center": (0.5 * W, 0.5 * H)}.get(str(w), (0.5 * W, 0.76 * H))
        return x + self.side * 0.06 * W, y + (self.drop - 0.5) * 0.05 * H

    def size(self) -> tuple[int, int]:
        """its box at rest, tilt included"""
        if not self.drawings:
            return 0, 0
        w, h = self.drawings[0].size
        a = math.radians(abs(self.tilt + self.turn) + 2)
        c, s = abs(math.cos(a)), abs(math.sin(a))
        return (round(w * c + h * s), round(h * c + w * s))

    def place(self, frames: list[np.ndarray]) -> None:
        """under the picture: the tallest band of empty rows below the middle of the frame, across where
        the picture goes (pushed off to the left or right a different amount each time), in every one of
        `frames`; it sits somewhere in that band, shrunk to fit"""
        if self.where not in ("below", "bottom") or not frames or not self.drawings:
            return
        H, W = frames[0].shape[:2]
        bw, bh = self.size()
        bw, bh = bw * self.vary, bh * self.vary
        slack = max(0.0, W / 2 - bw / 2 - EDGE)            # how far off centre it can go and stay whole
        cx = W / 2 + self.side * slack
        x0, x1 = max(0, int(cx - bw / 2) - 20), min(W, int(cx + bw / 2) + 20)
        ink = np.zeros(H, bool)
        for f in frames:
            ink |= ((255 - f[:, x0:x1].min(axis=2)) > 28).any(axis=1)
        lo, hi = int(0.42 * H), int(BOTTOM * H)
        best, run, start = (0, lo), 0, lo
        for y in range(lo, hi):
            if ink[y]:
                run = 0
                continue
            if run == 0:
                start = y
            run += 1
            if run > best[0]:
                best = (run, start)
        room, top = best
        room -= 2 * MARGIN
        if room < 120:                                 # nothing free under it: the default spot
            return
        k = min(1.0, room / bh)
        self.fit = self.vary * max(k, MIN_FIT)         # too tight even shrunk: as big as fits sensibly
        h = bh * max(k, MIN_FIT)
        self.at = (cx, top + MARGIN + h / 2 + self.drop * max(0.0, room - h))

    def draw(self, lt: float, f: np.ndarray) -> None:
        a, b = lt - self.t0, self.t1 - lt
        away = 0.0                                     # sliding: how far off it still is (1: out of frame)
        if self.enter == "cut":
            sc, ang = 1.0, self.tilt
        elif self.enter == "slide":
            sc, ang = 1.0, self.tilt
            away = 1 - min(_ease(a / SLIDE_IN), _smooth(b / SLIDE_OUT))
        elif b < POP_OUT:                              # pops out: shrinks away, quick
            q = b / POP_OUT
            sc, ang = q * q * (0.9 + 0.1 * q), self.tilt * (2 - q)
        else:                                          # pops in with an overshoot, settles into its tilt
            p = a / POP_IN
            sc = back_out(p) if p < 1 else 1.0
            ang = self.tilt * (1 + 1.6 * (1 - min(1.0, p)) ** 2)
            if a < 0.5:                                # a little shake as it lands
                ang += 2.2 * math.sin(a * 46) * (1 - a / 0.5)
        ang += self.turn                               # (0 unless it's turned)
        if sc <= 0.02:
            return
        im = self.drawings[B.index(lt)]
        sc *= self.vary if self.fit is None else self.fit
        k = M.SCALE
        if k != 1.0:                                   # a smaller frame: smaller, where it'd be
            sc *= k
        w, h = max(1, round(im.width * sc)), max(1, round(im.height * sc))
        im = im.resize((w, h), Image.BILINEAR).rotate(ang, Image.BICUBIC, expand=True)
        rgba = np.asarray(im, np.float32)
        H, W = f.shape[:2]
        if k != 1.0:
            cx, cy = self._centre(W / k, H / k)
            cx, cy = cx * k, cy * k
        else:
            cx, cy = self._centre(W, H)
        if away > 0:                                   # from the nearest side, all the way off
            h, w = rgba.shape[:2]
            side = min((cx, 0), (W - cx, 1), (cy, 2), (H - cy, 3))[1]
            far = (cx + w / 2, W - cx + w / 2, cy + h / 2, H - cy + h / 2)[side] * away
            if side < 2:
                cx += far if side else -far
            else:
                cy += far if side == 3 else -far
        x0, y0 = int(round(cx - rgba.shape[1] / 2)), int(round(cy - rgba.shape[0] / 2))
        xa, ya = max(0, x0), max(0, y0)
        xb, yb = min(W, x0 + rgba.shape[1]), min(H, y0 + rgba.shape[0])
        if xb <= xa or yb <= ya:
            return
        sub = rgba[ya - y0:yb - y0, xa - x0:xb - x0]
        al = sub[..., 3:] / 255
        reg = f[ya:yb, xa:xb].astype(np.float32)
        f[ya:yb, xa:xb] = (reg + (sub[..., :3] - reg) * al + 0.5).clip(0, 255).astype(np.uint8)


def attach(v, spec: dict, beat: float, seed: int, log=print, pictures: bool = True) -> None:
    """mix a scene's reactions into its track and give it the pictures to draw (render.build_scenes)"""
    rs = specs(spec)
    v.reactions = []
    if not rs:
        return
    v.track, when = mix(v.track, v.lead, beat, rs)
    end = len(v.track) / SR
    for k, (r, t0, secs) in enumerate(when):
        if t0 + secs > end + 1e-3:
            log(f"reaction {r.get('name', '?')!r} runs past the end of its scene: cut off")
        if pictures:
            v.reactions.append(Reaction(r, t0, secs, seed * 7 + k, end=end, beat=beat))


def draw(scene, lt: float, frame: np.ndarray) -> np.ndarray:
    """the frame with any reaction that's up drawn over it (a copy when one is)"""
    rs = [r for r in getattr(scene, "reactions", ()) if r.active(lt)]
    if not rs:
        return frame
    frame = np.array(frame, copy=True)
    for r in rs:
        r.draw(lt, frame)
    return frame


def boxes(scene, lt: float) -> list[dict]:
    """for the app's preview, to drag them about: each reaction that's up at lt, its place in the scene's
    list, where it sits at rest (its middle, and its box, tilt and all, as fractions of the frame) and how
    big it's drawn (its `size`, as it comes out)"""
    from .views import H, W
    out = []
    for r in getattr(scene, "reactions", ()):
        if r.index is None or not r.active(lt):
            continue
        cx, cy = r._centre(W, H)
        w, h = r.size()
        k = r.vary if r.fit is None else r.fit
        out.append({"i": r.index, "x": round(cx / W, 5), "y": round(cy / H, 5), "w": round(w * k / W, 5), "h": round(h * k / H, 5),
                    "px": r.px, "size": round(r.px * k, 1)})        # (its size as planned, and as it's drawn)
    return out


def place_all(scenes, log=print) -> None:
    """find each reaction under the picture its spot, from its scene's frames while it's up (before
    the render's workers fork, so they all draw it in the same place)"""
    for sc in scenes:
        for r in getattr(sc, "reactions", ()):
            if r.where not in ("below", "bottom") or not r.drawings:
                continue
            ts = np.linspace(r.t0 + 0.05, max(r.t0 + 0.05, r.t1 - 0.05), 4)
            frames = [np.asarray(sc.render(float(t))) for t in ts]
            r.place(frames)
