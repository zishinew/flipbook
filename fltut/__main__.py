"""fltut (Flipbook's engine) - turn an FL Studio project into a 'how to make beats like' tutorial video.

  python3 -m fltut gui [project.flp]                 open the app
  python3 -m fltut make project.flp [options]        plan + render in one go
  python3 -m fltut plan project.flp [options]        write the editable scene plan (.json) only
  python3 -m fltut render plan.json [--out x.mp4]    render an (edited) plan
  python3 -m fltut info project.flp                  show what was read from the project
  python3 -m fltut inspect project.flp --json        the project as JSON (for the Mac app)
  python3 -m fltut song project.flp                  the whole song as one .wav, to listen through it
  python3 -m fltut voice plan.json --out x.wav       just the intro voice, with its effects
  python3 -m fltut voice plan.json --spectrum        its spectrum into the EQ (JSON, for the Mac app)
  python3 -m fltut words plan.json                   when each hook word is said, and what was heard (JSON)
"""
from __future__ import annotations

import argparse
import json
import os
import sys

from . import flp, plan as planmod

SETTINGS = os.path.expanduser("~/.fltut.json")
DEFAULTS = {"hook": "how to make beats like", "credits": "", "loop_credit": "", "fps": 60, "gap": 0.4}


def load_settings() -> dict:
    s = dict(DEFAULTS)
    try:
        with open(SETTINGS) as f:
            s.update(json.load(f))
    except (OSError, ValueError):
        pass
    return s


def save_settings(s: dict) -> None:
    try:
        with open(SETTINGS, "w") as f:
            json.dump({k: s[k] for k in DEFAULTS if k in s}, f, indent=2)
    except OSError:
        pass


def default_out(project_path: str) -> str:
    base = os.path.splitext(project_path)[0]
    return base + " tutorial.mp4"


def _plan_args(p: argparse.ArgumentParser):
    st = load_settings()
    p.add_argument("project")
    p.add_argument("--stems", help="folder with FL stem exports (File > Export > WAV, 'Split mixer tracks')")
    p.add_argument("--hook", default=st["hook"])
    p.add_argument("--credits", default=st["credits"], help='e.g. "@you + @collab"')
    p.add_argument("--loop-credit", default=st["loop_credit"], help="credit shown on the original loop")
    p.add_argument("--fps", type=int, default=st["fps"])
    p.add_argument("--gap", type=float, default=st["gap"], help="silent blank gap between clips, seconds")
    p.add_argument("--preview-bars", type=int, default=8)
    p.add_argument("--element-bars", type=int, default=4)
    p.add_argument("--drum-bars", type=int, default=8)
    p.add_argument("--final-bars", type=int, default=12)
    p.add_argument("--section", help="the bars the instrument, loop and drum scenes come from, as FL numbers them: "
                                     "'17-32' (the drop, say). Left out, each comes from where it first plays")
    p.add_argument("--type", default="tutorial", choices=planmod.TYPES,
                   help="tutorial: each sound on its own; buildup: the sounds stacking up with no gaps into the "
                        "whole beat; showcase: the playlist of the section, the whole beat playing")
    p.add_argument("--out")
    p.add_argument("--keep", help="a plan whose scenes to keep as they are (its \"section\" the part they came "
                                   "from): the scenes planned again from --section, with what you made kept")


def parse_section(text: str | None) -> tuple[int, int] | None:
    """'17-32' (FL's bar numbers, both included) -> (16, 32): first bar from 0, end bar"""
    if not text:
        return None
    a, _, b = text.replace(":", "-").partition("-")
    first, last = int(a), int(b or a)
    if last < first:
        first, last = last, first
    return max(0, first - 1), max(1, last)


def _make_plan(a) -> dict:
    proj = flp.load(a.project)
    pl = planmod.make_plan(proj, hook=a.hook, credits=a.credits, loop_credit=a.loop_credit,
                           preview_bars=a.preview_bars, element_bars=a.element_bars,
                           drum_bars=a.drum_bars, final_bars=a.final_bars, fps=a.fps, stem_dir=a.stems,
                           gap=a.gap, section=parse_section(a.section), kind=a.type)
    if getattr(a, "keep", None):                       # the scenes you have, kept as you made them
        with open(a.keep) as f:
            k = json.load(f)
        was = k.get("section")
        before = planmod.make_plan(proj, hook=a.hook, credits=a.credits, loop_credit=a.loop_credit,
                                   preview_bars=a.preview_bars, element_bars=a.element_bars,
                                   drum_bars=a.drum_bars, final_bars=a.final_bars, fps=a.fps, stem_dir=a.stems,
                                   gap=a.gap, section=tuple(was), kind=a.type) if was else None
        pl["scenes"] = planmod.carry(k.get("scenes") or [], before.get("section") if before else None, pl,
                                     before["scenes"] if before else None)
    v = pl["scenes"][0].get("intro_voice") if pl["scenes"] else None
    print(f"intro voice: {os.path.basename(v)}" if v else
          f"no voice line matches {a.hook!r}: add an mp3 named like 'miku {a.hook}.mp3' to fltut/voices")
    if pl.get("missing_samples"):
        print("missing samples (their sections were left out): " + ", ".join(pl["missing_samples"]))
    if a.stems:
        pl["stems"] = os.path.abspath(a.stems)
    save_settings({"hook": a.hook, "credits": a.credits, "loop_credit": a.loop_credit, "fps": a.fps,
                   "gap": a.gap})
    return pl


def channel_plays(proj) -> dict[int, list[list[float]]]:
    """where each sound plays in the arrangement, [start bar, end bar] stretches: from its notes (FL
    loops a pattern clip longer than its pattern), or its audio clips; gaps under a bar close up"""
    import math
    tpb = proj.ticks_per_bar
    spans: dict[int, list[tuple[float, float]]] = {}
    for c in proj.clips:
        if c.muted:
            continue
        if c.kind != "pattern":
            for ch in proj.clip_channels(c):
                spans.setdefault(ch, []).append((c.pos, c.pos + c.length))
            continue
        pat = proj.patterns.get(c.ref)
        if not pat:
            continue
        off = 0 if math.isnan(c.start_off) or c.start_off < 0 else c.start_off
        loop = pat.length_ticks() or c.length
        loop = int(math.ceil(loop / tpb) * tpb) if loop else c.length
        rep = 0
        while rep * loop < c.length + off:
            for n in pat.notes:
                t = n.pos + rep * loop - off
                if 0 <= t < c.length:
                    spans.setdefault(n.channel, []).append((c.pos + t, c.pos + min(c.length, t + max(n.length, tpb // 16))))
            rep += 1
            if loop <= 0:
                break
    out = {}
    for ch, ss in spans.items():
        merged: list[list[float]] = []
        for a, b in sorted(ss):
            if merged and a <= merged[-1][1] + tpb:
                merged[-1][1] = max(merged[-1][1], b)
            else:
                merged.append([a, b])
        out[ch] = [[round(a / tpb, 3), round(b / tpb, 3)] for a, b in merged]
    return out


PREVIEW_BARS = 4         # how much of a sound its play button plays (at most 10 s)


def sound_previews(project: str, stems: str | None = None) -> dict[str, str]:
    """A few seconds of each sound on its own, from where it first plays, all at one loudness: what
    the Mac app's play button beside each sound plays. {channel: wav}. Made once, then kept in the
    temp folder until the project or its exports change."""
    import hashlib
    import tempfile

    import numpy as np

    from . import audio as A
    proj = flp.load(project)
    files = A.find_stem_files(proj, stems)
    key = hashlib.sha1(repr(sorted((f, os.path.getsize(f), os.path.getmtime(f))
                                   for f in {proj.path, *files} if os.path.exists(f))).encode()).hexdigest()[:16]
    out = os.path.join(tempfile.gettempdir(), "fltut-sounds-" + key)
    index = os.path.join(out, "index.json")
    if os.path.exists(index):
        with open(index) as f:
            return json.load(f)
    os.makedirs(out, exist_ok=True)
    src = A.build_sources(proj, stems, log=lambda *a, **k: None)
    plays = channel_plays(proj)
    res = {}
    for ch, a in src.channel_audio.items():
        span = plays.get(ch)
        if a is None or not span:
            continue
        s0 = int(proj.bars_to_sec(span[0][0]) * A.SR)
        x = np.array(a[s0:s0 + int(min(proj.bars_to_sec(PREVIEW_BARS), 10.0) * A.SR)], np.float32)
        on = np.flatnonzero(np.abs(x).max(axis=1) > 10 ** (-50 / 20)) if len(x) else []
        if not len(on):
            continue
        x = x[max(0, on[0] - int(0.01 * A.SR)):]            # from the sound itself, not the silence before it
        x *= min(10 ** ((-18 - A.lufs(x)) / 20), 10 ** (18 / 20))
        peak = float(np.abs(x).max())
        if peak > 0.98:
            x *= 0.98 / peak
        f = min(len(x), int(0.15 * A.SR))
        x[len(x) - f:] *= np.linspace(1, 0, f, dtype=np.float32)[:, None]
        path = os.path.join(out, f"{ch}.wav")
        A.write_wav(path, x)
        res[str(ch)] = path
    with open(index, "w") as f:
        json.dump(res, f)
    return res


def song_audio(project: str, stems: str | None = None) -> str:
    """the whole song as one .wav (your master export, else the sounds summed), from its first bar:
    what the Mac app plays while you pick the part of the song to show. Made once, then kept in the
    temp folder until the project or its exports change."""
    import hashlib
    import tempfile

    from . import audio as A
    proj = flp.load(project)
    files = A.find_stem_files(proj, stems)
    key = hashlib.sha1(repr(sorted((f, os.path.getsize(f), os.path.getmtime(f))
                                   for f in {proj.path, *files} if os.path.exists(f))).encode()).hexdigest()[:16]
    out = os.path.join(tempfile.gettempdir(), f"fltut-song-{key}.wav")
    if not os.path.exists(out):
        src = A.build_sources(proj, stems, log=lambda *a, **k: None)
        n = int((proj.ticks_to_sec(proj.song_ticks) + 1.0) * A.SR)
        x = src.mix[:n]
        f = min(len(x), int(0.3 * A.SR))
        x[len(x) - f:] *= __import__("numpy").linspace(1, 0, f, dtype="float32")[:, None]
        A.write_wav(out + ".part.wav", x)
        os.replace(out + ".part.wav", out)
    return out


def inspect(project: str, stems: str | None = None) -> dict:
    """Everything the Mac app needs to offer as choices: channels (sounds) with their role and
    whether we can make sound for them, playlist tracks with their clips, patterns, voice lines."""
    from . import audio as A
    from . import reactions
    proj = flp.load(project)
    roles = planmod.classify(proj)
    try:
        ok, missing = A.available_channels(proj, stems)
    except Exception:                        # noqa: BLE001 - a broken stem folder shouldn't hide the project
        ok, missing = set(proj.channels), []
    tpb = proj.ticks_per_bar
    plays = channel_plays(proj)
    clips = [c for c in proj.clips if not c.muted]
    tracks = []
    for t in proj.used_tracks():
        mine = [c for c in clips if c.track == t]
        chans = sorted({ch for c in mine for ch in proj.clip_channels(c)})
        tracks.append({"index": t, "name": proj.track_names.get(t) or f"Track {t + 1}", "channels": chans,
                       # [start bar, end bar, name, pattern id or -1]
                       "clips": [[round(c.pos / tpb, 3), round((c.pos + c.length) / tpb, 3), proj.clip_name(c),
                                  c.ref if c.kind == "pattern" else -1]
                                 for c in sorted(mine, key=lambda c: c.pos)]})
    return {
        "path": os.path.abspath(project), "name": proj.name, "tempo": proj.tempo,
        "song_bars": round(proj.song_bars, 3), "sec_per_bar": proj.bars_to_sec(1),
        "channels": [{"index": c.index, "name": c.name or f"Channel {c.index + 1}", "kind": c.kind,
                      "role": roles.get(c.index, "other"), "available": c.index in ok,
                      "plays": plays.get(c.index, [])}
                     for c in sorted(proj.channels.values(), key=lambda c: c.index) if c.kind != "automation"],
        "tracks": tracks,
        "patterns": [{"id": p.id, "name": p.name or f"Pattern {p.id}", "channels": sorted(p.channels()),
                      "notes": len(p.notes)}
                     for p in sorted(proj.patterns.values(), key=lambda p: p.id) if p.notes],
        "voices": [{"text": k, "path": v} for k, v in sorted(A.voice_lines().items())],
        "reactions": reactions.library(),
        "missing_samples": missing,
        # the bars a new plan's instrument, loop and drum scenes are suggested from: [first, end)
        "suggested_section": list(planmod.suggest_section(proj)),
    }


def voice_preview(pl: dict, out: str | None = None, spectrum: bool = False) -> str:
    """the intro voice line with its pitch, bitcrush, stutter and EQ, at the level the video plays it.
    spectrum: instead, the JSON spectrum of the line going into the EQ (for the app's graph EQ)"""
    from . import audio as A
    spec = next((s for s in pl.get("scenes", []) if not s.get("skip")), {})
    path = spec.get("intro_voice") or A.find_voice(spec.get("intro_text", ""))
    if not path or not os.path.exists(path):
        raise FileNotFoundError("no voice line for this hook")
    tempo = flp.load(pl["project"]).tempo if pl.get("project") else 140.0
    x, _, _, _ = A.voice_fx(A.load_audio(path), spec, 60.0 / tempo, with_eq=not spectrum)
    if spectrum:                                      # plus its length and loudness, for the intro timeline
        env = A.envelope(x)[:: A.SR // 100]
        return json.dumps({"lo": 20, "hi": 20000, "db": A.spectrum(x), "seconds": round(len(x) / A.SR, 4),
                           "env": [round(float(e), 3) for e in env]})
    x = x * 10 ** (float(spec.get("voice_db", 0) or 0) / 20)
    A.write_wav(out, A.soft_limit(x))
    return out


def heard_words(pl: dict) -> str:
    """JSON: when each word of the hook starts in its voice file (seconds), what the voice was heard
    saying, and which words were found in it (for the app's Words list)"""
    from . import audio as A
    spec = next((s for s in pl.get("scenes", []) if not s.get("skip")), {})
    words = str(spec.get("intro_text", "")).split()
    path = spec.get("intro_voice") or A.find_voice(spec.get("intro_text", ""))
    voice = A.load_audio(path) if path and os.path.exists(path) else None
    r = A.align_words(voice, words, path if voice is not None else None)
    r["times"] = [round(t, 3) for t in r["times"]]
    return json.dumps(r)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="fltut", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd")
    g = sub.add_parser("gui")
    g.add_argument("project", nargs="?")
    _plan_args(sub.add_parser("make"))
    _plan_args(sub.add_parser("plan"))
    r = sub.add_parser("render")
    r.add_argument("plan")
    r.add_argument("--out")
    r.add_argument("--stems")
    r.add_argument("--progress", action="store_true", help="print '@@progress <0..1>' lines (for the Mac app)")
    r.add_argument("--max-seconds", type=float)
    r.add_argument("--audio-only", action="store_true", help="write just the soundtrack (.wav)")
    r.add_argument("--stills", help="write PNG stills at these seconds (comma separated) instead of a video")
    i = sub.add_parser("info")
    i.add_argument("project")
    j = sub.add_parser("inspect")
    j.add_argument("project")
    j.add_argument("--stems")
    j.add_argument("--json", action="store_true")
    sg = sub.add_parser("song")
    sg.add_argument("project")
    sg.add_argument("--stems")
    so = sub.add_parser("sounds")
    so.add_argument("project")
    so.add_argument("--stems")
    sub.add_parser("stills", help="stay running, answering JSON requests on stdin with stills of a scene (the Mac app's preview)")
    v = sub.add_parser("voice")
    v.add_argument("plan")
    v.add_argument("--out")
    v.add_argument("--spectrum", action="store_true", help="print the line's spectrum (JSON) instead")
    w = sub.add_parser("words")
    w.add_argument("plan")
    a = ap.parse_args(argv)

    if a.cmd in (None, "gui"):
        from .gui import run
        run(getattr(a, "project", None))
        return 0
    if a.cmd == "inspect":
        print(json.dumps(inspect(a.project, a.stems)))
        return 0
    if a.cmd == "song":
        print(song_audio(a.project, a.stems), flush=True)
        return 0
    if a.cmd == "sounds":
        print(json.dumps(sound_previews(a.project, a.stems)))
        return 0
    if a.cmd == "stills":
        from .preview import serve
        return serve()
    if a.cmd == "voice":
        if not a.out and not a.spectrum:
            raise ValueError("voice needs --out or --spectrum")
        print(voice_preview(planmod.load(a.plan), a.out, a.spectrum), flush=True)
        return 0
    if a.cmd == "words":
        print(heard_words(planmod.load(a.plan)), flush=True)
        return 0
    if a.cmd == "info":
        proj = flp.load(a.project)
        print(flp.describe(proj))
        print("\nscenes:")
        for s in planmod.make_plan(proj)["scenes"]:
            print(f"  {s['kind']:9s} {s['title']!r}  bars={s['bars']}  audio={s['audio']}")
        return 0
    if a.cmd == "plan":
        pl = _make_plan(a)
        out = a.out or os.path.splitext(default_out(a.project))[0] + ".json"
        planmod.save(pl, out)
        print(out)
        return 0
    if a.cmd == "make":
        from .render import render
        pl = _make_plan(a)
        out = a.out or default_out(a.project)
        planmod.save(pl, os.path.splitext(out)[0] + ".json")
        render(pl, out, stem_dir=a.stems)
        return 0
    if a.cmd == "render":
        from .render import render
        pl = planmod.load(a.plan)
        ext = ".wav" if a.audio_only else ".mp4"
        out = a.out or os.path.splitext(a.plan)[0] + ext
        prog = None
        if a.progress:
            def prog(x: float):
                print(f"@@progress {x:.4f}", flush=True)
        if a.stills:
            times = [float(t) for t in a.stills.split(",") if t.strip()]
            print(render(pl, out, stem_dir=a.stems, still_times=times, stills_dir=a.out or os.path.splitext(a.plan)[0] + "_stills"), flush=True)
            return 0
        render(pl, out, stem_dir=a.stems, progress=prog, max_seconds=a.max_seconds, audio_only=a.audio_only)
        print(f"@@done {out}", flush=True)
        return 0
    return 1


def _cli() -> int:
    try:
        return main()
    except (FileNotFoundError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(_cli())
