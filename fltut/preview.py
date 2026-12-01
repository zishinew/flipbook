"""Stills of one scene for the Mac app's live preview. `fltut stills` stays running and answers one
JSON request per stdin line with a picture of a scene at a moment. The project, its audio and the
last scene built stay loaded between requests, so an edit comes back in a fraction of a second and
scrubbing through the same scene only draws.

request:  {"id", "plan": top-level keys, "scene": the scene's keys, "intro": draw the hook,
           "last": it's the video's last scene, "at": seconds into it or null, "width": pixels}
answer:   @@still {"id", "path", "at", "end", "bar_sec", "overlays", "ms"}   or   @@error {"id", "message"}
"overlays": where each of the scene's overlays (the hook's, for the intro) sits, for dragging them about:
[{"i": its place in the list, "x", "y": its middle, "w", "h": its size, all fractions of the frame, "on"}]
"at" counts from the scene's first frame (the hook's start for the intro); null picks a moment
where everything's in."""
from __future__ import annotations

import hashlib
import json
import os
import sys
import tempfile
import time

import numpy as np

from . import audio as A
from . import boil, flp, views
from . import overlays as O
from . import reactions as R
from . import render as RD

WARMUP = 6                      # earlier frames drawn first, so the meters settle (as the stills mode does)
KEEP = 6                        # pictures kept on disk; older ones go


class Previewer:
    def __init__(self):
        self.proj_key = self.proj = None
        self.src_key = self.src = None
        self.scene_key = self.scene = None
        self.fb = boil.FrameBoil(views.W, views.H)
        self.dir = tempfile.mkdtemp(prefix="fltut-stills-")
        self.made: list[str] = []

    def _project(self, plan: dict):
        path = plan["project"]
        k = (path, os.path.getmtime(path))
        if k != self.proj_key:
            self.proj_key, self.proj = k, flp.load(path)
            self.src_key = None
        stems = plan.get("stems") or None
        files = A.find_stem_files(self.proj, stems)
        sk = (k, stems, tuple(sorted((f, os.path.getsize(f), os.path.getmtime(f)) for f in files if os.path.exists(f))))
        if sk != self.src_key:
            self.src_key, self.src = sk, A.build_sources(self.proj, stems, log=lambda *a, **k: None)
            self.scene_key = None
        return self.proj, self.src

    def _scene(self, req: dict):
        plan = dict(req.get("plan") or {})
        spec = dict(req["scene"])
        if not req.get("intro"):
            for k in ("intro_text", "pre_roll"):
                spec.pop(k, None)
            if not req.get("last") and "fade_out" not in spec:
                spec["fade_out"] = float(plan.get("fade", 0.3))
        spec.pop("skip", None)
        spec.pop("seamless", None)
        plan["scenes"] = [spec]
        key = hashlib.sha1(json.dumps([plan, bool(req.get("intro"))], sort_keys=True, default=str).encode()).hexdigest()
        proj, src = self._project(plan)
        if key != self.scene_key or self.scene is None:
            ctx = RD.Ctx(proj, src, plan)
            sc = RD.build_scenes(ctx, log=lambda *a, **k: None)
            R.place_all(sc, lambda *a, **k: None)
            self.scene_key, self.scene = key, sc[0]
        return self.scene, plan

    def still(self, req: dict) -> dict:
        t0 = time.time()
        v, plan = self._scene(req)
        intro = bool(req.get("intro")) and bool(v.intro_text)
        end = v.lead if intro else v.content_dur
        fps = int(plan.get("fps", 60))
        at = req.get("at")
        if at is None:                                 # a moment with everything in
            if intro:
                last = max(v.word_times) if v.word_times else end * 0.8
                at = min(last + 0.5, end - 2 / fps)
            else:
                at = v.content_dur * 0.5
        at = float(min(max(0.0, at), max(0.0, end - 1 / fps)))
        lt = at if intro else v.lead + at
        for k in range(WARMUP, 0, -1):
            v.render(max(0.0, lt - k / fps))
        fr = v.render(lt)
        if plan.get("boil", True) and not getattr(v, "boiled", False):
            fr = O.draw(v, lt, self.fb.apply(O.draw(v, lt, fr, under=True), lt), under=False)
        else:
            fr = O.draw(v, lt, fr)
        fr = R.draw(v, lt, fr)
        from PIL import Image
        w = int(req.get("width") or 540)
        im = Image.fromarray(np.ascontiguousarray(fr)).resize((w, round(w * views.H / views.W)), Image.LANCZOS)
        os.makedirs(self.dir, exist_ok=True)      # macOS (or a cleanup) may clear the temp folder while it runs
        path = os.path.join(self.dir, f"{req.get('id', 0)}.jpg")
        im.save(path, quality=90)
        self.made.append(path)
        while len(self.made) > KEEP:
            old = self.made.pop(0)
            if os.path.exists(old):
                os.remove(old)
        return {"id": req.get("id"), "path": path, "at": round(at, 4), "end": round(end, 4),
                "bar_sec": v.bar_sec, "overlays": O.boxes(v, lt, intro), "ms": round((time.time() - t0) * 1000)}


def serve() -> int:
    p = Previewer()
    out = sys.stdout
    sys.stdout = sys.stderr                            # anything printed while drawing stays off the answers
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            out.write("@@still " + json.dumps(p.still(req)) + "\n")
        except Exception as e:                         # one bad request mustn't end the preview
            msg = (f"missing {e.args[0]!r}" if isinstance(e, KeyError)
                   else str(e).strip().splitlines()[-1] if str(e).strip() else type(e).__name__)
            out.write("@@error " + json.dumps({"id": rid, "message": msg}) + "\n")
        out.flush()
    return 0
