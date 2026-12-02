"""Footage for the 3D shots: stock clips graded to the video's palette (vivid and bright, like shad's), cached as graded files the Blender stage maps onto opaque blocks placed
around the FL window, the way shad places clips beside his main element.

The grade follows shad's: high-key and vivid, pinks pushed hot, greens kept fresh and light, skies
pastel, highlights glowing."""
from __future__ import annotations

import hashlib
import os
import subprocess

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "assets", "footage", "raw")
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "fltut", "footage")
GRADE_VERSION = 3

PINK_H = 335 / 360          # hot pink, a hair toward magenta (shad's pinks)


def _rgb2hsv(c):
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    mx = c.max(-1)
    mn = c.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    rm = m & (mx == r)
    gm = m & (mx == g) & ~rm
    bm = m & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    h = h / 6
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return h, s, mx


def _hsv2rgb(h, s, v):
    i = np.floor(h * 6).astype(np.int32) % 6
    f = h * 6 - np.floor(h * 6)
    p = v * (1 - s)
    q = v * (1 - f * s)
    t = v * (1 - (1 - f) * s)
    out = np.empty(h.shape + (3,), np.float32)
    for k, (a, b, c) in enumerate(((v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q))):
        sel = i == k
        out[sel, 0], out[sel, 1], out[sel, 2] = a[sel], b[sel], c[sel]
    return out


def _band(h, center, width):
    """smooth 0..1 weight for hue h near center (all in turns), cosine falloff over width"""
    d = np.abs((h - center + 0.5) % 1 - 0.5)
    return np.where(d < width, 0.5 + 0.5 * np.cos(np.pi * d / width), 0.0)


def _toward(h, target, amount):
    return (h + (((target - h + 0.5) % 1) - 0.5) * amount) % 1


def grade(rgb: np.ndarray) -> np.ndarray:
    """uint8 or float (H, W, 3) sRGB -> uint8. Shad's look: high-key and vivid, hot pinks, fresh
    light greens, pastel skies, highlights that glow."""
    c = rgb.astype(np.float32)
    if rgb.dtype == np.uint8:
        c /= 255
    c = 1 - (1 - c) ** 1.45                                  # high key: open up the mids
    h, s, v = _rgb2hsv(c)
    pink = np.maximum(_band(h, 345 / 360, 45 / 360), _band(h, 300 / 360, 35 / 360) * 0.7)
    leaf = _band(h, 85 / 360, 50 / 360)
    sky = _band(h, 205 / 360, 50 / 360)
    h = _toward(h, PINK_H, 0.4 * pink)
    h = _toward(h, 78 / 360, 0.3 * leaf)                     # greens toward a fresh yellow-green
    h = _toward(h, 195 / 360, 0.3 * sky)                     # skies toward pastel cyan
    s = s * (1.38 + 0.4 * pink - 0.1 * leaf - 0.25 * sky)
    v = v * (1 + 0.06 * leaf + 0.08 * sky)
    c = _hsv2rgb(h, np.clip(s, 0, 1), np.clip(v, 0, 1))
    # glow: blurred highlights screened back on
    L = c @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    hi = np.clip((c - 0.62) / 0.38, 0, 1) * np.clip((L[..., None] - 0.45) / 0.3, 0, 1)
    r = max(2.0, c.shape[1] / 110)
    glow = np.asarray(Image.fromarray((hi * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)),
                      np.float32) / 255
    c = 1 - (1 - c) * (1 - glow * 0.45)
    c = 0.035 + c * 0.965                                    # never quite black
    return (np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8)


CLIPS = ["48755-720.mp4", "45342-720.mp4", "48889-720.mp4"]    # Mixkit: pink blossoms, white blossoms, sakura


def graded_path(name: str, size=(960, 540), fps: int = 60, speed: float = 0.8) -> str:
    """Grade a raw clip once (center-cropped to fill `size`), then retime it to the render's frame
    rate, slowed a touch so it reads dreamier; cached. Returns the graded mp4, one frame per
    render frame, so Blender can map it 1:1."""
    src = os.path.join(RAW, name)
    key = hashlib.sha1(f"{name}:{os.path.getsize(src)}:{size}:{fps}:{speed}:{GRADE_VERSION}"
                       .encode()).hexdigest()[:12]
    out = os.path.join(CACHE, f"{os.path.splitext(name)[0]}_{key}.mp4")
    if os.path.exists(out):
        return out
    os.makedirs(CACHE, exist_ok=True)
    W, H = size
    rate = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                           "stream=r_frame_rate", "-of", "csv=p=0", src],
                          capture_output=True, text=True).stdout.strip() or "25"
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", src, "-vf",
                            f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}",
                            "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    graded = f"{out}.{os.getpid()}.graded.mp4"       # (two renders may fill the cache at once)
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
                            "-s", f"{W}x{H}", "-r", rate, "-i", "-", "-c:v", "libx264", "-crf", "12",
                            "-preset", "medium", "-pix_fmt", "yuv420p", graded], stdin=subprocess.PIPE)
    n = W * H * 3
    while True:
        buf = dec.stdout.read(n)
        if len(buf) < n:
            break
        enc.stdin.write(grade(np.frombuffer(buf, np.uint8).reshape(H, W, 3)).tobytes())
    enc.stdin.close()
    dec.wait()
    if enc.wait() != 0:
        raise RuntimeError(f"grading {name} failed")
    tmp = f"{out}.{os.getpid()}.part.mp4"
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", graded, "-vf", f"setpts=PTS/{speed},fps={fps}",
                        "-c:v", "libx264", "-crf", "12", "-preset", "medium", "-pix_fmt", "yuv420p", "-an", tmp])
    os.remove(graded)
    if r.returncode != 0:
        raise RuntimeError(f"retiming {name} failed")
    os.replace(tmp, out)
    return out


def frame_count(path: str) -> int:
    r = subprocess.run(["ffprobe", "-v", "error", "-count_packets", "-select_streams", "v:0", "-show_entries",
                        "stream=nb_read_packets", "-of", "csv=p=0", path], capture_output=True, text=True)
    return int(r.stdout.strip() or 0)
