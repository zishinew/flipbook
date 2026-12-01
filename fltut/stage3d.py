"""3D stage: the FL playlist is built as a real window floating in space in Blender and filmed
with a moving camera (true perspective, depth of field, motion blur), the way an editor shoots a
screen in a 3D compositor. fltut lays everything out and plans the camera here;
fltut/blender_stage.py only builds the scene from that JSON and renders the frames.

Units: 1 Blender unit = 1 bar along x. Tracks run down -y, one row = RH units tall.
Groups: "world" (static), "scroll" (track content, scrolls vertically), "follow" (the window
itself, slides along x with the playhead so the music scrolls through it), "hscroll" (track
names: follow + scroll).
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import shutil
import subprocess
import tempfile
from collections import Counter

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, "assets", "fonts", "Geist-wght.woff2")
FL_FONT = os.path.join(HERE, "assets", "fonts", "UbuntuCondensed-Regular.ttf")   # FL Studio's UI font
SAKURA = os.path.join(HERE, "assets", "sakura_white.png")
SAKURA_SHADOW = os.path.join(HERE, "assets", "sakura_shadow.png")
SCRIPT = os.path.join(HERE, "blender_stage.py")
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "fltut", "stage3d")

PINK, WHITE = "#ff2d6f", "#ffffff"

RH = 0.45            # track row height (bars)
VIS = 12             # track rows visible in the window
RULER = 0.2          # ruler strip above track 1
TITLE_H = 0.24       # window title bar
SCROLL_H = 0.09      # bottom scrollbar
HEAD_W = 0.62        # track-name column
CL = -0.9            # content area left edge, relative to the playhead
XR = 2.2             # window right edge, relative to the playhead
XL = CL - HEAD_W     # window left edge
YB = -VIS * RH       # bottom of the track area
DEPTH = 0.045        # window thickness
LW = 0.005           # clip outline
HEADER_H = 0.085     # clip name strip
TRAIL = 0.08         # the "now" band behind the playhead (bars)
PH_W = 0.0055

# the user's own FL playlist (light theme), sampled from their FL window and video: slate clips,
# white notes and waveforms, a light header strip with the clip name in grey, Ubuntu Condensed text,
# and FL's playhead (a thin dark line under an outlined down-arrow in the ruler). No highlight on
# the clip under the playhead: FL doesn't do that either.
MATERIALS = {
    "win_bg": {"kind": "static", "color": "#e8e8e8"},
    "win_side": {"kind": "static", "color": "#c9cacf"},
    "win_edge": {"kind": "static", "color": "#c6c6c9"},
    "titlebar": {"kind": "static", "color": "#ededee"},
    "ruler_bg": {"kind": "static", "color": "#d6d6d8"},
    "head_bg": {"kind": "static", "color": "#dfdfe1"},
    "head_tab": {"kind": "static", "color": "#f1f1f2", "clip": "rows"},
    "ring": {"kind": "static", "color": "#5d5e63", "clip": "rows"},
    "scroll_bg": {"kind": "static", "color": "#dedfe2"},
    "scroll_thumb": {"kind": "static", "color": "#b9bac0"},
    "grid_bar": {"kind": "static", "color": "#cfcfd2", "clip": "tracks"},
    "grid_beat": {"kind": "static", "color": "#dcdcdf", "clip": "tracks"},
    "row_sep": {"kind": "static", "color": "#dcdcdf", "clip": "tracks"},
    "ruler_tick": {"kind": "static", "color": "#a9aaaf", "clip": "ruler"},
    "cfill": {"kind": "static", "color": "#75777d", "clip": "tracks"},
    "chead": {"kind": "static", "color": "#f4f4f5", "clip": "tracks"},
    "cicon": {"kind": "static", "color": "#c9cacd", "clip": "tracks"},
    "note": {"kind": "static", "color": "#fafafa", "clip": "tracks"},
    "ctext": {"kind": "static", "color": "#8a8b90", "atlas": True, "clip": "tracks"},
    "playhead": {"kind": "static", "color": "#1f2024", "alpha": 0.5},
    "ph_line": {"kind": "static", "color": "#55565b"},
    "ph_fill": {"kind": "static", "color": "#fbfbfb"},
    "t_title": {"kind": "static", "color": "#8b8c91", "atlas": True},
    "t_title_box": {"kind": "static", "color": "#8b8c91"},
    "t_ruler": {"kind": "static", "color": "#46474c", "atlas": True, "clip": "ruler"},
    "t_ruler_minor": {"kind": "static", "color": "#808186", "atlas": True, "clip": "ruler"},
    "t_name": {"kind": "static", "color": "#4d4e53", "atlas": True, "clip": "rows"},
    "t_dots": {"kind": "static", "color": "#a4a5aa", "atlas": True, "clip": "rows"},
}


def blender_bin() -> str | None:
    for c in (os.environ.get("FLTUT_BLENDER"), "/Applications/Blender.app/Contents/MacOS/Blender",
              shutil.which("blender")):
        if c and os.path.exists(c):
            return c
    return None


def geist(px: int) -> ImageFont.FreeTypeFont:
    f = ImageFont.truetype(FONT, px)
    f.set_variation_by_axes([600])
    return f


def fl_font(px: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FL_FONT if os.path.exists(FL_FONT) else FONT, px)


def short_name(name: str) -> str:
    """'HI HAT - 10K [MISOGI]' -> 'hi hat - 10k'; 'KICK - CRUSHED @shadx2' -> 'kick - crushed'"""
    s = name.split("[")[0].split("@")[0].strip(" -")
    return (s or name).lower()


# --------------------------------------------------------------------------
# text atlas (FL's Ubuntu Condensed drawn by PIL, mapped onto quads in Blender)
# --------------------------------------------------------------------------
class Atlas:
    PX = 128
    PAD = 16
    TRACK = 0.07             # em: FL letter-spaces its UI text
    STROKE = {"r": 1, "b": 3}   # px at PX: FL's small hinted text reads a touch heavier than the outlines

    def __init__(self):
        self.texts: list[str] = []      # keys: "r|text" (regular) or "b|text" (bold)
        self.meta: dict[str, dict] = {}

    def want(self, k: str):
        if k not in self.texts:
            self.texts.append(k)

    def _advance(self, f, t):
        return [f.getlength(c) + self.TRACK * self.PX for c in t]

    def build(self, path: str):
        f = fl_font(self.PX)
        asc, desc = f.getmetrics()
        ch = asc + desc + 2 * self.PAD
        widths = {k: int(math.ceil(sum(self._advance(f, k[2:])))) + 2 * self.PAD for k in self.texts}
        AW = 4096
        x = y = 0
        pos = {}
        for k in sorted(self.texts, key=lambda k: -widths[k]):
            if x + widths[k] > AW:
                x, y = 0, y + ch
            pos[k] = (x, y)
            x += widths[k]
        AH = int(math.ceil((y + ch) / 4) * 4)
        img = Image.new("L", (AW, AH), 0)
        d = ImageDraw.Draw(img)
        for k, (x0, y0) in pos.items():
            sw = self.STROKE[k[0]]
            cx = x0 + self.PAD
            for c, adv in zip(k[2:], self._advance(f, k[2:])):
                d.text((cx, y0 + self.PAD), c, font=f, fill=255, anchor="la", stroke_width=sw, stroke_fill=255)
                cx += adv
            w = widths[k]
            self.meta[k] = {"uv": [x0 / AW, 1 - (y0 + ch) / AH, (x0 + w) / AW, 1 - y0 / AH],
                            "w": w / self.PX, "h": ch / self.PX,
                            "top": (self.PAD + asc) / self.PX, "left": self.PAD / self.PX}
        img.save(path)

    def quad(self, k: str, x: float, base: float, size: float, anchor: str = "l"):
        m = self.meta[k]
        w = m["w"] * size
        x0 = x - m["left"] * size
        if anchor == "r":
            x0 = x - w + m["left"] * size
        elif anchor == "m":
            x0 = x - w / 2
        top = base + m["top"] * size
        return m["uv"], [x0, top - m["h"] * size, x0 + w, top]


# --------------------------------------------------------------------------
# playlist geometry
# --------------------------------------------------------------------------
class Stage:
    def __init__(self):
        self.rects: list[list] = []      # [mat, group, z, x0, y0, x1, y1]
        self.faces: list[list] = []      # [mat, group, [[x, y, z] x 4]]
        self._labels: list[tuple] = []   # (mat, group, z, text, x, base, size, anchor)
        self.atlas = Atlas()

    def rect(self, mat, x0, y0, x1, y1, z, group="scroll"):
        if x1 > x0 and y1 > y0:
            self.rects.append([mat, group, round(float(z), 5)] + [round(float(v), 5) for v in (x0, y0, x1, y1)])

    def face(self, mat, pts, group="follow"):
        self.faces.append([mat, group, [[round(float(c), 5) for c in p] for p in pts]])

    def disc(self, mat, cx, cy, r, z, group, n=28):
        self.face(mat, [[cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n), z]
                        for k in range(n)], group)

    def frame(self, mat, x0, y0, x1, y1, z, lw, group="scroll"):
        self.rect(mat, x0, y0, x0 + lw, y1, z, group)
        self.rect(mat, x1 - lw, y0, x1, y1, z, group)
        self.rect(mat, x0 + lw, y1 - lw, x1 - lw, y1, z, group)
        self.rect(mat, x0 + lw, y0, x1 - lw, y0 + lw, z, group)

    def label(self, mat, text, x, base, size, z, group="scroll", anchor="l", bold=False):
        k = ("b|" if bold else "r|") + text
        self.atlas.want(k)
        self._labels.append((mat, group, z, k, x, base, size, anchor))

    def labels(self):
        out = []
        for mat, group, z, text, x, base, size, anchor in self._labels:
            uv, box = self.atlas.quad(text, x, base, size, anchor)
            out.append([mat, group, z] + uv + box)
        return out


def _pattern_notes(st: Stage, proj, clip, x0, x1, yb, yt):
    pat = proj.patterns.get(clip.ref)
    if not pat or not pat.notes:
        return
    tpb = proj.ticks_per_bar
    lo = min(n.key for n in pat.notes)
    hi = max(n.key for n in pat.notes)
    span = hi - lo
    bh = yt - yb
    th = bh * 0.09 if span == 0 else min(0.016, bh / (span + 1) * 0.6)
    loop = pat.length_ticks()
    loop = int(math.ceil(loop / tpb) * tpb) if loop else clip.length
    off = 0 if math.isnan(clip.start_off) or clip.start_off < 0 else clip.start_off
    cb0 = clip.pos / tpb
    rep = 0
    while loop > 0 and rep * loop < clip.length + off:
        for n in pat.notes:
            t = n.pos + rep * loop - off
            if t < 0 or t >= clip.length:
                continue
            yc = yb + th / 2 + (n.key - lo) / span * (bh - th) if span else (yb + yt) / 2
            a = cb0 + t / tpb + 0.002
            b = cb0 + min(clip.length, t + max(n.length, tpb // 32)) / tpb - 0.004
            b = max(b, a + (1 / 16 - 0.012 if span == 0 else 0.012))
            st.rect("note", max(a, x0), yc - th / 2, min(b, x1), yc + th / 2, 0.002)
        rep += 1


def _audio_wave(st: Stage, proj, clip, sample, x0, x1, yb, yt, cols_per_bar=64):
    if sample is None:
        return
    SR = 44100
    mono = sample.mean(axis=1) if sample.ndim == 2 else sample
    start = 0.0 if math.isnan(clip.start_off) or clip.start_off <= 0 else clip.start_off / 1000
    dur = proj.ticks_to_sec(clip.length)
    seg = mono[int(start * SR):int((start + dur) * SR)]
    if len(seg) < 16:
        return
    nb = clip.length / proj.ticks_per_bar
    ncol = max(8, int(nb * cols_per_bar))
    edges = np.linspace(0, len(seg), ncol + 1).astype(int)
    pk = np.array([np.abs(seg[a:b]).max() if b > a else 0.0 for a, b in zip(edges[:-1], edges[1:])])
    ref = float(np.percentile(pk, 98) or 1.0)
    cb0 = clip.pos / proj.ticks_per_bar
    yc, half = (yb + yt) / 2, (yt - yb) / 2 * 0.92
    cw = nb / ncol
    for i, v in enumerate(pk):
        a = cb0 + i * cw
        if a + cw < x0 or a > x1:
            continue
        h = max(0.004, min(1.0, v / ref) * half)
        st.rect("note", max(a, x0), yc - h, min(a + cw * 0.7, x1), yc + h, 0.002)


def track_names(proj, tracks, b0, b1):
    """what each track is called while it's on screen: the clip that covers most of [b0, b1]"""
    tpb = proj.ticks_per_bar
    out = {}
    for t in tracks:
        cover = Counter()
        for c in proj.clips:
            if c.track == t and not c.muted:
                a, b = max(b0, c.pos / tpb), min(b1, (c.pos + c.length) / tpb)
                if b > a:
                    cover[proj.clip_name(c)] += b - a
        out[t] = short_name(cover.most_common(1)[0][0]) if cover else f"track {t + 1}"
    return out


def build_window(proj, tracks: list[int], b0: float, b1: float, sample_for, title: str,
                 name_range=None) -> Stage:
    st = Stage()
    tpb = proj.ticks_per_bar
    n = len(tracks)
    row = {t: i for i, t in enumerate(tracks)}
    bottom = -n * RH
    # ---- track area content (world x, scrolls in y; clipped to the window by the shader)
    k0, k1 = int(math.floor(b0 * 4)), int(math.ceil(b1 * 4))
    for k in range(k0, k1 + 1):
        x = k / 4
        bar = k % 4 == 0
        w = 0.006 if bar else 0.003
        st.rect("grid_bar" if bar else "grid_beat", x - w / 2, bottom, x + w / 2, 0, 0.0)
        st.rect("ruler_tick", x - w / 2, 0, x + w / 2, RULER * (0.5 if bar else 0.22), 0.0, "world")
        if bar:
            num = int(round(x)) + 1
            if (num - 1) % 4 == 0:
                st.label("t_ruler", str(num), x + 0.025, RULER * 0.3, 0.115, 0.0005, "world", bold=True)
            else:
                st.label("t_ruler_minor", str(num), x + 0.025, RULER * 0.3, 0.085, 0.0005, "world")
    for i in range(n + 1):
        st.rect("row_sep", b0 - 2, -i * RH - 0.004, b1 + 2, -i * RH + 0.004, 0.0002)
    for c in proj.clips:
        if c.track not in row or c.muted:
            continue
        cb0, cb1 = c.pos / tpb, (c.pos + c.length) / tpb
        if cb1 < b0 or cb0 > b1:
            continue
        i = row[c.track]
        yt, yb = -i * RH - 0.006, -(i + 1) * RH + 0.006
        x0, x1 = cb0 + 0.002, cb1 - 0.002
        st.rect("chead", x0, yt - HEADER_H, x1, yt, 0.0008)
        st.rect("cfill", x0, yb, x1, yt - HEADER_H, 0.0008)
        for j in range(3):                                   # FL's tiny "≡" pattern icon
            ly = yt - 0.026 - j * 0.014
            st.rect("cicon", x0 + 0.018, ly - 0.004, x0 + 0.05, ly, 0.0015)
        st.label("ctext", proj.clip_name(c), x0 + 0.07, yt - 0.066, 0.064, 0.003)
        by0, by1 = yb + 0.04, yt - HEADER_H - 0.04
        if c.kind == "pattern":
            _pattern_notes(st, proj, c, x0, x1, by0, by1)
        else:
            _audio_wave(st, proj, c, sample_for(c.ref), x0, x1, by0, by1)
    # ---- the window (rides with the playhead)
    top = RULER + TITLE_H
    wb = YB - SCROLL_H
    st.rect("win_bg", XL, wb, XR, top, -0.004, "follow")
    st.rect("titlebar", XL, RULER, XR, top, 0.0, "follow")
    st.rect("ruler_bg", CL, 0, XR, RULER, -0.001, "follow")
    st.rect("head_bg", XL, YB, CL, RULER, 0.0, "follow")
    st.rect("scroll_bg", XL, wb, XR, YB, 0.0, "follow")
    st.rect("scroll_thumb", CL + 0.2, wb + 0.025, CL + 1.4, YB - 0.025, 0.001, "follow")
    st.rect("win_edge", CL - 0.006, YB, CL, RULER, 0.004, "follow")
    st.rect("win_edge", XL, RULER - 0.003, XR, RULER + 0.003, 0.004, "follow")
    st.frame("win_edge", XL, wb, XR, top, 0.005, 0.008, "follow")
    st.label("t_title", title, XL + 0.08, RULER + 0.085, 0.1, 0.002, "follow")
    # minimize / maximize / close
    gx = XR - 0.12
    st.label("t_title", "\u00d7", gx, RULER + 0.07, 0.15, 0.002, "follow", anchor="m")
    st.frame("t_title_box", gx - 0.26, RULER + 0.07, gx - 0.17, RULER + 0.16, 0.002, 0.008, "follow")
    st.rect("t_title_box", gx - 0.47, RULER + 0.07, gx - 0.38, RULER + 0.078, 0.002, "follow")
    # thickness: the window is a slab, its sides catch the angle
    z0, z1 = -0.004, -0.004 - DEPTH
    for (xa, ya), (xb, yb_) in (((XL, wb), (XL, top)), ((XR, wb), (XR, top)),
                                ((XL, top), (XR, top)), ((XL, wb), (XR, wb))):
        st.face("win_side", [[xa, ya, z0], [xb, yb_, z0], [xb, yb_, z1], [xa, ya, z1]])
    st.face("win_side", [[XL, wb, z1], [XR, wb, z1], [XR, top, z1], [XL, top, z1]])
    # track headers (follow + scroll), like FL: a light tab per track, "Track N" top-left, "..."
    # under it, the mute ring bottom-right
    for i, t in enumerate(tracks):
        y = -i * RH
        st.rect("head_tab", XL + 0.012, y - RH + 0.008, CL - 0.018, y - 0.006, 0.001, "hscroll")
        st.label("t_name", f"Track {t + 1}", XL + 0.05, y - 0.12, 0.115, 0.003, "hscroll")
        st.label("t_dots", "...", XL + 0.055, y - RH + 0.045, 0.1, 0.003, "hscroll")
        cx, cy = CL - 0.075, y - RH + 0.085
        st.disc("ring", cx, cy, 0.034, 0.002, "hscroll")
        st.disc("head_tab", cx, cy, 0.025, 0.0025, "hscroll")
    # FL's playhead: an outlined down-arrow riding the ruler, a thin dark line under it
    w, h, tip = 0.08, RULER * 0.62, RULER - 0.012
    lw = 0.009

    def arrow(w, top, bot, z, mat):
        sh = top - (top - bot) * 0.3
        st.face(mat, [[-w / 2, top, z], [w / 2, top, z], [w / 2, sh, z], [0, bot, z], [-w / 2, sh, z]])

    arrow(w, tip, tip - h, 0.0062, "ph_line")
    arrow(w - 2 * lw, tip - lw, tip - h + 1.6 * lw, 0.0066, "ph_fill")
    st.rect("playhead", -PH_W / 2, YB, PH_W / 2, tip - h + 0.004, 0.006, "follow")
    return st


def shadow_png(path: str, w: float, h: float, blur: float, px_per_unit: int = 60):
    """soft drop shadow for the window: alpha mask of a blurred rectangle"""
    m = blur * 2.5
    W, H = int((w + 2 * m) * px_per_unit), int((h + 2 * m) * px_per_unit)
    im = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(im)
    d.rectangle([m * px_per_unit, m * px_per_unit, W - m * px_per_unit, H - m * px_per_unit], fill=255)
    im = im.filter(ImageFilter.GaussianBlur(blur * px_per_unit))
    Image.merge("RGBA", (Image.new("L", (W, H), 0),) * 3 + (im,)).save(path)
    return w + 2 * m, h + 2 * m


def shad_layout(nframes: int, fps: int, shot_sec: float):
    """Footage placed around the window the way shad places clips beside his main element: one
    block over the window's top-left corner, another under its bottom-right. Flat, sharp-edged,
    opaque, in the window's plane, riding with it."""
    from . import footage
    top, wb = RULER + TITLE_H, YB - SCROLL_H
    bw = 1.7
    bh = bw * 9 / 16
    paths = [footage.graded_path(c, fps=fps) for c in footage.CLIPS]
    # block A trades between the pink and the white blossoms on every camera shot
    shots = [(int(k * shot_sec * fps), min(nframes, int((k + 1) * shot_sec * fps)))
             for k in range(int(math.ceil(nframes / (shot_sec * fps))))]
    # each block overlaps a corner of the window and hangs off its side, a hair in front of it
    a_rect = [XL - 1.0, top - 0.55, XL - 1.0 + bw, top - 0.55 + bh]
    b_rect = [XR + 1.0 - bw, wb + 0.55 - bh, XR + 1.0, wb + 0.55]
    return [
        {"path": paths[0], "frames": footage.frame_count(paths[0]), "offset": 60, "rect": a_rect, "z": 0.03,
         "show": [s for k, s in enumerate(shots) if k % 2 == 0]},
        {"path": paths[1], "frames": footage.frame_count(paths[1]), "offset": 30, "rect": a_rect, "z": 0.03,
         "show": [s for k, s in enumerate(shots) if k % 2 == 1]},
        {"path": paths[2], "frames": footage.frame_count(paths[2]), "offset": 90,
         "rect": b_rect, "z": 0.03, "show": None},
    ]


def petals(b0: float, b1: float, nframes: int, fps: int, seed: int = 7):
    """sakura petals drifting down through the space around the window: some between it and
    the camera (they flutter past, out of focus), some behind it. Each falls, drifts, sways and
    tumbles; heights are spread so the air stays full for the whole shot."""
    rng = np.random.default_rng(seed)
    dur = nframes / fps
    out = []
    n = int((b1 - b0) * 10)
    for _ in range(n):
        front = rng.random() < 0.5
        fall = rng.uniform(0.22, 0.5)
        out.append({
            "x": round(float(rng.uniform(b0, b1)), 4),
            "y": round(float(rng.uniform(YB - 1.2, 1.6 + fall * dur)), 4),
            "z": round(float(rng.uniform(0.15, 0.9) if front else rng.uniform(-2.6, -0.4)), 4),
            "size": round(float(rng.uniform(0.12, 0.2) if front else rng.uniform(0.18, 0.3)), 4),
            "fall": round(float(fall), 4), "drift": round(float(rng.uniform(-0.15, 0.1)), 4),
            "sway": round(float(rng.uniform(0.04, 0.14)), 4), "sway_hz": round(float(rng.uniform(0.3, 0.8)), 4),
            "phase": round(float(rng.uniform(0, 6.28)), 4),
            "rot": [round(float(rng.uniform(0, 6.28)), 4) for _ in range(3)],
            "spin": [round(float(rng.choice([-1, 1]) * rng.uniform(0.3, 1.1)), 4) for _ in range(3)],
            "tex": int(rng.random() < 0.35),
        })
    return out


def petal_image(size: int = 128, base=(240, 120, 165), tip=(255, 214, 228)) -> np.ndarray:
    """one sakura petal, RGBA uint8, `size` tall: a teardrop narrowing to its base with a small
    notch in its rounded tip, deeper pink at the base fading light toward the tip"""
    S = 4
    phi = np.linspace(0, np.pi, 160)
    x = np.sin(phi) ** 0.8 * (0.28 + 0.72 * np.sin(phi / 2)) * 0.6
    y = -np.cos(phi)
    y = y - 0.09 * np.exp(-(x / 0.09) ** 2) * np.clip((phi - 0.8 * np.pi) / (0.2 * np.pi), 0, 1)
    w = int(size * 0.72)
    px = lambda xx, yy: ((w / 2 + xx * size / 2 * 0.98) * S, (size / 2 - yy * size / 2 * 0.98) * S)
    pts = [px(a, b) for a, b in zip(x, y)] + [px(-a, b) for a, b in zip(x[::-1], y[::-1])]
    m = Image.new("L", (w * S, size * S), 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    m = np.asarray(m.resize((w, size), Image.BOX), np.float32) / 255
    g = (np.linspace(1, 0, size, dtype=np.float32) ** 0.8)[:, None, None]       # 0 at the base, 1 at the tip
    col = np.array(base, np.float32) + (np.array(tip, np.float32) - np.array(base, np.float32)) * g
    out = np.zeros((size, w, 4), np.uint8)
    out[..., :3] = np.broadcast_to(col, (size, w, 3)).astype(np.uint8)
    out[..., 3] = (m * 255).astype(np.uint8)
    return out


def _petal_color():
    from . import style
    return list(style.ACCENT)


def _boil_key():
    from . import boil
    return [boil.FPS, boil.DRAWINGS, boil.SPRITE_AMP, boil.SPRITE_GRAIN]


def petal_pngs(out_dir: str, fps: int) -> tuple[list[str], int]:
    """the petal texture in the user's pink (their site's accent and their pfp's red-pink, #ff2d6f),
    boiled like the page: a looping image sequence of the boil's drawings, each held for one boil
    frame. Returns (first image of each sequence, sequence length in frames)."""
    from . import boil
    hold = max(1, int(round(fps / boil.FPS)))
    from . import style
    spr = petal_image(256, style.ACCENT, style.ACCENT)
    for d, im in enumerate(boil.sprite_drawings(spr, 11)):
        pim = Image.fromarray(im)
        for k in range(hold):
            pim.save(os.path.join(out_dir, f"petal0_{d * hold + k + 1:04d}.png"))
    return [os.path.join(out_dir, "petal0_0001.png")], boil.DRAWINGS * hold


# --------------------------------------------------------------------------
# camera
# --------------------------------------------------------------------------
SHOT_BARS = 2.0          # bars per camera shot in the beat preview (a new view every 2 bars)

SHOTS = [
    # the camera sits left of the playhead and looks right: track names big and close, the music
    # coming at you from the distance (like filming the screen at an angle). scroll = first
    # visible track; track = window row the camera aims at. One shot per bar.
    dict(yaw=42, pitch=0, roll=-5, dist=2.5, lens=24, track=4.0, lead=0.0, fstop=2.6, push=0.22,
         swing=7, scroll=0),
    # the reveal: the whole layout (window and its footage blocks) at an angle, pushing in hard
    dict(yaw=22, pitch=2, roll=-4, dist=9.2, lens=32, track=4.5, lead=0.1, fstop=11.0, push=0.42,
         swing=-9, scroll=0),
    dict(yaw=26, pitch=6, roll=-3, dist=1.45, lens=32, track=1.3, lead=0.25, fstop=6.0, push=0.25,
         swing=10, scroll=0),
    dict(yaw=50, pitch=8, roll=-7, dist=4.6, lens=28, track=5.5, lead=0.35, fstop=3.2, push=0.45,
         swing=-10, scroll=4),
    # low, from the right, looking up and back along the tracks
    dict(yaw=-34, pitch=18, roll=8, dist=3.0, lens=24, track=7.0, lead=0.6, fstop=3.0, push=0.3,
         swing=-9, scroll=2),
    # high, looking down the window, rolling as it falls in
    dict(yaw=12, pitch=-30, roll=-10, dist=5.5, lens=30, track=5.0, lead=0.2, fstop=5.0, push=0.45,
         swing=11, scroll=0),
]
KEYS = ("yaw", "pitch", "roll", "dist", "lens", "track", "lead", "fstop", "scroll")


def _smooth(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def _expo_out(x):
    x = min(1.0, max(0.0, x))
    return 1.0 if x >= 1 else 1 - 2 ** (-10 * x)


def _quat(R):
    """3x3 rotation (columns = camera x, y, z axes in world) -> (w, x, y, z)"""
    m = R
    tr = m[0, 0] + m[1, 1] + m[2, 2]
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2
        return np.array([0.25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s])
    if m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        return np.array([(m[2, 1] - m[1, 2]) / s, 0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s])
    if m[1, 1] > m[2, 2]:
        s = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        return np.array([(m[0, 2] - m[2, 0]) / s, (m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s])
    s = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
    return np.array([(m[1, 0] - m[0, 1]) / s, (m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s])


def _pose(p, ph):
    """camera location, rotation quaternion and focus distance for shot params p at playhead ph"""
    T = np.array([ph + p["lead"], -(p["track"] + 0.5) * RH, 0.0])
    yaw, pitch, roll = (math.radians(p[k]) for k in ("yaw", "pitch", "roll"))
    v = np.array([-math.sin(yaw), 0.0, math.cos(yaw)])
    v = np.array([v[0], -v[2] * math.sin(pitch), v[2] * math.cos(pitch)])
    C = T + p["dist"] * v
    f = T - C
    f /= np.linalg.norm(f)
    r = np.cross(f, [0.0, 1.0, 0.0])
    r /= np.linalg.norm(r)
    u = np.cross(r, f)
    r, u = r * math.cos(roll) + u * math.sin(roll), -r * math.sin(roll) + u * math.cos(roll)
    R = np.stack([r, u, -f], axis=1)
    return C, _quat(R), float(np.linalg.norm(T - C))


def camera_path(nframes: int, fps: int, bar_sec: float, start_bar: float, kicks, shots=None,
                shot_bars: float = SHOT_BARS, intro: float = 0.9, max_scroll: float = 1e9, claps=()):
    shots = shots or SHOTS
    loc = np.zeros((nframes, 3))
    rot = np.zeros((nframes, 4))
    lens = np.zeros(nframes)
    focus = np.zeros(nframes)
    fstop = np.zeros(nframes)
    scroll = np.zeros(nframes)
    kicks = sorted(kicks)
    claps = sorted(claps)
    whip = 3.5 / fps                                  # half the whip, seconds
    swipe = 9 / fps                                   # half the scroll move
    shot_sec = shot_bars * bar_sec

    def params(k, t):
        s = dict(shots[k % len(shots)])
        s["scroll"] = min(float(s.get("scroll", 0)), max_scroll)
        p = min(1.0, max(0.0, (t - k * shot_sec) / shot_sec))
        e = 1 - (1 - p) ** 3                         # fast off the cut, settling into the bar
        s["dist"] *= 1 - s["push"] * e
        s["yaw"] += s["swing"] * e
        return s

    def blend(p, q, s, keys):
        return {key: (p[key] + (q[key] - p[key]) * s) if key in keys else p[key] for key in p}

    prev = None
    for i in range(nframes):
        t = i / fps
        k = int(t // shot_sec)
        p = params(k, t)
        tb = (k + 1) * shot_sec                       # whip into the next shot, centered on the downbeat
        ta = k * shot_sec
        if t > tb - swipe:
            q = params(k + 1, t)
            p = blend(p, q, _smooth((t - (tb - swipe)) / (2 * swipe)), ("scroll",))
            if t > tb - whip:
                p = blend(p, q, _smooth((t - (tb - whip)) / (2 * whip)), KEYS[:-1])
        elif k > 0 and t < ta + swipe:
            q = params(k - 1, t)
            s1 = _smooth((t - (ta - swipe)) / (2 * swipe))
            r = blend(q, p, s1, ("scroll",))
            p = dict(p, scroll=r["scroll"])
            if t < ta + whip:
                p = blend(q, p, _smooth((t - (ta - whip)) / (2 * whip)), KEYS[:-1]) | {"scroll": p["scroll"]}
        # whip overshoot: the camera swings past on the cut (motion blur smears it)
        dc = t - round(t / shot_sec) * shot_sec
        if t > shot_sec * 0.5 and abs(dc) < 2 * whip:
            w = math.sin(math.pi * (dc / (2 * whip) + 1) / 2) ** 2
            sgn = 1 if int(round(t / shot_sec)) % 2 else -1
            p["yaw"] += sgn * 16 * w
            p["roll"] += sgn * 7 * w
        # zoom slam into every new shot: it lands a little wide and snaps in
        if k > 0:
            p["dist"] *= 1 + 0.28 * math.exp(-max(0.0, t - ta) / 0.11)
        if t < intro:                                  # fly-in from a wide view of the whole window
            g = _expo_out(t / intro)
            p["dist"] *= 1 + 2.4 * (1 - g)
            p["yaw"] += 22 * (1 - g)
            p["roll"] += -9 * (1 - g)
            p["track"] += (VIS / 2 - p["track"]) * (1 - g)
        # handheld
        p["yaw"] += 0.55 * math.sin(2 * math.pi * 0.31 * t + 1.3) + 0.25 * math.sin(2 * math.pi * 0.83 * t)
        p["pitch"] += 0.45 * math.sin(2 * math.pi * 0.27 * t + 0.4) + 0.2 * math.sin(2 * math.pi * 0.97 * t + 2)
        p["roll"] += 0.35 * math.sin(2 * math.pi * 0.19 * t + 2.2)
        # kick punch
        j = np.searchsorted(kicks, t, side="right") - 1
        if j >= 0:
            pk = math.exp(-(t - kicks[j]) / 0.09)
            p["dist"] *= 1 - 0.085 * pk
            p["roll"] += (1.5 if j % 2 else -1.5) * pk
        # clap nudge: a short tilt up
        j = np.searchsorted(claps, t, side="right") - 1
        if j >= 0:
            pc = math.exp(-(t - claps[j]) / 0.1)
            p["pitch"] += 1.8 * pc
            p["yaw"] += (0.9 if j % 2 else -0.9) * pc
        ph = start_bar + t / bar_sec
        C, q, fd = _pose(p, ph)
        if prev is not None and np.dot(prev, q) < 0:
            q = -q
        prev = q
        loc[i], rot[i], lens[i], focus[i], fstop[i] = C, q, p["lens"], fd, p["fstop"]
        scroll[i] = p["scroll"] * RH
    return {"loc": loc.round(6).tolist(), "rot": rot.round(7).tolist(), "lens": lens.round(4).tolist(),
            "focus": focus.round(5).tolist(), "fstop": fstop.round(4).tolist(),
            "scroll": scroll.round(5).tolist()}


def hit_times(proj, pred, b0: float, b1: float, start_bar: float, bar_sec: float):
    """seconds (relative to start_bar) of every note on clips whose name passes the predicate"""
    tpb = proj.ticks_per_bar
    out = []
    for c in proj.clips:
        if c.kind != "pattern" or c.muted or not pred(proj.clip_name(c)):
            continue
        pat = proj.patterns.get(c.ref)
        if not pat or not pat.notes:
            continue
        loop = pat.length_ticks()
        loop = int(math.ceil(loop / tpb) * tpb) if loop else c.length
        off = 0 if math.isnan(c.start_off) or c.start_off < 0 else c.start_off
        rep = 0
        while loop > 0 and rep * loop < c.length + off:
            for n in pat.notes:
                t = n.pos + rep * loop - off
                if 0 <= t < c.length:
                    bar = (c.pos + t) / tpb
                    if b0 <= bar < b1:
                        out.append((bar - start_bar) * bar_sec)
            rep += 1
    return sorted(set(round(x, 4) for x in out))


# --------------------------------------------------------------------------
# render through Blender
# --------------------------------------------------------------------------
def render_playlist(proj, tracks, start_bar: float, bars: float, fps: int, nframes: int, sample_for,
                    size=(984, 1110), samples: int = 32, frames=None, log=print, out_dir=None,
                    shots=None, shot_bars: float = SHOT_BARS, title: str | None = None,
                    transparent: bool = False, shad: bool = True) -> list[str]:
    """Render the playlist shot; returns PNG paths, one per frame (or per requested frame).
    transparent: RGBA frames with no page behind the window, for compositing over footage."""
    blender = blender_bin()
    if not blender:
        raise RuntimeError("Blender not found (install it or set FLTUT_BLENDER)")
    bar_sec = proj.bars_to_sec(1)
    b0, b1 = math.floor(start_bar - 2), math.ceil(start_bar + bars + 4)
    title = title or f"Playlist - Arrangement  \u203a  {proj.name}"
    st = build_window(proj, tracks, b0, b1, sample_for, title, (start_bar, start_bar + bars))
    kicks = hit_times(proj, lambda nm: "kick" in nm.lower(), start_bar - 1, start_bar + bars + 1,
                      start_bar, bar_sec)
    claps = hit_times(proj, lambda nm: any(w in nm.lower() for w in ("clap", "snare")), start_bar - 1,
                      start_bar + bars + 1, start_bar, bar_sec)
    cam = camera_path(nframes, fps, bar_sec, start_bar, kicks, shots, shot_bars,
                      max_scroll=max(0, len(tracks) - VIS), claps=claps)
    top, wb = RULER + TITLE_H, YB - SCROLL_H
    movies = shad_layout(nframes, fps, shot_bars * bar_sec) if shad else []
    spec = {
        "size": list(size), "fps": fps, "nframes": nframes, "samples": samples, "transparent": transparent,
        "materials": MATERIALS, "rects": st.rects, "faces": st.faces,
        "ph": [start_bar, 1.0 / (bar_sec * fps)], "trail": TRAIL,
        "clip": {"cl": CL, "xr": XR, "yb": YB, "rt": RULER},
        "movies": movies,
        "petals": petals(b0, b1, nframes, fps), "camera": cam, "frames": frames,
        "petal_boil": _boil_key(),
        "petal_color": _petal_color(),
        "shadow": {"x": (XL + XR) / 2 + 0.12, "y": (wb + top) / 2 - 0.22, "z": -0.35,
                   "w": XR - XL, "h": top - wb, "blur": 0.4, "color": "#202126", "alpha": 0.34},
    }
    key = hashlib.sha1(json.dumps([spec, st._labels, proj.path], sort_keys=True, default=str)
                       .encode()).hexdigest()[:16]
    out_dir = out_dir or os.path.join(CACHE, key)
    os.makedirs(out_dir, exist_ok=True)
    want = frames if frames is not None else list(range(nframes))
    paths = [os.path.join(out_dir, f"f_{i + 1:05d}.png") for i in want]
    if all(os.path.exists(p) for p in paths):
        return paths
    atlas = os.path.join(out_dir, "atlas.png")
    st.atlas.build(atlas)
    sh = spec["shadow"]
    sh["path"] = os.path.join(out_dir, "shadow.png")
    sh["w"], sh["h"] = shadow_png(sh["path"], sh["w"], sh["h"], sh["blur"])
    spec["atlas"] = atlas
    spec["petal_paths"], spec["petal_seq"] = petal_pngs(out_dir, fps)
    spec["labels"] = st.labels()
    spec["out"] = out_dir
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
        json.dump(spec, fh)
        spec_path = fh.name
    log(f"blender: {len(want)} frames -> {out_dir}")
    cmd = [blender, "-b", "--factory-startup", "--python", SCRIPT, "--", spec_path]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0 or not all(os.path.exists(p) for p in paths):
        tail = "\n".join((proc.stdout + proc.stderr).splitlines()[-40:])
        raise RuntimeError("blender render failed:\n" + tail)
    return paths
