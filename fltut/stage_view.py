"""The beat preview as a 3D shot inside the full tutorial render: the FL playlist window rendered
in Blender (stage3d), laid out on the page with the title, sakura, petals and waveform box
(titles.ShotTitles). Plan: a playlist scene with "style": "3d"."""
from __future__ import annotations

import math

import numpy as np
from PIL import Image

from . import stage3d, titles
from .views import Analysis, SceneView


class Stage3DView(SceneView):
    boiled = True             # its page has its own boil (titles.PageBoil); skip the frame boil
    scales = False            # drawn full size even for a smaller frame, then shrunk (render._frame)
    def __init__(self, ctx, spec, index):
        super().__init__(ctx, spec, index)
        p = self.proj
        tr = spec.get("tracks", "all")
        if tr == "all" or not tr:
            used = p.used_tracks()
            self.tracks = sorted(used) if used else [0]
        else:
            self.tracks = list(tr)
        self.start_bar = float(spec.get("start_bar", 0))
        self.bars = float(spec["bars"])
        self.frames: list[str] = []
        self.page = None
        self._cache: tuple[int, np.ndarray] | None = None
        self.log = print

    def build(self):
        n = int(math.ceil(self.content_dur * self.fps)) + 1
        self.log(f"3D beat preview: bars {self.start_bar:g}-{self.start_bar + self.bars:g}, {n} frames (Blender)")
        self.frames = stage3d.render_playlist(self.proj, self.tracks, self.start_bar, self.bars, self.fps, n,
                                              self.ctx.sample_for, size=titles.VIEW_SIZE, log=self.log,
                                              shot_bars=float(self.spec.get("shot_bars", stage3d.SHOT_BARS)))
        an = Analysis(self.audio, self.fps, nb=48)
        self.page = titles.ShotTitles(self.spec.get("title", "beat preview"), self.spec.get("subtitle", ""),
                                      spectrum=an)

    def _view(self, i: int) -> np.ndarray:
        if self._cache is None or self._cache[0] != i:
            im = Image.open(self.frames[i]).convert("RGB")
            if im.size != titles.VIEW_SIZE:
                im = im.resize(titles.VIEW_SIZE, Image.BICUBIC)
            self._cache = (i, np.asarray(im))
        return self._cache[1]

    def render(self, lt: float) -> np.ndarray:
        if lt < self.lead:
            if self.hook is not None:
                return self.hook.draw(lt, self.ctx.bg.copy())
            return self.ctx.bg
        ct = lt - self.lead
        i = min(len(self.frames) - 1, max(0, int(ct * self.fps)))
        out = self.page.draw(self._view(i), ct, self.fps)
        op = self.alpha(ct)
        if op < 1:
            bg = self.ctx.bg.astype(np.float32)
            out = (bg + (out.astype(np.float32) - bg) * op).astype(np.uint8)
        return out
