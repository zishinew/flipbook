"""The flat playlist's moves: it zooms in on a pattern for a while, straight on (the scene's "aims", as in
the camera view; Plan: a playlist scene without a "style", with "aims"). Up close the strips are drawn
again at that size, so they stay sharp, and a move can put the clips' names on them; at rest it's the
flat playlist, pixel for pixel."""
from __future__ import annotations

import math

import numpy as np
from PIL import Image, ImageDraw

from . import motion as M
from . import style as S
from .audio import SR
from .camview import AIM_BEATS, QUICK_BLUR, _smooth
from .views import Playhead, PlaylistView, Row, slide_x

F32 = np.float32
ZOOM = 2.0               # how close a move is (times the flat view), before its "Closer"
WHIP = 3.5               # half a whip, frames
NAME_WEIGHT = 560        # the names' font weight


class Move:
    """in on one pattern from t0 to t1 (seconds into the scene); target(t) -> its spot on the page.
    glide: seconds of a smooth zoom there and back (0: it whips)"""

    def __init__(self, t0: float, t1: float, zoom: float, target, glide: float, names: bool):
        self.t0, self.t1, self.zoom, self.target, self.glide, self.names = t0, t1, zoom, target, glide, names


class ZoomPlaylistView(PlaylistView):
    def build(self):
        super().build()
        self.rows = [e for e in self.elements if isinstance(e, Row)]          # (one per track, in order)
        self.heads = [e for e in self.elements if isinstance(e, Playhead)]
        # the picture: the strips' column, with the playhead's ends
        self.vp = (self.bx0, self.top - 10, self.bx1, self.top + self.block_h + 10)
        self.whip = WHIP / self.fps
        self.moves = self._moves()
        self.colours = S._state()                      # the screen's (it's drawn later, outside its colour)
        self._clips: dict = {}
        self._names: dict = {}

    # ------------------------------------------------------------------ where it looks
    def _moves(self) -> list[Move]:
        p, tpb = self.proj, self.proj.ticks_per_bar
        beat = self.bar_sec / 4
        out = []
        for a in self.spec.get("aims") or []:
            if not isinstance(a, dict) or a.get("off") or a.get("all") or a.get("track") is None:
                continue                               # (the whole playlist is the camera's)
            track = int(a["track"])
            if track not in self.tracks:
                continue
            clips = sorted((c.pos / tpb, (c.pos + c.length) / tpb) for c in p.clips if c.track == track and not c.muted)
            if not clips:
                continue
            if a.get("bar") is not None:
                clips = [min(clips, key=lambda c: abs(c[0] - float(a["bar"])))]
            t0 = float(a.get("at", 0) or 0) * beat
            t1 = t0 + max(0.25, float(a.get("beats") or AIM_BEATS)) * beat
            glide = max(0.0, float(a.get("glide") or 0)) * beat
            zoom = max(1.2, ZOOM * min(2.0, max(0.5, float(a.get("zoom") or 1.0))))
            ease = max(1.0, glide / self.bar_sec) if glide > 0 else 0.0
            out.append(Move(t0, t1, zoom, self._target(clips, self.tracks.index(track), zoom, ease), glide,
                            bool(a.get("names"))))
        return out

    def _scrollf(self, t: float) -> float:
        """scroll(), unrounded: up close the strips glide by instead of stepping"""
        cur = self.start_bar + t / self.bar_sec
        sx = (cur - self.ph_frac * self.vis_bars - self.b0) * self.ppb
        return max(0.0, min(float(self.strips[0].shape[1] - self.bw), sx))

    def _target(self, clips, row: int, zoom: float, ease: float):
        """the spot on the page it zooms in on at time t: just ahead of the playhead on the clip that's
        playing (or coming next; or the last one), as camview's. A glide takes clips a bar or less apart
        as one run and eases over to the next"""
        y = self.top + row * (self.rh + self.gap) + self.rh / 2
        if ease > 0:
            runs = []
            for a, b in clips:
                if runs and a - runs[-1][1] <= 1.0:
                    runs[-1] = (runs[-1][0], max(runs[-1][1], b))
                else:
                    runs.append((a, b))
            clips = runs
        ahead = 0.3 * self.vis_bars / zoom

        def spot(a: float, b: float, cur: float, t: float) -> float:
            x_bar = (a + b) / 2 if b - a < 2 * ahead else min(max(cur + ahead, a + ahead), b - ahead)
            return self.bx0 + (x_bar - self.b0) * self.ppb - self._scrollf(t)

        def at(t: float):
            cur = self.start_bar + t / self.bar_sec
            i = next((k for k, (a, b) in enumerate(clips) if b > cur), len(clips) - 1)
            x = spot(*clips[i], cur, t)
            if ease > 0 and i > 0 and clips[i - 1][1] <= cur:
                x0 = spot(*clips[i - 1], cur, t)
                x = x0 + (x - x0) * _smooth((cur - clips[i - 1][1]) / ease)
            return x, y
        return at

    def pose(self, t: float):
        """(zoom, the page spot at the picture's middle, how much the names show) at time t"""
        vx0, vy0, vx1, vy1 = self.vp
        z, tx, ty = 1.0, (vx0 + vx1) / 2, (vy0 + vy1) / 2
        names = 0.0
        for a in self.moves:
            g = a.glide if a.glide > 0 else 2 * self.whip
            w_in = 1.0 if a.t0 <= 0 else _smooth((t - (a.t0 - g / 2)) / g)
            w = min(w_in, 1 - _smooth((t - (a.t1 - g / 2)) / g))
            if w <= 0:
                continue
            qx, qy = a.target(t)
            qz = a.zoom
            if a.glide <= 0 and a.t0 > 0 and t >= a.t0:   # a whip slams in: lands a little wide, snaps in
                qz /= 1 + 0.2 * math.exp(-(t - a.t0) / 0.11)
            nz = z * (qz / z) ** w                     # evenly, in steps of the same ratio, and the spot
            tx = qx - (1 - w) * (qx - tx) * z / nz     # on a straight line across the picture
            ty = qy - (1 - w) * (qy - ty) * z / nz
            z = nz
            if a.names:
                names = max(names, w * w)
        z = max(1.0, z)
        hw, hh = (vx1 - vx0) / (2 * z), (vy1 - vy0) / (2 * z)  # (the picture stays on the column)
        return z, min(max(tx, vx0 + hw), vx1 - hw), min(max(ty, vy0 + hh), vy1 - hh), names

    # ------------------------------------------------------------------ drawing
    def render(self, lt: float) -> np.ndarray:
        if lt < self.lead or not self.moves:
            return super().render(lt)
        ct = lt - self.lead
        z, tx, ty, names = self.pose(ct)
        if z < 1.002:                                  # at rest: the flat playlist
            return super().render(lt)
        op = self.alpha(ct)
        arr = self.ctx.canvas().copy()
        pic = self._picture(ct, op, names)
        k = M.SCALE
        vx0, vy0 = int(round(self.vp[0] * k)), int(round(self.vp[1] * k))
        reg = arr[vy0:vy0 + pic.shape[0], vx0:vx0 + pic.shape[1]]
        pic = pic[:reg.shape[0], :reg.shape[1]]
        if (reg == 255).all():
            reg[...] = pic
        else:                                          # multiplied, like ink: a * b / 255, rounded
            m = reg.astype(np.uint16) * pic + 128
            reg[...] = (m + (m >> 8)) >> 8
        for e in self.elements:                        # the title, credit, flower and visualizer as ever
            if not isinstance(e, (Row, Playhead)):
                e.draw(ct, arr, op)
        if self.enter == "drop":
            arr = self.drop_fx(ct, arr)
        return arr

    def _picture(self, ct: float, op: float, names: float) -> np.ndarray:
        """the column zoomed in, at the frame's size; moving fast, the mean of a few moments of the shutter"""
        dt = 0.5 / self.fps
        a, b = self.pose(ct - dt), self.pose(ct + dt)
        vx0, vy0, vx1, vy1 = self.vp
        z, tx, ty = self.pose(ct)[:3]
        hw, hh = (vx1 - vx0) / (2 * z), (vy1 - vy0) / (2 * z)
        move = 0.0
        for px, py in ((tx - hw, ty - hh), (tx + hw, ty + hh), (tx, ty)):   # where what's in view goes
            qa = (a[0] * (px - a[1]), a[0] * (py - a[2]))
            qb = (b[0] * (px - b[1]), b[0] * (py - b[2]))
            move = max(move, abs(qa[0] - qb[0]), abs(qa[1] - qb[1]))
        move *= M.SCALE
        n = 1 if move < 3 else min(QUICK_BLUR if self.ctx.plan.get("quick") else 9, int(math.ceil(move / 3)))
        if n == 1:
            return self._draw(ct, op, z, tx, ty, names)
        acc = None
        for i in range(n):
            zs, xs, ys, _ = self.pose(ct - dt + 2 * dt * i / (n - 1))
            im = self._draw(ct, op, zs, xs, ys, names)
            acc = im.astype(np.uint16) if acc is None else acc + im
        return ((acc * 2 + n) // (2 * n)).astype(np.uint8)

    def _draw(self, ct: float, op: float, z: float, tx: float, ty: float, names: float) -> np.ndarray:
        """the column at zoom z round the page spot (tx, ty): its strips drawn again at that size"""
        k = M.SCALE
        vx0, vy0, vx1, vy1 = self.vp
        vw, vh = vx1 - vx0, vy1 - vy0
        pw, ph = int(round(vw * k)), int(round(vh * k))
        s = z * k                                      # picture px per page px
        m = 1 if s >= 1 else int(math.ceil(1 / s - 1e-9))   # (smaller than the page: drawn bigger, averaged down)
        sr = s * m
        ox, oy = vw / 2 * k * m - tx * sr, vh / 2 * k * m - ty * sr    # page (x, y) -> (ox + sr x, oy + sr y)
        pic = np.full((ph * m, pw * m, 3), 255.0, F32)
        sxf = self._scrollf(ct)
        for track, e in zip(self.tracks, self.rows):
            if ct < e.t0:
                continue
            x, _ = slide_x(ct, e.t0, self.bx0, self.bw, e.side, self.fps)
            X0, X1 = max(0, round(ox + sr * x)), min(pic.shape[1], round(ox + sr * (x + self.bw)))
            Y0, Y1 = round(oy + sr * e.y), round(oy + sr * (e.y + self.rh))
            c, d = max(0, Y0), min(pic.shape[0], Y1)
            if X1 <= X0 or d <= c:
                continue
            org = ox + sr * (x - sxf)                  # where the strip's px 0 is
            ink = self._row_ink(track, org, sr, X0, X1, Y1 - Y0, names)
            reg = pic[c:d, X0:X1]
            reg *= 1 - ink[c - Y0:d - Y0] * (op / 255.0)
        for e in self.heads:
            if ct < e.t0:
                continue
            a = round(ox + sr * e.x)
            b = max(a + 1, round(ox + sr * (e.x + 2)))
            c, d = max(0, round(oy + sr * e.y0)), min(pic.shape[0], round(oy + sr * e.y1))
            a, b = max(0, a), min(pic.shape[1], b)
            if b > a and d > c:
                pic[c:d, a:b] *= 1 - e.K[0, 0] * (op * 0.85 / 255.0)
        if m > 1:
            acc = sum(pic[i::m, j::m] for i in range(m) for j in range(m))
            pic = acc * (1.0 / (m * m))
        return (pic + 0.5).clip(0, 255).astype(np.uint8)

    # ------------------------------------------------------------------ the strips, at any size
    def _clip_list(self, track: int) -> list[dict]:
        """the track's clips in the scene's reach, as _strip() draws them (page px from the strip's left)"""
        got = self._clips.get(track)
        if got is not None:
            return got
        p = self.proj
        tpb = p.ticks_per_bar
        out = []
        for clip in p.clips:
            if clip.track != track:
                continue
            cb0, cb1 = clip.pos / tpb, (clip.pos + clip.length) / tpb
            if cb1 < self.b0 or cb0 > self.b1:
                continue
            x0, x1 = int(round(self._bx(cb0))) + 2, int(round(self._bx(cb1))) - 2
            if x1 - x0 < 3:
                continue
            c = {"x0": x0, "x1": x1, "name": p.clip_name(clip), "kind": clip.kind}
            if clip.kind == "pattern":
                c["notes"] = self._note_boxes(clip)
            else:
                c["wave"] = self._wave_of(clip, x1 - x0)
            out.append(c)
        self._clips[track] = out
        return out

    def _note_boxes(self, clip):
        """_pattern()'s notes, in page px from the clip's body: (x0, x1, y0, y1) arrays, or None"""
        p = self.proj
        pat = p.patterns.get(clip.ref)
        if not pat or not pat.notes:
            return None
        tpb = p.ticks_per_bar
        bh = self.rh
        lo, hi = min(n.key for n in pat.notes), max(n.key for n in pat.notes)
        span = hi - lo
        th = 2 if bh < 24 else 3
        loop = pat.length_ticks()
        loop = int(math.ceil(loop / tpb) * tpb) if loop else clip.length
        off = 0 if math.isnan(clip.start_off) or clip.start_off < 0 else clip.start_off
        ppt = self.ppb / tpb
        boxes = []
        rep = 0
        while rep * loop < clip.length + off and loop > 0:
            for n in pat.notes:
                t = n.pos + rep * loop - off
                if t < 0 or t >= clip.length:
                    continue
                y = 4 + (hi - n.key) / span * (bh - 8 - th) if span else bh / 2 - 1
                x = t * ppt
                x2 = min(clip.length, t + max(n.length, tpb // 32)) * ppt
                boxes.append((x, max(x + 3, x2 - 1), y, y + th))
            rep += 1
        return np.array(boxes, np.float64).reshape(-1, 4) if boxes else None

    def _wave_of(self, clip, cw: int):
        """_audio()'s sound for the clip: (its samples, mono; the share of the clip they fill; the
        loudness the waveform is scaled to, as the flat strip has it), or None"""
        a = self.ctx.sample_for(clip.ref)
        if a is None:
            return None
        p = self.proj
        start = 0.0 if math.isnan(clip.start_off) or clip.start_off <= 0 else clip.start_off / 1000
        dur = p.ticks_to_sec(clip.length)
        seg = np.asarray(a[int(start * SR):int((start + dur) * SR)], F32)
        seg = seg.mean(axis=1) if seg.ndim == 2 else seg
        if dur <= 0 or len(seg) == 0:
            return None
        share = len(seg) / SR / dur
        ncols = min(cw, int(round(share * cw)))
        if ncols <= 0:
            return None
        edges = np.linspace(0, len(seg), ncols + 1).astype(int)
        pk = np.maximum.reduceat(np.abs(seg), np.minimum(edges[:-1], len(seg) - 1))
        ref = float(np.percentile(pk, 98) or 1.0) / 0.9
        return seg, share, ref

    def _row_ink(self, track: int, org: float, sr: float, X0: int, X1: int, h: int, names: float = 0.0):
        """the ink (h, X1 - X0, 3) of a track's strip drawn sr times the page's size, its px 0 at org. names:
        how much each clip's name shows, in a strip along its top (its notes moved down out of the way),
        drawn like the notes"""
        st = self.colours
        look = st[5]
        K, Ks = 255.0 - np.asarray(st[0], F32), 255.0 - np.asarray(st[2], F32)
        ink = np.zeros((h, X1 - X0, 3), F32)
        nb = max(1, round(min(self.rh * 0.4, 14) * sr))          # the name's strip, all the way in
        band = min(h // 2, int(round(nb * names))) if names > 0 else 0
        for c in self._clip_list(track):
            a, b = round(org + sr * c["x0"]), round(org + sr * c["x1"])
            wa, wb = max(X0, a), min(X1, b)
            if wb <= wa:
                continue
            body = np.ones((h, wb - wa), F32)
            under = body[band:]                        # (under the name)
            if c["kind"] == "pattern":
                if c["notes"] is not None:
                    self._cut_notes(under, c["notes"], a, wa, sr, sr * (h - band) / h)
            elif c["wave"] is not None:
                self._cut_wave(under, c["wave"], a, b, wa, sr)
            content = 1 - body
            if band > 0:
                self._name(content, c["name"], a, b, wa, X0, nb, band, names)
            if look in ("outline", "tint"):
                line = max(1, round((2 if look == "outline" else 1) * sr))
                L = max(1, min(line, h // 2, (b - a) // 2))
                e = np.zeros_like(content)
                e[:L], e[-L:] = 1, 1
                e[:, max(0, a - wa):max(0, a + L - wa)] = 1
                e[:, max(0, b - L - wa):max(0, b - wa)] = 1
                cov = np.maximum(content, e)
                blk = cov[..., None] * K if look == "outline" else Ks + (K - Ks) * cov[..., None]
            else:
                blk = (1 - content)[..., None] * K
            ink[:, wa - X0:wb - X0] = blk
        return ink

    @staticmethod
    def _cut_notes(body, boxes, a: int, wa: int, sr: float, sy: float):
        """the notes cut out of a clip's body (its window from wa; the clip's left at a), sy px a page px down"""
        h, w = body.shape
        xs0 = np.rint(a + sr * boxes[:, 0]).astype(int) - wa
        xs1 = np.rint(a + sr * boxes[:, 1]).astype(int) - wa
        ys0 = np.rint(sy * boxes[:, 2]).astype(int)
        ys1 = np.maximum(ys0 + 1, np.rint(sy * boxes[:, 3]).astype(int))
        for i in np.nonzero((xs1 > 0) & (xs0 < w))[0]:
            body[max(0, ys0[i]):ys1[i], max(0, xs0[i]):min(w, xs1[i])] = 0

    @staticmethod
    def _cut_wave(body, wave, a: int, b: int, wa: int, sr: float):
        """the waveform cut out of a clip's body, its columns at this size"""
        seg, share, ref = wave
        h, w = body.shape
        cw = b - a
        ncols = min(cw, int(round(share * cw)))
        ca, cb = max(0, wa - a), min(ncols, wa - a + w)
        if cb <= ca:
            return
        n = len(seg)
        edges = np.linspace(0, n, ncols + 1).astype(int)[ca:cb + 1]
        part = seg[edges[0]:edges[-1]]
        if len(part) == 0:
            return
        loc = np.minimum(edges[:-1] - edges[0], len(part) - 1)
        pk = np.maximum.reduceat(np.abs(part), loc).astype(F32)
        cnt = np.maximum(1, edges[1:] - edges[:-1])
        rms = np.sqrt(np.add.reduceat(part.astype(np.float64) ** 2, loc) / cnt).astype(F32)
        empty = edges[1:] <= edges[:-1]
        pk[empty], rms[empty] = 0, 0
        inset = max(1, round(2 * sr))
        hb = h - 2 * inset
        if hb <= 0:
            return
        half = hb / 2
        hp = np.clip(pk / ref * (half - 6 * sr), 0.8 * sr, half - 4 * sr)
        hr = np.clip(rms / ref * 1.5 * (half - 6 * sr), 0.8 * sr, half - 4 * sr)
        rows = np.abs(np.arange(hb, dtype=F32)[:, None] + 0.5 - half)
        cov = np.maximum(np.clip(hp[None] - rows + 0.5, 0, 1) * 0.55, np.clip(hr[None] - rows + 0.5, 0, 1))
        body[inset:inset + hb, ca - (wa - a):cb - (wa - a)] *= 1 - cov

    # ------------------------------------------------------------------ the names
    def _name(self, content, name: str, a: int, b: int, wa: int, X0: int, nb: int, band: int, alpha: float):
        """a clip's name in the strip along its top (band px of it showing, nb all the way in): at its left,
        kept in view along it till its end pushes it off; none on a clip too short to hold it whole"""
        px = max(6, round(nb * 0.74))
        mask = self._name_mask(name, px, nb)
        pad = max(2, round(nb * 0.36))
        if b - a < mask.shape[1] + 2 * pad:
            return
        x = min(max(a, X0) + pad, b - pad - mask.shape[1]) - wa     # in the window
        y = band - nb + max(1, round(nb * 0.12))                    # (slides down in with its strip)
        h, w = content.shape
        x0, x1 = max(0, x), min(w, x + mask.shape[1])
        y0, y1 = max(0, y), min(band, y + nb)
        if x1 > x0 and y1 > y0:
            reg = content[y0:y1, x0:x1]
            np.maximum(reg, mask[y0 - y:y1 - y, x0 - x:x1 - x] * alpha, out=reg)

    def _name_mask(self, name: str, px: int, th: int) -> np.ndarray:
        """the name's coverage (th, width), set in the middle of a tag th tall"""
        key = (name, px, th)
        m = self._names.get(key)
        if m is None:
            if len(self._names) > 400:
                self._names.clear()
            f = S.font(px, None, NAME_WEIGHT)
            w = max(1, int(math.ceil(f.getlength(name))) + 2)
            im = Image.new("L", (w, th), 0)
            ImageDraw.Draw(im).text((1, th / 2), name, font=f, fill=255, anchor="lm")
            m = np.asarray(im, F32) / 255.0
            self._names[key] = m
        return m
