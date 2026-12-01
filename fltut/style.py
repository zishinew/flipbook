"""Look: white page and the user's own red-pink (#ff2d6f, their site's accent and their pfp) for
everything, set in their site's type (Geist, heavy, like the osunn wordmark)."""
from __future__ import annotations

import os
from functools import lru_cache

import numpy as np
from PIL import Image, ImageDraw, ImageFont

BG = (255, 255, 255)
PINK = (255, 45, 111)           # #ff2d6f: the one ink every element is drawn in
PINK_DEEP = (212, 19, 76)       # #d4134c (the site's deep accent): playhead, notes that are sounding
PINK_SOFT = (255, 196, 212)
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


@lru_cache(maxsize=64)
def accent_font(name: str, size: int):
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


NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def note_name(key: int) -> str:
    # FL Studio naming: key 60 == C5
    return f"{NOTE_NAMES[key % 12]}{key // 12}"


def is_black(key: int) -> bool:
    return key % 12 in (1, 3, 6, 8, 10)
