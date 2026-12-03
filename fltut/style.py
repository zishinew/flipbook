"""Look: white page and the user's own red-pink (#ff2d6f, their site's accent and their pfp) for
everything, set in their site's type (Geist, heavy, like the osunn wordmark)."""
from __future__ import annotations

import os
from contextlib import contextmanager
from functools import lru_cache

import numpy as np
from PIL import Image, ImageDraw, ImageFont

BG = (255, 255, 255)
DEFAULT_ACCENT = (255, 45, 111)  # #ff2d6f
PINK = DEFAULT_ACCENT           # the one ink every element is drawn in (the plan's "accent")
PINK_DEEP = (212, 19, 76)       # #d4134c (the site's deep accent): playhead, notes that are sounding
PINK_SOFT = (255, 196, 212)
ACCENT = DEFAULT_ACCENT         # the accent itself: the same as PINK except in the mono look
MONO_INK = (22, 20, 26)         # the mono look's ink
LOOKS = ("filled", "outline", "tint", "mono")
LOOK = "filled"                 # how blocks (clips, notes, the waveform, the visualizer) are drawn
KEY_WHITE = (232, 232, 234)     # the mini keyboard stays gray, like a real screenshot
KEY_BLACK = (88, 88, 92)

TEXT_STRETCH = 1.0              # drawn as designed (no tall condensed stretch)
GEIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "fonts", "Geist-wght.woff2")
WEIGHT = 720                    # the osunn wordmark's weight: the intro hook
TEXT_WEIGHT = 420               # every title and credit after the intro: not bold

CONDENSED = [
    ("/System/Library/Fonts/Supplemental/Arial Narrow.ttf", 0),
    ("C:/Windows/Fonts/ARIALN.TTF", 0),
    ("/System/Library/Fonts/Avenir Next Condensed.ttc", 0),
    ("/usr/share/fonts/truetype/liberation/LiberationSansNarrow-Regular.ttf", 0),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf", 0),
]


def _load(cands, size):
    for path, idx in cands:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size, index=idx)
            except OSError:
                continue
    return ImageFont.load_default(size)


ACCENT_FONTS = {                # name -> (path, collection index): for the hook's key word
    "got heroin": ("~/Library/Fonts/Got_Heroin.ttf", 0),
    "bodoni italic": ("/System/Library/Fonts/Supplemental/Bodoni 72.ttc", 1),
    "didot italic": ("/System/Library/Fonts/Supplemental/Didot.ttc", 1),
    "snell": ("/System/Library/Fonts/Supplemental/SnellRoundhand.ttc", 1),
    "new york italic": ("/System/Library/Fonts/NewYorkItalic.ttf", 0),
}
ACCENT_FONT = "got heroin"      # the hook's key word ("BEATS", in caps): its own font...
ACCENT_COLOR = (255, 128, 168)  # ...in a lighter tint of the pink
ACCENT_SCALE = {"got heroin": 1.45}      # its caps run small: drawn bigger so the key word leads


# --------------------------------------------------------------------------
# the plan's accent colour and look
# --------------------------------------------------------------------------
_refreshers = []


def on_change(fn):
    """fn() runs whenever the accent or look changes (modules recompute what they derived from it)"""
    _refreshers.append(fn)
    return fn


def parse_hex(v) -> tuple | None:
    if isinstance(v, (list, tuple)) and len(v) >= 3:
        return tuple(int(max(0, min(255, c))) for c in v[:3])
    if not isinstance(v, str):
        return None
    h = v.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    try:
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) if len(h) == 6 else None
    except ValueError:
        return None


def _mix(a, b, t):
    return tuple(int(round(x + (y - x) * t)) for x, y in zip(a, b))


def _deep(rgb):
    """the same hue, darker and a touch more saturated (#ff2d6f -> #d4134c)"""
    import colorsys
    h, s, v = colorsys.rgb_to_hsv(*(c / 255 for c in rgb))
    r, g, b = colorsys.hsv_to_rgb(h, s + (1 - s) * 0.5, v * 0.83)
    return tuple(int(round(c * 255)) for c in (r, g, b))


_page = (DEFAULT_ACCENT, "filled")   # the plan's own accent and look (set_look), under any part's own colour


def set_look(accent=None, look=None) -> None:
    """use this accent (hex or rgb; None: the default pink) and look ("filled", "outline", "tint",
    "mono") for everything drawn from here on"""
    global _page
    _page = (parse_hex(accent) or DEFAULT_ACCENT, look if look in LOOKS else "filled")
    _apply(*_page)


def _state():
    return PINK, PINK_DEEP, PINK_SOFT, ACCENT, ACCENT_COLOR, LOOK


def _derive(accent, look) -> tuple:
    """(PINK, PINK_DEEP, PINK_SOFT, ACCENT, ACCENT_COLOR, LOOK) for this accent and look"""
    rgb = parse_hex(accent) or DEFAULT_ACCENT
    look = look if look in LOOKS else "filled"
    if rgb == DEFAULT_ACCENT:
        deep, soft, light = (212, 19, 76), (255, 196, 212), (255, 128, 168)
    else:
        deep, soft, light = _deep(rgb), _mix(rgb, BG, 0.72), _mix(rgb, BG, 0.395)
    if look == "mono":              # black ink; the accent only on what's playing and the key word
        return MONO_INK, rgb, soft, rgb, rgb, look
    return rgb, deep, soft, rgb, light, look


def _set(state) -> None:
    global PINK, PINK_DEEP, PINK_SOFT, ACCENT, ACCENT_COLOR, LOOK
    PINK, PINK_DEEP, PINK_SOFT, ACCENT, ACCENT_COLOR, LOOK = state
    for fn in _refreshers:
        fn()


def _apply(accent, look) -> None:
    _set(_derive(accent, look))


@contextmanager
def inked(color=None):
    """one part of the page in its own colour (hex or rgb): what's made in here (its blocks, the
    playhead and what's playing, in that colour's shades) takes it. None: the page's own colour. A part
    with its own colour is drawn in it in the mono look too (as solid blocks, the playing ones deeper)."""
    rgb = parse_hex(color)
    want = _derive(*_page) if rgb is None else _derive(rgb, "filled" if _page[1] == "mono" else _page[1])
    before = _state()
    if want == before:                     # (nothing to change: the usual case, no colours set)
        yield
        return
    _set(want)
    try:
        yield
    finally:
        _set(before)


def use(plan: dict) -> None:
    """the plan's accent and look"""
    plan = plan or {}
    set_look(plan.get("accent"), plan.get("look"))


def _ink(rgb):
    return 255.0 - np.asarray(rgb, np.float32)


def erode(m: np.ndarray, r: int) -> np.ndarray:
    """m shrunk by r px (a square neighbourhood; outside counts as empty)"""
    if r <= 0:
        return m
    h, w = m.shape
    p = np.pad(m, r)
    out = p[r:r + h, :].copy()
    for d in range(-r, r + 1):
        np.minimum(out, p[r + d:r + d + h, :], out=out)
    q = out
    res = q[:, r:r + w].copy()
    for d in range(-r, r + 1):
        np.minimum(res, q[:, r + d:r + d + w], out=res)
    return res


def edge(h: int, w: int, line: int = 2) -> np.ndarray:
    """a rectangle's border, line px wide"""
    e = np.zeros((h, w), np.float32)
    k = max(1, min(line, h // 2, w // 2))
    e[:k], e[-k:], e[:, :k], e[:, -k:] = 1, 1, 1, 1
    return e


def block(content: np.ndarray | None, h: int | None = None, w: int | None = None, line: int = 2,
          color=None) -> np.ndarray:
    """the ink (h, w, 3) of one block (a clip, a note, the waveform, a tile) in the look. content:
    coverage (h, w) of what's drawn inside it (a clip's notes or wave, 1 = drawn), or None for a
    plain block. filled / mono: a solid block with the content cut out in white; outline: just its
    border, the content drawn in the ink; tint: a pale block with the content in the ink"""
    if content is None:
        content = np.zeros((h, w), np.float32)
    K = _ink(color or PINK)
    if LOOK == "outline":
        c = np.maximum(content, edge(*content.shape, line))
        return c[..., None] * K
    if LOOK == "tint":
        Ks = _ink(PINK_SOFT if color is None else _mix(color, BG, 0.72))
        c = np.maximum(content, edge(*content.shape, max(1, line - 1)))
        return Ks + (K - Ks) * c[..., None]
    return (1 - content)[..., None] * K


def letter_mask(m: np.ndarray, size: float) -> np.ndarray:
    """big type in the look: outlined in the outline look, else as is"""
    if LOOK != "outline":
        return m
    r = max(2, int(round(size * 0.03)))
    return np.clip(m - erode(m, r), 0, 1)


@lru_cache(maxsize=64)
def accent_font(name: str, size: int):
    if name and name not in ACCENT_FONTS and os.path.isfile(os.path.expanduser(name)):   # a font file of your own
        return ImageFont.truetype(os.path.expanduser(name), size)
    path, idx = ACCENT_FONTS.get(name, ACCENT_FONTS[ACCENT_FONT])
    path = os.path.expanduser(path)
    if not os.path.exists(path):                 # not installed here: fall back to the page's type
        return font(size)
    return ImageFont.truetype(path, size, index=idx)


@lru_cache(maxsize=64)
def font(size: int, custom: str | None = None, weight: int = WEIGHT):
    if custom and os.path.exists(custom):
        return ImageFont.truetype(custom, size)
    try:
        f = ImageFont.truetype(GEIST, size)
        f.set_variation_by_axes([weight])
        return f
    except OSError:
        return _load(CONDENSED, size)


def text_mask(text: str, size: int, custom: str | None = None, stretch: float = TEXT_STRETCH,
              fobj=None, weight: int = WEIGHT):
    """Coverage mask (h, w) float32 of `text`, and the baseline row in the mask."""
    f = fobj or font(size, custom, weight)
    l, t, r, b = f.getbbox(text or " ", anchor="ls")
    pad = 3
    w, h = int(r - l) + 2 * pad, int(b - t) + 2 * pad
    im = Image.new("L", (max(1, w), max(1, h)), 0)
    ImageDraw.Draw(im).text((pad - l, pad - t), text, font=f, fill=255, anchor="ls")
    nh = max(1, int(round(h * stretch)))
    im = im.resize((w, nh), Image.LANCZOS)
    return np.asarray(im, np.float32) / 255.0, (pad - t) * stretch


def wrap(text: str, width: float, measure) -> list[str]:
    """text broken at spaces into as few lines as fit `width` (measure(s) -> px), the lines evened
    out so the last one isn't a lone word. A word wider than `width` gets a line of its own."""
    words = text.split()
    if not words:
        return []

    def greedy(w):
        lines, cur = [], ""
        for wd in words:
            t = f"{cur} {wd}" if cur else wd
            if cur and measure(t) > w:
                lines.append(cur)
                cur = wd
            else:
                cur = t
        return lines + [cur]

    best = greedy(width)
    if len(best) > 1:                         # the narrowest width that still needs no more lines
        lo, hi = width * 0.4, width
        for _ in range(12):
            mid = (lo + hi) / 2
            if len(greedy(mid)) <= len(best):
                hi = mid
            else:
                lo = mid
        best = greedy(hi)
    return best


NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def note_name(key: int) -> str:
    # FL Studio naming: key 60 == C5
    return f"{NOTE_NAMES[key % 12]}{key // 12}"


def is_black(key: int) -> bool:
    return key % 12 in (1, 3, 6, 8, 10)
