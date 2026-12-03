"""Overlays: your own GIFs, videos and pictures, or one of the presets drawn here in the page's pink
(sakura, falling petals, sparkles, a circle that draws itself around something...), laid over a scene
where you put them.

On a scene: "overlays": [{...}]        on the hook (the first scene's intro): "intro_overlays": [{...}]
  src      a preset's name (PRESETS, the visualizers among them: visualizers.py) or a file: .gif .webp
           .png .apng .jpg, .mp4 .mov .m4v .webm; "label" for words you write:
  text     a label's words (a new line starts a new line)
  style    a label's look: "plain" (in the colour, the default), "box" (white on a box of the colour)
           or "ink" (near black)
  size     a label's size: 1 is the titles' size; it's as wide as its words (no "w")
  width    a label's box: its lines run this far (a fraction of the frame's width) and wrap
  x, y     its middle, as fractions of the frame (0.5, 0.5: the centre)
  w        its width, as a fraction of the frame's width (default: the preset's own)
  at       beats from the scene's music (from the hook's start, for the intro); default 0
  beats    how many beats it stays up; none: to the end of the scene (to the drop, for the hook)
  enter    "pop" (default for most), "fade", "slide" or "cut": how it comes in and goes
  blend    "normal", "multiply" (white goes clear: drawings on paper) or "screen" (black goes clear:
           sparkles and light on black)
  opacity  0-1 (default 1)
  rotate   degrees, clockwise
  flip     mirrored left to right
  speed    how fast it plays (default 1)
  feather  its edges fade out over this much of its shorter side (0-0.5; the clips' default 0.3)
  wobble   your file boils with the page (drawn under the page's hand-drawn wobble); the presets are
           drawn boiling already
  seed     another shuffle of a preset's petals, sparkles...
  bars     a visualizer's bars (or columns)
  off      left out

Files are decoded once: GIFs and pictures into memory, videos (their first VIDEO_SECONDS, looped, at
most VIDEO_FPS and VIDEO_SIDE px) into a cache in ~/.cache/fltut/overlays that every render worker
reads. A .webm or .mov keeps its transparency. Drawn over the frame after the page's boil, under the
peeking mascot and the reactions."""
from __future__ import annotations

import hashlib
import json
import math
import os
import subprocess
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageSequence

from . import boil as B
from . import motion as M
from . import style as S
from .visualizers import KINDS as VISUALIZERS

W, H = 1080, 1920
PINK = S.ACCENT                      # the plan's accent (see style.set_look)
SOFT = (255, 150, 185)
DARK = (34, 30, 38)


@S.on_change
def _recolor():
    global PINK, SOFT
    PINK = S.ACCENT
    SOFT = (255, 150, 185) if S.ACCENT == S.DEFAULT_ACCENT else S._mix(S.ACCENT, S.BG, 0.5)

CACHE = os.path.join(os.path.expanduser("~"), ".cache", "fltut", "overlays")
CACHE_LIMIT = 4 << 30                # bytes of decoded video kept; the oldest go first
VIDEO_SECONDS = 12.0
VIDEO_FPS = 30.0
VIDEO_SIDE = 720
PICTURE_SIDE = 1920
GIF_FRAMES = 600
IMAGE_EXT = (".gif", ".webp", ".png", ".apng", ".jpg", ".jpeg")
VIDEO_EXT = (".mp4", ".mov", ".m4v", ".webm", ".mkv")
ENTER = 0.28                         # s: pop/fade/slide in
EXIT = 0.2
VERSION = 1


# --------------------------------------------------------------------------
# your files
# --------------------------------------------------------------------------
class Media:
    """a picture's, GIF's or video's frames (RGBA uint8) and when each one starts; it loops"""

    def __init__(self, frames, starts, length: float):
        self.frames = frames
        self.starts = np.asarray(starts, np.float64)
        self.length = max(1e-3, float(length))
        h, w = frames[0].shape[:2]
        self.aspect = h / w

    def at(self, t: float) -> np.ndarray:
        if len(self.starts) == 1:
            return self.frames[0]
        i = int(np.searchsorted(self.starts, t % self.length, side="right")) - 1
        return np.asarray(self.frames[max(0, min(i, len(self.frames) - 1))])


_media: dict = {}


def load_media(path: str, grade: bool = False) -> Media:
    path = os.path.abspath(os.path.expanduser(path))
    st = os.stat(path)
    key = (path, st.st_mtime, st.st_size, grade)
    if key not in _media:
        ext = Path(path).suffix.lower()
        _media[key] = _video(path, grade) if ext in VIDEO_EXT else _picture(path)
    return _media[key]


def _fit(im: Image.Image, side: int) -> Image.Image:
    k = side / max(im.size)
    if k >= 1:
        return im
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)


def _picture(path: str) -> Media:
    im = Image.open(path)
    frames, starts, t = [], [], 0.0
    many = getattr(im, "n_frames", 1) > 1
    for i, fr in enumerate(ImageSequence.Iterator(im)):
        if i >= GIF_FRAMES:
            break
        frames.append(np.asarray(_fit(fr.convert("RGBA"), VIDEO_SIDE if many else PICTURE_SIDE)))
        starts.append(t)
        d = fr.info.get("duration") or im.info.get("duration") or 100
        t += (d if d >= 20 else 100) / 1000            # as browsers do: a 0-10 ms delay plays at 100 ms
    if not frames:
        raise ValueError(f"no picture in {os.path.basename(path)}")
    return Media(frames, starts, t)


def _probe(path: str) -> dict:
    from .audio import ffmpeg_bin
    ff = ffmpeg_bin()
    probe = os.path.join(os.path.dirname(ff), "ffprobe")
    r = subprocess.run([probe if os.path.exists(probe) else "ffprobe", "-v", "error", "-select_streams", "v:0",
                        "-show_entries", "stream=codec_name,width,height,avg_frame_rate,r_frame_rate:"
                        "stream_side_data=rotation:format=duration", "-of", "json", path],
                       capture_output=True, text=True)
    info = json.loads(r.stdout or "{}")
    if not info.get("streams"):
        raise ValueError(f"no video in {os.path.basename(path)}")
    s = info["streams"][0]

    def rate(v):
        try:
            a, b = str(v).split("/")
            return float(a) / float(b) if float(b) else 0.0
        except ValueError:
            return 0.0

    w, h = int(s["width"]), int(s["height"])
    rot = 0
    for sd in s.get("side_data_list") or []:
        if "rotation" in sd:
            rot = int(float(sd["rotation"]))
    if abs(rot) % 180 == 90:                          # phone video: ffmpeg turns it upright as it decodes
        w, h = h, w
    dur = float((info.get("format") or {}).get("duration") or s.get("duration") or 0) or VIDEO_SECONDS
    return {"codec": s.get("codec_name", ""), "w": w, "h": h,
            "fps": rate(s.get("avg_frame_rate")) or rate(s.get("r_frame_rate")) or 30.0, "dur": dur}


def _video(path: str, grade: bool) -> Media:
    from .audio import ffmpeg_bin
    p = _probe(path)
    k = min(1.0, VIDEO_SIDE / max(p["w"], p["h"]))
    w, h = max(2, round(p["w"] * k / 2) * 2), max(2, round(p["h"] * k / 2) * 2)
    fps = min(VIDEO_FPS, p["fps"])
    secs = min(VIDEO_SECONDS, p["dur"])
    st = os.stat(path)
    key = hashlib.sha1(f"{path}:{st.st_size}:{st.st_mtime}:{w}x{h}:{fps}:{secs}:{grade}:{VERSION}"
                       .encode()).hexdigest()[:16]
    raw, meta = os.path.join(CACHE, key + ".rgba"), os.path.join(CACHE, key + ".json")
    if not (os.path.exists(raw) and os.path.exists(meta)):
        os.makedirs(CACHE, exist_ok=True)
        dec = {"vp9": ["-c:v", "libvpx-vp9"], "vp8": ["-c:v", "libvpx"]}.get(p["codec"], [])   # keeps the alpha
        cmd = [ffmpeg_bin(), "-v", "error", *dec, "-t", f"{secs:.3f}", "-i", path, "-an",
               "-vf", f"fps={fps:.4f},scale={w}:{h}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgba", "-"]
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        n, size = 0, w * h * 4
        tmp = f"{raw}.{os.getpid()}.part"            # (two renders may fill the cache at once)
        with open(tmp, "wb") as out:
            while True:
                buf = proc.stdout.read(size)
                if len(buf) < size:
                    break
                if grade:
                    from .footage import grade as G
                    a = np.frombuffer(buf, np.uint8).reshape(h, w, 4).copy()
                    a[..., :3] = G(a[..., :3])
                    buf = a.tobytes()
                out.write(buf)
                n += 1
        proc.wait()
        if n == 0:
            os.remove(tmp)
            raise ValueError(f"couldn't read the video in {os.path.basename(path)}")
        os.replace(tmp, raw)
        with open(tmp + ".json", "w") as f:
            json.dump({"n": n, "w": w, "h": h, "fps": fps}, f)
        os.replace(tmp + ".json", meta)
        _trim(keep=raw)
    with open(meta) as f:
        m = json.load(f)
    frames = np.memmap(raw, np.uint8, "r", shape=(m["n"], m["h"], m["w"], 4))
    return Media(frames, np.arange(m["n"]) / m["fps"], m["n"] / m["fps"])


def _trim(keep: str) -> None:
    """the cache stays under CACHE_LIMIT: the least recently made go"""
    try:
        fs = sorted((os.path.join(CACHE, f) for f in os.listdir(CACHE) if f.endswith(".rgba")), key=os.path.getmtime)
        total = sum(os.path.getsize(f) for f in fs)
        for f in fs:
            if total <= CACHE_LIMIT:
                break
            if f == keep:
                continue
            total -= os.path.getsize(f)
            for g in (f, f[:-5] + ".json"):
                if os.path.exists(g):
                    os.remove(g)
    except OSError:
        pass


# --------------------------------------------------------------------------
# drawing helpers
# --------------------------------------------------------------------------
def _over(canvas: np.ndarray, a: np.ndarray, x0: int, y0: int, op: float = 1.0) -> None:
    """RGBA uint8 `a` laid over a premultiplied float canvas (rgb 0-255, alpha 0-1)"""
    h, w = a.shape[:2]
    Hc, Wc = canvas.shape[:2]
    xa, ya, xb, yb = max(0, x0), max(0, y0), min(Wc, x0 + w), min(Hc, y0 + h)
    if xb <= xa or yb <= ya or op <= 0.003:
        return
    s = a[ya - y0:yb - y0, xa - x0:xb - x0].astype(np.float32)
    al = s[..., 3:] / 255 * op
    reg = canvas[ya:yb, xa:xb]
    reg[..., :3] = s[..., :3] * al + reg[..., :3] * (1 - al)
    reg[..., 3:] = al + reg[..., 3:] * (1 - al)


def _straight(canvas: np.ndarray) -> np.ndarray:
    a = canvas[..., 3:]
    rgb = canvas[..., :3] / np.maximum(a, 1e-4)
    return np.concatenate([np.clip(rgb, 0, 255), np.clip(a * 255, 0, 255)], -1).astype(np.uint8)


def _mask_sprite(size: int, draw, color=None, ss: int = 4, aspect: float = 1.0) -> np.ndarray:
    """an RGBA sprite in one colour, its shape drawn by draw(ImageDraw, w, h) at ss times the size"""
    w, h = size, max(1, round(size * aspect))
    m = Image.new("L", (w * ss, h * ss), 0)
    draw(ImageDraw.Draw(m), w * ss, h * ss)
    m = np.asarray(m.resize((w, h), Image.BOX), np.uint8)
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = PINK if color is None else color
    out[..., 3] = m
    return out


def _resample(pts: np.ndarray, step: float) -> tuple[np.ndarray, np.ndarray]:
    """points every `step` px along a polyline, and how far along each is (px)"""
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    if d[-1] <= 0:
        return pts[:1], np.zeros(1)
    s = np.arange(0, d[-1] + 1e-6, max(0.5, step))
    return np.stack([np.interp(s, d, pts[:, 0]), np.interp(s, d, pts[:, 1])], 1), s


def _stroke(dr: ImageDraw.ImageDraw, pts: np.ndarray, width: float, upto: float = 1.0, ss: int = 2) -> None:
    """a brush stroke along `pts` (px), drawn on as far as `upto` of its length, thinner at both ends"""
    if upto <= 0 or len(pts) < 2:
        return
    r0 = width / 2
    p, s = _resample(pts, r0 * 0.3)
    L = s[-1] if s[-1] > 0 else 1.0
    n = max(1, int(len(p) * min(1.0, upto)))
    end = s[n - 1]
    for (x, y), d in zip(p[:n], s[:n]):
        r = r0 * (0.4 + 0.6 * min(1.0, d / (0.1 * L), (L - d) / (0.16 * L), (end - d) / (0.05 * L) + 0.5))
        r *= ss
        dr.ellipse((x * ss - r, y * ss - r, x * ss + r, y * ss + r), fill=255)


def _jitter(pts: np.ndarray, seed: int, amp: float) -> np.ndarray:
    """a slightly different hand on every drawing: a smooth wander along the line"""
    rng = np.random.default_rng(seed)
    u = np.linspace(0, 1, len(pts))
    out = pts.copy()
    for ax in (0, 1):
        f, g = rng.uniform(1.5, 3.5, 2)
        a, b = rng.uniform(0, 2 * np.pi, 2)
        out[:, ax] += amp * (0.65 * np.sin(2 * np.pi * f * u + a) + 0.35 * np.sin(2 * np.pi * g * 1.7 * u + b))
    return out


def _bezier(p0, c, p1, n: int = 80) -> np.ndarray:
    t = np.linspace(0, 1, n)[:, None]
    p0, c, p1 = (np.asarray(v, np.float64) for v in (p0, c, p1))
    return (1 - t) ** 2 * p0 + 2 * (1 - t) * t * c + t * t * p1


def _ease(p: float) -> float:
    p = min(1.0, max(0.0, p))
    return 1 - (1 - p) ** 3


def back_out(p: float, s: float = 2.2) -> float:
    p = min(1.0, max(0.0, p)) - 1
    return 1 + (s + 1) * p ** 3 + s * p ** 2


def _smooth(p: float) -> float:
    p = min(1.0, max(0.0, p))
    return p * p * (3 - 2 * p)


# --------------------------------------------------------------------------
# presets
# --------------------------------------------------------------------------
class Preset:
    label = ""
    aspect = 1.0          # height / width
    w = 0.4               # where it starts out: width (of the frame's) and middle
    x = 0.5
    y = 0.5
    blend = "normal"
    enter = "pop"
    opacity = 1.0
    feather = 0.0

    def __init__(self, seed: int):
        self.seed = seed

    def frame(self, u: float, dw: int, dh: int, beat: float) -> np.ndarray:
        raise NotImplementedError


class Sprites(Preset):
    """a few sprites moving about the box: subclasses say where each one is"""

    def sprites(self) -> list[list[Image.Image]]:
        raise NotImplementedError

    def place(self, u: float, dw: int, dh: int, beat: float):
        """[(kind, x px, y px, size px, squash 0-1 (negative: its back), angle deg, opacity)]"""
        raise NotImplementedError

    def __init__(self, seed: int):
        super().__init__(seed)
        self.kinds = []
        for k, spr in enumerate(self.sprites()):
            front = [Image.fromarray(d) for d in B.sprite_drawings(spr, seed * 13 + k)]
            self.kinds.append((front, [im.transpose(Image.FLIP_LEFT_RIGHT) for im in front]))

    def frame(self, u, dw, dh, beat):
        canvas = np.zeros((dh, dw, 4), np.float32)
        d = B.index(u)
        for kind, x, y, size, squash, ang, op in self.place(u, dw, dh, beat):
            if op <= 0.01 or size < 2:
                continue
            front, back = self.kinds[kind]
            spr = (front if squash >= 0 else back)[d]
            s = size * spr.height / max(spr.size)
            im = spr.resize((max(2, int(s * spr.width / spr.height * max(0.08, abs(squash)))), max(2, int(s))),
                            Image.BILINEAR)
            if ang:
                im = im.rotate(ang, resample=Image.BICUBIC, expand=True)
            a = np.asarray(im)
            _over(canvas, a, int(x) - a.shape[1] // 2, int(y) - a.shape[0] // 2, op)
        return _straight(canvas)


def _edge_fade(x, y, dw, dh, k=0.08):
    """softly gone near the box's edges, so nothing is cut off along a line"""
    m = min(x / (k * dw), (dw - x) / (k * dw), y / (k * dh), (dh - y) / (k * dh))
    return _smooth(m)


class SakuraP(Preset):
    label = "Sakura"
    w, x, y = 0.3, 0.8, 0.14
    SPIN = -99.0                       # degrees a second (views.SAKURA_SPIN), clockwise

    def __init__(self, seed):
        super().__init__(seed)
        from .views import SAKURA_IMAGE, Sakura
        s = Sakura()
        src = np.asarray(Image.open(SAKURA_IMAGE).convert("RGBA"), np.float32) / 255
        al, lum = src[..., 3], src[..., :3].mean(-1)
        dark = al * (1 - lum)
        d = np.clip(dark / max(float(dark.max()), 1e-6) * 3.4, 0, 1)        # stronger than the page's corner flower
        rgba = np.zeros(src.shape, np.float32)
        rgba[..., :3] = 255 - d[..., None] * (255 - np.asarray(PINK, np.float32))   # pink line work, white fill
        rgba[..., 3] = al * 255
        r = int(math.ceil(s.reach)) + 2
        cx, cy = int(round(s.c[0])), int(round(s.c[1]))
        pad = np.zeros((2 * r, 2 * r, 4), np.float32)
        ys, xs = slice(max(0, cy - r), cy + r), slice(max(0, cx - r), cx + r)
        part = rgba[ys, xs]
        oy, ox = max(0, cy - r) - (cy - r), max(0, cx - r) - (cx - r)
        pad[oy:oy + part.shape[0], ox:ox + part.shape[1]] = part
        im = Image.fromarray(pad.astype(np.uint8), "RGBA").resize((512, 512), Image.LANCZOS)
        self.drawings = [Image.fromarray(a) for a in B.sprite_drawings(np.asarray(im), seed, amp=0.008)]

    def frame(self, u, dw, dh, beat):
        im = self.drawings[B.index(u)].resize((dw, dh), Image.BILINEAR)
        return np.asarray(im.rotate(self.SPIN * u, resample=Image.BICUBIC))


class Petals(Sprites):
    label = "Falling petals"
    aspect, w = 16 / 9, 1.0
    enter = "fade"

    def sprites(self):
        from .stage3d import petal_image
        return [petal_image(96, PINK, PINK)]

    def __init__(self, seed):
        super().__init__(seed)
        rng = np.random.default_rng(seed)
        self.p = [dict(x=rng.uniform(0, 1), y=rng.uniform(0, 1), vy=rng.uniform(0.04, 0.085), vx=rng.uniform(0.012, 0.04),
                       amp=rng.uniform(0.02, 0.06), fs=rng.uniform(0.25, 0.6), ff=rng.uniform(0.4, 1.1),
                       ph=rng.uniform(0, 6.28), size=rng.uniform(0.034, 0.06), rot=rng.uniform(0, 360),
                       spin=rng.choice([-1, 1]) * rng.uniform(30, 90)) for _ in range(18)]

    def place(self, u, dw, dh, beat):
        m = 0.06
        for q in self.p:
            y = ((q["y"] + q["vy"] * u * 16 / 9 * dw / dh) % (1 + 2 * m) - m) * dh
            x = ((q["x"] + q["vx"] * u + q["amp"] * math.sin(2 * math.pi * q["fs"] * u + q["ph"])) % (1 + 2 * m) - m) * dw
            c = math.cos(2 * math.pi * q["ff"] * u + q["ph"])
            yield 0, x, y, q["size"] * dw, c, q["rot"] + q["spin"] * u, _edge_fade(x, y, dw, dh, 0.05)


def _star(dr, w, h, inner=0.26):
    cx, cy, r = w / 2, h / 2, min(w, h) / 2 * 0.98
    pts = []
    for k in range(8):
        a = math.pi / 4 * k - math.pi / 2
        rr = r if k % 2 == 0 else r * inner
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    # concave sides: each edge bowed in toward the middle
    out = []
    for i in range(8):
        p0, p1 = np.array(pts[i]), np.array(pts[(i + 1) % 8])
        for t in np.linspace(0, 1, 8, endpoint=False):
            q = p0 + (p1 - p0) * t
            pull = math.sin(math.pi * t) * 0.10
            out.append(tuple(q + (np.array([cx, cy]) - q) * pull))
    dr.polygon(out, fill=255)


def _dot(dr, w, h):
    dr.ellipse((w * 0.08, h * 0.08, w * 0.92, h * 0.92), fill=255)


class Sparkles(Sprites):
    label = "Sparkles"
    w, x, y = 0.5, 0.5, 0.3

    def sprites(self):
        return [_mask_sprite(128, _star), _mask_sprite(48, _dot)]

    def __init__(self, seed):
        super().__init__(seed)
        rng = np.random.default_rng(seed)
        pts = []
        while len(pts) < 16:                           # spread out: none on top of another
            p = rng.uniform(0.1, 0.9, 2)
            if all(np.hypot(*(p - q)) > 0.17 for q in pts) or rng.random() < 0.03:
                pts.append(p)
        self.p = [dict(x=p[0], y=p[1], kind=0 if i < 9 else 1,
                       size=rng.uniform(0.15, 0.3) if i < 9 else rng.uniform(0.03, 0.05),
                       per=rng.uniform(1.3, 2.3), ph=rng.uniform(0, 1), rot=rng.uniform(-12, 12))
                  for i, p in enumerate(pts)]

    def place(self, u, dw, dh, beat):
        for q in self.p:
            p = (u / q["per"] + q["ph"]) % 1
            if p > 0.75:
                continue
            s = math.sin(math.pi * p / 0.75) ** 0.6
            yield q["kind"], q["x"] * dw, q["y"] * dh, q["size"] * dw * s, 1, q["rot"] + 50 * p, 1.0


def _heart(dr, w, h):
    t = np.linspace(0, 2 * np.pi, 200)
    x = 16 * np.sin(t) ** 3
    y = -(13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t))
    x = (x + 17) / 34 * w
    y = (y + 17.5) / 31 * h
    dr.polygon(list(zip(x, y)), fill=255)


def _note(dr, w, h):
    """an eighth note: a tilted head, its stem and a curled flag"""
    hx, hy, rx, ry = w * 0.34, h * 0.8, w * 0.24, h * 0.15
    head = [(hx + rx * math.cos(a) * math.cos(-0.45) - ry * math.sin(a) * math.sin(-0.45),
             hy + rx * math.cos(a) * math.sin(-0.45) + ry * math.sin(a) * math.cos(-0.45))
            for a in np.linspace(0, 2 * np.pi, 60)]
    dr.polygon(head, fill=255)
    sx = hx + rx * 0.86
    dr.rectangle((sx - w * 0.055, h * 0.08, sx + w * 0.02, hy - ry * 0.2), fill=255)
    flag = _bezier((sx, h * 0.08), (sx + w * 0.5, h * 0.2), (sx + w * 0.3, h * 0.55), 40)
    back = _bezier((sx + w * 0.26, h * 0.5), (sx + w * 0.36, h * 0.3), (sx, h * 0.26), 40)
    dr.polygon([tuple(p) for p in flag] + [tuple(p) for p in back], fill=255)


def _notes2(dr, w, h):
    """two beamed eighth notes"""
    for hx in (w * 0.22, w * 0.7):
        hy, rx, ry = h * 0.82, w * 0.17, h * 0.12
        dr.polygon([(hx + rx * math.cos(a) * math.cos(-0.45) - ry * math.sin(a) * math.sin(-0.45),
                     hy + rx * math.cos(a) * math.sin(-0.45) + ry * math.sin(a) * math.cos(-0.45))
                    for a in np.linspace(0, 2 * np.pi, 60)], fill=255)
        sx = hx + rx * 0.86
        dr.rectangle((sx - w * 0.04, h * 0.12, sx + w * 0.012, hy - ry * 0.2), fill=255)
    x0, x1 = w * 0.22 + w * 0.17 * 0.86 - w * 0.04, w * 0.7 + w * 0.17 * 0.86 + w * 0.012
    dr.polygon([(x0, h * 0.1), (x1, h * 0.04), (x1, h * 0.17), (x0, h * 0.23)], fill=255)


class Rising(Sprites):
    """sprites drifting up through the box, swaying, fading near the top"""
    aspect, w = 1.5, 0.28
    n = 6
    sizes = (0.2, 0.3)

    def __init__(self, seed):
        super().__init__(seed)
        rng = np.random.default_rng(seed)
        self.p = [dict(kind=int(rng.integers(len(self.kinds))), x=rng.uniform(0.25, 0.75), per=rng.uniform(2.6, 3.6),
                       ph=(i + rng.uniform(-0.2, 0.2)) / self.n, sw=rng.uniform(0.6, 1.1), sph=rng.uniform(0, 6.28),
                       size=rng.uniform(*self.sizes), tilt=rng.uniform(8, 16) * rng.choice([-1, 1]))
                  for i in range(self.n)]

    def place(self, u, dw, dh, beat):
        for q in self.p:
            p = (u / q["per"] + q["ph"]) % 1
            grow = _ease(p / 0.14)
            op = 1 - _smooth((p - 0.7) / 0.3)
            x = (q["x"] + 0.12 * math.sin(2 * math.pi * q["sw"] * p * 2 + q["sph"])) * dw
            y = (0.9 - 0.8 * p) * dh
            ang = q["tilt"] * math.sin(2 * math.pi * q["sw"] * p * 2 + q["sph"] + 1.2)
            yield q["kind"], x, y, q["size"] * dw * grow, 1, ang, op


class Hearts(Rising):
    label = "Hearts"
    x, y = 0.78, 0.7

    def sprites(self):
        return [_mask_sprite(128, _heart, aspect=31 / 34)]


class Notes(Rising):
    label = "Music notes"
    x, y = 0.22, 0.7
    sizes = (0.24, 0.34)

    def sprites(self):
        return [_mask_sprite(96, _note, aspect=1.5), _mask_sprite(120, _notes2, aspect=1.1)]


def _confetti_piece(color):
    return _mask_sprite(64, lambda dr, w, h: dr.rectangle((0, 0, w, h), fill=255), color=color, aspect=0.5)


class Confetti(Sprites):
    label = "Confetti"
    aspect, w = 16 / 9, 1.0
    enter = "fade"

    def sprites(self):
        return [_confetti_piece(PINK), _confetti_piece(SOFT), _confetti_piece(DARK),
                _mask_sprite(48, _dot, color=PINK)]

    def __init__(self, seed):
        super().__init__(seed)
        rng = np.random.default_rng(seed)
        self.p = [dict(kind=int(rng.choice(4, p=[0.45, 0.25, 0.15, 0.15])), x=rng.uniform(0, 1), y=rng.uniform(0, 1),
                       vy=rng.uniform(0.09, 0.16), amp=rng.uniform(0.01, 0.035), fs=rng.uniform(0.3, 0.8),
                       ff=rng.uniform(0.9, 2.4), ph=rng.uniform(0, 6.28), size=rng.uniform(0.016, 0.028),
                       rot=rng.uniform(0, 360), spin=rng.choice([-1, 1]) * rng.uniform(90, 260)) for _ in range(46)]

    def place(self, u, dw, dh, beat):
        m = 0.04
        for q in self.p:
            y = ((q["y"] + q["vy"] * u * 16 / 9 * dw / dh) % (1 + 2 * m) - m) * dh
            x = ((q["x"] + q["amp"] * math.sin(2 * math.pi * q["fs"] * u + q["ph"])) % (1 + 2 * m) - m) * dw
            c = math.cos(2 * math.pi * q["ff"] * u + q["ph"]) if q["kind"] < 3 else 1
            yield q["kind"], x, y, q["size"] * dw, c, q["rot"] + q["spin"] * u, _edge_fade(x, y, dw, dh, 0.04)


class Vinyl(Preset):
    label = "Record"
    w, x, y = 0.26, 0.8, 0.84
    SPIN = -200.0                     # 33 1/3 rpm, clockwise

    def __init__(self, seed):
        super().__init__(seed)
        n, ss = 512, 3
        R = n * ss / 2
        im = Image.new("RGBA", (n * ss, n * ss), (0, 0, 0, 0))
        dr = ImageDraw.Draw(im)
        c = R
        dr.ellipse((c - R * 0.97, c - R * 0.97, c + R * 0.97, c + R * 0.97), fill=PINK + (255,))
        for r in np.arange(0.44, 0.93, 0.055):
            k = R * r
            dr.ellipse((c - k, c - k, c + k, c + k), outline=(255, 108, 152, 255), width=max(1, int(ss * 1.6)))
        k = R * 0.36
        dr.ellipse((c - k, c - k, c + k, c + k), fill=(255, 255, 255, 255))
        k2 = R * 0.3
        dr.ellipse((c - k2, c - k2, c + k2, c + k2), outline=PINK + (255,), width=int(ss * 3))
        for y, half in ((-0.17, 0.15), (-0.1, 0.09)):     # two lines of label text: they show it turning
            dr.rounded_rectangle((c - R * half, c + R * y - R * 0.022, c + R * half, c + R * y + R * 0.022),
                                 radius=R * 0.022, fill=PINK + (255,))
        dr.rounded_rectangle((c - R * 0.11, c + R * 0.12, c + R * 0.11, c + R * 0.16), radius=R * 0.02, fill=SOFT + (255,))
        k = R * 0.045
        dr.ellipse((c - k, c - k, c + k, c + k), fill=DARK + (255,))
        disc = np.asarray(im.resize((n, n), Image.LANCZOS))
        self.drawings = [Image.fromarray(a) for a in B.sprite_drawings(disc, seed, amp=0.006)]
        sh = Image.new("L", (n * ss, n * ss), 0)          # a still shine across it (the light doesn't turn)
        ds = ImageDraw.Draw(sh)
        for a0, a1 in ((300, 330), (120, 150)):
            ds.pieslice((c - R * 0.9, c - R * 0.9, c + R * 0.9, c + R * 0.9), a0, a1, fill=255)
        k = R * 0.42
        ds.ellipse((c - k, c - k, c + k, c + k), fill=0)
        shine = np.zeros((n, n, 4), np.uint8)
        shine[..., :3] = 255
        shine[..., 3] = (np.asarray(sh.resize((n, n), Image.BOX), np.float32) * 0.22).astype(np.uint8)
        p = (self.drawings[0].width - n) // 2
        self.shine = Image.fromarray(np.pad(shine, ((p, p), (p, p), (0, 0))))

    def frame(self, u, dw, dh, beat):
        im = self.drawings[B.index(u)].rotate(self.SPIN * u, resample=Image.BICUBIC)
        im.alpha_composite(self.shine.resize(im.size))
        return np.asarray(im.resize((dw, dh), Image.LANCZOS))


class Lines(Preset):
    """hand-drawn pink line work that draws itself on, then boils"""
    enter = "fade"
    width = 0.03                      # of the box's width

    def strokes(self, dw: int, dh: int, u: float, beat: float):
        """[(points px, how much of it is drawn)]"""
        raise NotImplementedError

    def frame(self, u, dw, dh, beat):
        ss = 2
        m = Image.new("L", (dw * ss, dh * ss), 0)
        dr = ImageDraw.Draw(m)
        d = B.index(u)
        wid = max(2.0, self.width * dw)
        amp = max(1.0, 0.006 * max(dw, dh))
        for k, (pts, upto) in enumerate(self.strokes(dw, dh, u, beat)):
            _stroke(dr, _jitter(np.asarray(pts, np.float64), self.seed * 101 + k * 7 + d, amp), wid, upto, ss)
        out = np.zeros((dh, dw, 4), np.uint8)
        out[..., :3] = PINK
        out[..., 3] = np.asarray(m.resize((dw, dh), Image.BOX))
        return out


class Circle(Lines):
    label = "Circle it"
    aspect, w, y = 0.62, 0.55, 0.45
    DRAW = 0.5

    def strokes(self, dw, dh, u, beat):
        m = self.width * dw + 0.012 * dw
        rx, ry = dw / 2 - m, dh / 2 - m
        rng = np.random.default_rng(self.seed)
        ph = rng.uniform(0, 6.28)
        th = np.linspace(0, 2 * np.pi * 1.12, 220)
        r = 1 + 0.03 * np.sin(2 * th + ph) - 0.06 * th / (2 * np.pi)
        a = th - 0.85 * np.pi
        pts = np.stack([dw / 2 + rx * r * np.cos(a), dh / 2 + ry * r * np.sin(a)], 1)
        return [(pts, _ease(u / self.DRAW))]


class Arrow(Lines):
    label = "Arrow"
    aspect, w, x, y = 0.5, 0.34, 0.3, 0.62
    width = 0.034

    def strokes(self, dw, dh, u, beat):
        bob = 0.02 * dw * math.sin(2 * math.pi * max(0.0, u - 0.5) / 0.8) if u > 0.5 else 0.0
        p0, c, p1 = np.array([0.07 * dw, 0.8 * dh]), np.array([0.42 * dw, 0.02 * dh]), np.array([0.84 * dw, 0.5 * dh])
        tan = (p1 - c) / np.linalg.norm(p1 - c)
        off = tan * bob
        shaft = _bezier(p0 + off, c + off, p1 + off)
        tip = p1 + off
        out = [(shaft, _ease(u / 0.35))]
        for side in (1, -1):
            a = math.radians(152 * side)
            d = np.array([tan[0] * math.cos(a) - tan[1] * math.sin(a), tan[0] * math.sin(a) + tan[1] * math.cos(a)])
            out.append((np.stack([tip, tip + d * 0.2 * dw]), _ease((u - 0.33) / 0.14)))
        return out


class Underline(Lines):
    label = "Underline"
    aspect, w, y = 0.2, 0.55, 0.56
    width = 0.022

    def strokes(self, dw, dh, u, beat):
        a = _bezier((0.04 * dw, 0.42 * dh), (0.5 * dw, 0.72 * dh), (0.96 * dw, 0.3 * dh))
        b = _bezier((0.9 * dw, 0.56 * dh), (0.5 * dw, 0.86 * dh), (0.12 * dw, 0.7 * dh))
        return [(a, _ease(u / 0.28)), (b, _ease((u - 0.26) / 0.22))]


class Burst(Lines):
    label = "Burst"
    w, y = 0.5, 0.45
    enter = "cut"
    width = 0.024

    def strokes(self, dw, dh, u, beat):
        p = (u % beat) / beat if beat > 0 else (u % 0.5) / 0.5
        ext = back_out(p / 0.2) if p < 0.2 else 1.0 if p < 0.55 else max(0.0, 1 - (p - 0.55) / 0.4) ** 2
        rng = np.random.default_rng(self.seed)
        cx, cy, R = dw / 2, dh / 2, min(dw, dh) / 2
        out = []
        for k in range(12):
            a = 2 * math.pi * k / 12 + rng.uniform(-0.1, 0.1)
            L = (0.24 if k % 2 == 0 else 0.15) * R
            r0 = 0.5 * R + 0.06 * R * ext
            r1 = r0 + L * ext
            if r1 - r0 < 1:
                continue
            out.append((np.array([[cx + r0 * math.cos(a), cy + r0 * math.sin(a)],
                                  [cx + r1 * math.cos(a), cy + r1 * math.sin(a)]]), 1.0))
        return out


def _fill(text: str, width: float, measure) -> list[str]:
    """text broken at spaces into lines as full as fit `width` (a word wider gets a line of its own)"""
    lines, cur = [], ""
    for wd in text.split():
        t = f"{cur} {wd}" if cur else wd
        if cur and measure(t) > width:
            lines.append(cur)
            cur = wd
        else:
            cur = t
    return lines + [cur] if cur or not lines else lines


class Label(Preset):
    """words you write on the video, in the titles' type; boils with the page"""
    label = "Label"
    x, y = 0.5, 0.72
    PX = 62                           # the titles' size, px on the full frame
    SS = 2                            # drawn this many times bigger, then shrunk to fit
    WRAP = 680                        # a longer line wraps, as the titles do in the screen's column

    def __init__(self, seed: int, text: str, style: str = "plain", size: float = 1.0, align: str = "center",
                 width: float | None = None):
        super().__init__(seed)
        self.style = style if style in ("plain", "box", "ink") else "plain"
        align = align if align in ("left", "right") else "center"
        px = max(8, int(round(self.PX * min(4.0, max(0.2, size)) * self.SS)))
        lines = [ln.strip() for ln in (text or "").split("\n")] or [""]
        f = S.font(px, None, S.TEXT_WEIGHT)
        # its lines run as far as they can and wrap, as in a text box: to its width, if it has one
        room = (min(1.0, max(0.05, width)) * W if width else self.WRAP) * self.SS
        lines = [part for ln in lines for part in (_fill(ln, room, f.getlength) if f.getlength(ln) > room else [ln])]
        masks = [S.text_mask(ln or " ", px, weight=S.TEXT_WEIGHT) for ln in lines]
        step = int(round(px * 1.23))
        tw = max(m.shape[1] for m, _ in masks)
        if width:                                     # a box that wide (its words lined up in it)
            tw = max(tw, int(round(room)))
        pad_x, pad_y = (int(px * 0.42), int(px * 0.26)) if self.style == "box" else (0, 0)
        th = step * (len(lines) - 1) + int(px * 1.02)
        W_, H_ = tw + 2 * pad_x, th + 2 * pad_y
        text_m = np.zeros((H_, W_), np.float32)
        for i, (m, base) in enumerate(masks):         # each line centred (or to a side), on its baseline
            x0 = pad_x + {"left": 0, "right": tw - m.shape[1]}.get(align, (tw - m.shape[1]) // 2)
            y0 = pad_y + int(px * 0.78) + i * step - int(round(base))
            ya, yb = max(0, y0), min(H_, y0 + m.shape[0])
            if yb > ya:
                text_m[ya:yb, x0:x0 + m.shape[1]] = np.maximum(text_m[ya:yb, x0:x0 + m.shape[1]], m[ya - y0:yb - y0])
        self.text_m = text_m
        self.box_m = None
        if self.style == "box":
            im = Image.new("L", (W_, H_), 0)
            ImageDraw.Draw(im).rounded_rectangle((0, 0, W_ - 1, H_ - 1), radius=int(px * 0.28), fill=255)
            self.box_m = np.asarray(im, np.float32) / 255.0
        self.aspect = H_ / W_
        self.w = W_ / self.SS / W                     # as wide as its words
        self._last = None

    def frame(self, u, dw, dh, beat):
        if self._last is not None and self._last[0] == (dw, dh):
            return self._last[1]

        def fit(m):
            return np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((dw, dh), Image.LANCZOS), np.float32) / 255

        t = fit(self.text_m)
        out = np.zeros((dh, dw, 4), np.uint8)
        if self.box_m is not None:                    # white words cut out of a box of the colour
            b = fit(self.box_m)
            out[..., :3] = (np.asarray(PINK, np.float32) * (1 - t[..., None]) + 255 * t[..., None]).astype(np.uint8)
            out[..., 3] = (b * 255).astype(np.uint8)
        else:
            out[..., :3] = DARK if self.style == "ink" else PINK
            out[..., 3] = (t * 255).astype(np.uint8)
        self._last = ((dw, dh), out)
        return out


class Clip(Preset):
    """one of the blossom clips in fltut/assets/footage (Mixkit), in the page's grade, across the top
    with its edges melting into the page"""
    w, y = 1.2, 0.13
    blend = "multiply"
    enter = "fade"
    feather = 0.3
    file = ""


def _clip(name: str, label: str):
    return type("Clip_" + name.split("-")[0], (Clip,), {"label": label, "file": name})


PRESETS: dict[str, type[Preset]] = {
    "sakura": SakuraP,
    "petals": Petals,
    "sparkles": Sparkles,
    "hearts": Hearts,
    "notes": Notes,
    "confetti": Confetti,
    "circle": Circle,
    "arrow": Arrow,
    "underline": Underline,
    "burst": Burst,
    "vinyl": Vinyl,
    "label": Label,
    "blossoms": _clip("48755-720.mp4", "Pink blossoms (clip)"),
    "white_blossoms": _clip("45342-720.mp4", "White blossoms (clip)"),
    "sakura_clip": _clip("48889-720.mp4", "Sakura branch (clip)"),
    **VISUALIZERS,
}


def presets() -> list[dict]:
    """the presets, for the app: name, label, and where each one starts out"""
    out = []
    for k, c in PRESETS.items():
        if issubclass(c, Clip) and not os.path.exists(_clip_path(c.file)):
            continue
        out.append({"name": k, "label": c.label, "w": c.w, "x": c.x, "y": c.y, "blend": c.blend, "enter": c.enter,
                    "feather": c.feather, "viz": bool(getattr(c, "listens", False))})
    return out


def _clip_path(name: str) -> str:
    from .footage import RAW
    return os.path.join(RAW, name)


# --------------------------------------------------------------------------
# one overlay on a scene
# --------------------------------------------------------------------------
class Overlay:
    def __init__(self, spec: dict, index: int, t0: float, t1: float, beat: float, hook: bool = False):
        src = str(spec.get("src") or "")
        seed = int(spec.get("seed", 0) or 0) * 7919 + 1300 + 7 * index + zlib.crc32(src.encode()) % 1000
        cls = PRESETS.get(src)
        self.preset, self.media = None, None
        # a drawn one (a label, a preset, a visualizer) in its own colour; None: the page's
        self.color = S.parse_hex(spec.get("color")) if cls is not None and not issubclass(cls, Clip) else None
        if cls is Label:
            with S.inked(self.color):
                self.preset = Label(seed, str(spec.get("text") or ""), str(spec.get("style") or "plain"),
                                    float(spec.get("size", 1) or 1), str(spec.get("align") or "center"),
                                    float(spec.get("width") or 0) or None)
        elif cls is not None and issubclass(cls, Clip):
            self.media = load_media(_clip_path(cls.file), grade=True)
        elif cls is not None:
            with S.inked(self.color):
                self.preset = cls(seed)
        else:
            if not src or not os.path.exists(os.path.expanduser(src)):
                raise FileNotFoundError(src or "no file")
            self.media = load_media(src)
        base = cls or Preset
        self.index, self.hook, self.beat = index, hook, beat
        self.t0, self.t1 = t0, t1
        self.x = float(spec.get("x", base.x))
        self.y = float(spec.get("y", base.y))
        self.w = self.preset.w if cls is Label else max(0.02, float(spec.get("w", base.w)))
        self.aspect = self.preset.aspect if self.preset else self.media.aspect
        self.op = min(1.0, max(0.0, float(spec.get("opacity", base.opacity))))
        self.rot = float(spec.get("rotate", 0) or 0)
        self.flip = bool(spec.get("flip"))
        self.blend = str(spec.get("blend") or base.blend)
        self.enter = str(spec.get("enter") or base.enter)
        self.speed = float(spec.get("speed", 1) or 1)
        self.feather = min(0.5, max(0.0, float(spec.get("feather", base.feather) or 0)))
        self._fmask = None
        self.listens = bool(getattr(cls, "listens", False))              # a visualizer: drawn from the music
        self.bars = spec.get("bars")
        self.under = ((bool(spec.get("wobble")) and self.preset is None) or self.listens   # boils with the page
                      or cls is Label)
        rng = np.random.default_rng(seed)
        self.tilt = float(rng.choice([-1, 1]) * rng.uniform(3.0, 6.0))

    def active(self, lt: float) -> bool:
        return self.t0 <= lt < self.t1

    def box(self) -> dict:
        """where it sits at rest, as fractions of the frame"""
        w = self.w
        h = w * self.aspect * W / H
        return {"x": self.x, "y": self.y, "w": w, "h": h}

    def _motion(self, lt: float):
        """(scale, extra angle, opacity, dx, dy) from how it comes in and goes"""
        a, b = lt - self.t0, self.t1 - lt
        e = self.enter
        if e == "cut":
            return 1.0, 0.0, 1.0, 0.0, 0.0
        if e == "pop":
            if b < EXIT:
                q = b / EXIT
                return q * q * (0.9 + 0.1 * q), self.tilt * (1 - q), 1.0, 0.0, 0.0
            p = a / ENTER
            sc = back_out(p) if p < 1 else 1.0
            ang = self.tilt * 1.6 * (1 - min(1.0, p)) ** 2
            if a < 0.45:
                ang += 2.0 * math.sin(a * 46) * (1 - a / 0.45)
            return sc, ang, 1.0, 0.0, 0.0
        k = min(_ease(a / ENTER), _smooth(b / EXIT))
        if e == "slide":
            dx, dy = self.x - 0.5, self.y - 0.5
            if abs(dx) * W >= abs(dy) * H:
                return 1.0, 0.0, k, math.copysign(0.3 * W, dx or 1) * (1 - k), 0.0
            return 1.0, 0.0, k, 0.0, math.copysign(0.18 * H, dy) * (1 - k)
        return 1.0, 0.0, k, 0.0, 0.0                       # fade

    def _feathered(self, im: Image.Image) -> Image.Image:
        """its edges fade out over `feather` of its shorter side"""
        w, h = im.size
        if self._fmask is None or self._fmask.shape != (h, w):
            r = max(1.0, self.feather * min(w, h))
            fx = np.clip(np.minimum(np.arange(w) + 0.5, w - np.arange(w) - 0.5) / r, 0, 1)
            fy = np.clip(np.minimum(np.arange(h) + 0.5, h - np.arange(h) - 0.5) / r, 0, 1)
            m = np.minimum(fy[:, None], fx[None, :])
            self._fmask = (m * m * (3 - 2 * m)).astype(np.float32)
        a = np.array(im)
        a[..., 3] = (a[..., 3] * self._fmask + 0.5).astype(np.uint8)
        return Image.fromarray(a, "RGBA")

    def draw(self, lt: float, f: np.ndarray, fade: float = 1.0) -> None:
        sc, ang, al, dx, dy = self._motion(lt)
        op = self.op * al * fade
        if sc <= 0.02 or op <= 0.003:
            return
        if M.SCALE != 1.0:                                 # (its slide in is in full-frame px)
            dx, dy = dx * M.SCALE, dy * M.SCALE
        Hf, Wf = f.shape[:2]
        dw = max(2, round(self.w * Wf * sc))
        dh = max(2, round(dw * self.aspect))
        u = lt if self.listens else (lt - self.t0) * self.speed      # (a visualizer: where the music is)
        if self.preset is not None:
            with S.inked(self.color):
                im = Image.fromarray(self.preset.frame(u, dw, dh, self.beat), "RGBA")
        else:
            im = Image.fromarray(self.media.at(u), "RGBA")
            im = im.resize((dw, dh), Image.LANCZOS if dw < im.width else Image.BILINEAR)
        if self.flip:
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        if self.feather > 0:
            im = self._feathered(im)
        turn = self.rot + ang
        if abs(turn) > 0.05:
            im = im.rotate(-turn, resample=Image.BICUBIC, expand=True)
        a = np.asarray(im)
        cx, cy = self.x * Wf + dx, self.y * Hf + dy
        _blend(f, a, int(round(cx - a.shape[1] / 2)), int(round(cy - a.shape[0] / 2)), op, self.blend)


def _blend(f: np.ndarray, a: np.ndarray, x0: int, y0: int, op: float, mode: str) -> None:
    h, w = a.shape[:2]
    Hf, Wf = f.shape[:2]
    xa, ya, xb, yb = max(0, x0), max(0, y0), min(Wf, x0 + w), min(Hf, y0 + h)
    if xb <= xa or yb <= ya:
        return
    s = a[ya - y0:yb - y0, xa - x0:xb - x0].astype(np.float32)
    al = s[..., 3:] / 255 * op
    s = s[..., :3] / 255
    b = f[ya:yb, xa:xb].astype(np.float32) / 255
    if mode == "multiply":
        t = b * s
    elif mode == "screen":
        t = 1 - (1 - b) * (1 - s)
    else:
        t = s
    f[ya:yb, xa:xb] = ((b + (t - b) * al) * 255 + 0.5).clip(0, 255).astype(np.uint8)


# --------------------------------------------------------------------------
# on a scene
# --------------------------------------------------------------------------
def _specs(raw) -> list[tuple[int, dict]]:
    out = []
    for i, o in enumerate(raw or []):
        if isinstance(o, str):
            o = {"src": o}
        if isinstance(o, dict) and not o.get("off") and o.get("src"):
            if o["src"] == "label" and not str(o.get("text") or "").strip():
                continue                              # (a label with no words yet)
            out.append((i, o))
    return out


def attach(v, spec: dict, beat: float, log=print) -> None:
    """build a scene's overlays (render.build_scenes): its own over the music, the hook's over the hook"""
    v.overlays = []
    end = v.lead + v.content_dur
    lists = [(spec.get("overlays"), False)]
    if getattr(v, "intro_text", None):
        lists.append((spec.get("intro_overlays"), True))
    for raw, hook in lists:
        for i, o in _specs(raw):
            start = 0.0 if hook else v.lead
            t0 = start + float(o.get("at", 0) or 0) * beat
            n = o.get("beats")
            t1 = t0 + float(n) * beat if n else (v.lead if hook else end)
            t1 = min(t1, end)
            if t1 <= t0:
                continue
            try:
                ov = Overlay(o, i, t0, t1, beat, hook)
                if ov.listens:
                    with S.inked(ov.color):
                        ov.preset.listen(v, ov.bars)
            except Exception as e:                    # a missing or unreadable file mustn't stop the render
                log(f"overlay {os.path.basename(str(o.get('src')))!r} left out: {e}")
                continue
            v.overlays.append(ov)


def draw(scene, lt: float, frame: np.ndarray, under: bool | None = None) -> np.ndarray:
    """the frame with the overlays up at lt drawn on (a copy when any are). under: only the ones that
    boil with the page (True) or only the rest (False); None: all"""
    os_ = [o for o in getattr(scene, "overlays", ()) if o.active(lt) and (under is None or o.under == under)]
    if not os_:
        return frame
    frame = np.array(frame, copy=True)
    lead = getattr(scene, "lead", 0.0)
    fade = scene.alpha(lt - lead) if lt >= lead and hasattr(scene, "alpha") else 1.0
    for o in os_:
        o.draw(lt, frame, 1.0 if o.hook else fade)
    return frame


def boxes(scene, lt: float, hook: bool) -> list[dict]:
    """for the app's preview: each overlay of the scene's (or the hook's) list, where it sits and
    whether it's up at lt"""
    return [{"i": o.index, **{k: round(v, 5) for k, v in o.box().items()}, "on": o.active(lt)}
            for o in getattr(scene, "overlays", ()) if o.hook == hook]
