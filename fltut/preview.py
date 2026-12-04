"""Stills of one scene for the Mac app's live preview. `fltut stills` stays running and answers one
JSON request per stdin line with a picture of a scene at a moment. The project, its audio and the
last scene built stay loaded between requests, so an edit comes back in a fraction of a second and
scrubbing through the same scene only draws.

request:  {"id", "plan": top-level keys, "scene": the scene's keys, "intro": draw the hook,
           "last": it's the video's last scene, "at": seconds into it or null, "width": pixels}
answer:   @@still {"id", "path", "at", "end", "bar_sec", "overlays", "ms"}   or   @@error {"id", "message"}

A clip for the preview to play: {"id", "clip": {"plan": a whole plan, "out": an .mp4, "max_seconds",
"intro": the intro's still request, to end the clip "bars" (2) bars past the drop}}, made as
`fltut render` makes it but from the project and audio already loaded here. While it's made:
@@progress {"id", "p"}; then @@clip {"id", "path", "ms"} (or @@error). SIGUSR1 stops it ("Stopped.").
With "stream": true it can play while it's made: @@audio {"id", "path": the soundtrack, "frames",
"fps", "parts"} before the drawing starts, then @@part {"id", "i", "path", "f0", "f1"} as each part is
done, in order (raw H.264 of frames f0 to f1), and @@progress has "rate", frames drawn a second.
A clip drawn in one process sends neither (it's short). Its files stay until the next clip's.
"workers": how many processes draw it (a clip made ahead in the background asks for fewer).
"overlays": where each of the scene's overlays (the hook's, for the intro) sits, for dragging them about:
[{"i": its place in the list, "x", "y": its middle, "w", "h": its size, all fractions of the frame, "on"}]
"at" counts from the scene's first frame (the hook's start for the intro); null picks a moment
where everything's in."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import signal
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
        self.stream_dir: str | None = None              # the last streamed clip's soundtrack and parts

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
                "bar_sec": v.bar_sec, "overlays": O.boxes(v, lt, intro), "reactions": [] if intro else R.boxes(v, lt),
                "ms": round((time.time() - t0) * 1000)}


class Stopped(BaseException):                     # (not an Exception: nothing on the way swallows it)
    pass


_CLIPPING = False


def _stop(*_):
    """SIGUSR1: the app's Stop for a clip being made (ignored between clips)"""
    if _CLIPPING:
        raise Stopped("Stopped.")


def clip(p: Previewer, req: dict, out) -> dict:
    """a quick clip of `plan` from what's loaded (the render module forks its workers from here)"""
    global _CLIPPING
    from .render import render
    t0 = time.time()
    c = req["clip"]
    plan, path = c["plan"], c["out"]
    if c.get("workers"):                               # (made ahead in the background: on fewer cores)
        plan = dict(plan, workers=int(c["workers"]))
    rid = req.get("id")

    began = {}

    def say(tag: str, d: dict):
        out.write(f"@@{tag} " + json.dumps({"id": rid, **d}) + "\n")
        out.flush()

    def progress(x: float):
        d = {"p": round(x, 4)}
        if began:                                      # (how fast it draws: when to start playing)
            d["rate"] = round(x * began["frames"] / max(1e-3, time.time() - began["t"]), 1)
        say("progress", d)

    def begin(wav: str, frames: int, fps: int, parts: int):
        began.update(t=time.time(), frames=frames)
        say("audio", {"path": wav, "frames": frames, "fps": fps, "parts": parts})

    def part(i: int, at: str, f0: int, f1: int):
        say("part", {"i": i, "path": at, "f0": f0, "f1": f1})

    stream = None
    if c.get("stream"):
        if p.stream_dir:                               # (the player is done with the last one by now)
            shutil.rmtree(p.stream_dir, ignore_errors=True)
        p.stream_dir = tempfile.mkdtemp(prefix="fltut-stream-")
        stream = {"dir": p.stream_dir, "begin": begin, "part": part}

    _CLIPPING = True
    try:
        proj, src = p._project(plan)                   # (a Stop while it loads leaves the last project as it was)
        most = c.get("max_seconds")
        if c.get("intro"):                             # (the still just drawn has it, so it's usually already built)
            v, _ = p._scene(c["intro"])
            most = v.lead + float(c.get("bars", 2)) * v.bar_sec
        render(plan, path, log=lambda *a, **k: None, progress=progress, max_seconds=most, sources=(proj, src),
               stream=stream)
    except BaseException:
        if os.path.exists(path):
            os.remove(path)
        raise
    finally:
        _CLIPPING = False
    return {"id": rid, "path": path, "ms": round((time.time() - t0) * 1000)}


def serve() -> int:
    p = Previewer()
    import atexit
    atexit.register(lambda: p.stream_dir and shutil.rmtree(p.stream_dir, ignore_errors=True))
    out = sys.stdout
    sys.stdout = sys.stderr                            # anything printed while drawing stays off the answers
    signal.signal(signal.SIGUSR1, _stop)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            if "clip" in req:
                out.write("@@clip " + json.dumps(clip(p, req, out)) + "\n")
            else:
                out.write("@@still " + json.dumps(p.still(req)) + "\n")
        except Stopped:
            out.write("@@error " + json.dumps({"id": rid, "message": "Stopped."}) + "\n")
        except Exception as e:                         # one bad request mustn't end the preview
            msg = (f"missing {e.args[0]!r}" if isinstance(e, KeyError)
                   else str(e).strip().splitlines()[-1] if str(e).strip() else type(e).__name__)
            out.write("@@error " + json.dumps({"id": rid, "message": msg}) + "\n")
        out.flush()
    return 0
