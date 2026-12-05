"""Turn a parsed project into an editable list of tutorial scenes (JSON)."""
from __future__ import annotations

import json
import math
import os
import re

from .audio import available_channels, find_voice
from .flp import Project

DRUM_WORDS = r"kick|snare|clap|hat|hh|hihat|perc|808|rim|ride|crash|cymbal|tom|shaker|snap|bass ?drum|bd|drum|open"
FX_WORDS = r"scape|atmos|ambien|texture|riser|impact|transition|sweep|noise|vinyl|rain|reverse|rev|fx|whoosh|chant|pad fx"
TAG_WORDS = r"\btag\b|producer tag|^tag|tag$"
BUILDUP_WORDS = r"transition|riser|\brise|uplift|build|crash|impact|sweep|roll|fill|reverse|whoosh|downlift"


def _has(words: str, text: str) -> bool:
    return re.search(words, text.lower()) is not None


def classify(proj: Project) -> dict[int, str]:
    """channel -> drums | fx | tag | loop | melodic | other"""
    out = {}
    for ch in proj.channels.values():
        name = ch.name + " " + os.path.basename(ch.sample_path or "")
        if _has(TAG_WORDS, ch.name):
            out[ch.index] = "tag"
        elif _has(FX_WORDS, name):
            out[ch.index] = "fx"
        elif _has(DRUM_WORDS, name) and ch.kind != "plugin":
            out[ch.index] = "drums"
        elif ch.kind == "audio_clip":
            out[ch.index] = "loop"
        elif ch.kind in ("plugin", "sampler", "layer"):
            out[ch.index] = "melodic"
        else:
            out[ch.index] = "other"
    return out


def _active_matrix(proj: Project, channels: set[int] | None = None):
    """bar -> set(tracks) active (optionally restricted to clips touching `channels`)."""
    nbars = int(math.ceil(proj.song_bars))
    act = [set() for _ in range(nbars)]
    tpb = proj.ticks_per_bar
    for c in proj.clips:
        if c.muted:
            continue
        if channels is not None and not (proj.clip_channels(c) & channels):
            continue
        b0 = int(c.pos // tpb)
        b1 = int(math.ceil((c.pos + c.length) / tpb))
        for b in range(b0, min(b1, nbars)):
            act[b].add(c.track)
    return act


def section_starts(proj: Project, act=None) -> list[int]:
    """Bars where a section/phrase begins: most of the tracks playing there start a new clip."""
    act = act if act is not None else _active_matrix(proj)
    n, tpb = len(act), proj.ticks_per_bar
    starts = [0] * n
    for c in proj.clips:
        if not c.muted and c.pos % tpb == 0 and c.pos // tpb < n:
            starts[int(c.pos // tpb)] += 1
    return [b for b in range(n) if act[b] and starts[b] >= max(2, 0.5 * len(act[b]))]


def drop_strength(proj: Project, bar: int, act=None, drums=None) -> float:
    """How hard the beat drops at `bar`: drums coming (back) in, plus the overall lift."""
    act = act if act is not None else _active_matrix(proj)
    if drums is None:
        cls = classify(proj)
        drums = _active_matrix(proj, {c for c, k in cls.items() if k == "drums"})
    prev = [b for b in (bar - 1, bar - 2) if b >= 0]
    d_before = min((len(drums[b]) for b in prev), default=0)
    a_before = min((len(act[b]) for b in prev), default=0)
    return max(0, len(drums[bar]) - d_before) + 0.5 * max(0, len(act[bar]) - a_before)


def best_window(proj: Project, bars: int, channels: set[int] | None = None, after: int = 0,
                aligned: bool = True, drop: bool = False, within: tuple[int, int] | None = None) -> int:
    """Start bar of the `bars`-long window to show: phrase-aligned, busiest, and with `drop`,
    the one that starts on the hardest drop. within: (first bar, end bar) it has to fit in (it
    starts at the first bar when it can't)"""
    act = _active_matrix(proj, channels)
    n = len(act)
    if n == 0:
        return 0
    bars = min(bars, n)
    lo, hi = within if within else (0, n)
    lo, hi = max(0, min(lo, n - bars)), min(n, max(hi, lo + bars))
    full = act if channels is None else _active_matrix(proj)
    cands = section_starts(proj, full) if aligned else []
    cands = [b for b in cands if lo <= b and b + bars <= hi] or list(range(lo, hi - bars + 1)) or [lo]
    drums = None
    if drop:
        cls = classify(proj)
        drums = _active_matrix(proj, {c for c, k in cls.items() if k == "drums"})
    best, best_score = cands[0], -1e9
    for s in cands:
        score = sum(len(a) for a in act[s:s + bars])
        if drop:
            score += drop_strength(proj, s, full, drums) * bars
        if s < after:
            score -= 0.5          # prefer later windows when asked
        if score > best_score:
            best, best_score = s, score
    return best


def buildup(proj: Project, bar: int, lead: float = 2.5) -> set[int]:
    """channels building into `bar`: transition FX, risers, crashes and rolls whose clips start in
    the bars just before it"""
    tpb = proj.ticks_per_bar
    out: set[int] = set()
    for c in proj.clips:
        if c.muted or not (bar - lead <= c.pos / tpb < bar):
            continue
        chans = proj.clip_channels(c)
        names = [proj.clip_name(c)] + [proj.channels[ch].name for ch in chans if ch in proj.channels]
        if any(_has(BUILDUP_WORDS, n or "") for n in names):
            out |= set(chans)
    return out


def drum_window(proj: Project, bars: int, group: set[int],
                within: tuple[int, int] | None = None) -> tuple[int, set[int]]:
    """(start bar, build-up channels) for the drums scene: it ends on a drop the song builds into
    (risers, crashes, rolls), so the cut into the final beat lands like that drop; the busiest
    such window wins. Without any build-up it's just the busiest window. within: (first bar, end
    bar) of the song it comes from"""
    act = _active_matrix(proj, group)
    lo, hi = within if within else (0, len(act))
    best, best_score, best_fx = None, -1.0, set()
    first = lo + bars + (-(lo + bars)) % 4
    for b in range(first, min(hi, len(act)) + 1, 4):     # drops land on phrase boundaries
        fx = buildup(proj, b)
        if not fx:
            continue
        score = sum(len(a) for a in act[b - bars:b])
        if score > best_score:
            best, best_score, best_fx = b - bars, score, fx
    if best is None:
        return best_window(proj, bars, group, within=within), set()
    return best, best_fx


def guess_role(notes, ppq: int) -> str:
    """bass / chords / lead / pluck / arp from note statistics."""
    if not notes:
        return "melody"
    keys = [n.key for n in notes]
    avg = sum(keys) / len(keys)
    starts: dict[int, int] = {}
    for n in notes:
        starts[n.pos] = starts.get(n.pos, 0) + 1
    poly = sum(1 for v in starts.values() if v >= 3) / max(1, len(starts))
    avg_len = sum(n.length for n in notes) / len(notes) / ppq       # in beats
    if avg < 50:
        return "bass"
    if poly > 0.4:
        return "chords"
    if avg_len < 0.3:
        return "arp" if len(notes) > 48 else "pluck"
    return "lead"


def credit_in(name: str) -> str | None:
    m = re.search(r"@[A-Za-z0-9_.]+", name)
    return m.group(0).rstrip(".") if m else None


def _first_bar(proj: Project, pred) -> int | None:
    tpb = proj.ticks_per_bar
    for c in proj.clips:
        if pred(c):
            return int(c.pos // tpb)
    return None


def suggest_section(proj: Project, bars: int = 16) -> tuple[int, int]:
    """(first bar, end bar) of the part of the song with everything playing: the busiest stretch
    that starts on the hardest drop"""
    n = int(math.ceil(proj.song_bars))
    if n <= 0:
        return 0, 0
    bars = min(bars, n)
    s = best_window(proj, bars, drop=True)
    return s, min(n, s + bars)


def instrument_title(proj: Project, pat, mel: list[int], taken: list[str]) -> str:
    """a piano roll scene's title: the instrument's name, plus its pattern's or the role it plays"""
    ch = proj.channels[mel[0]]
    cname = re.sub(r"\s*#\d+$", "", ch.name).strip()
    pname = re.sub(r"\s*#\d+$", "", (pat.name or "")).strip()
    generic = (not pname or pname.lower() == cname.lower() or pname.lower().startswith("pattern")
               or pname.lower() == re.sub(r"\s*#\d+$", "", ch.name).lower())
    named_role = re.search(r"bass|lead|pluck|pad|chord|keys|bell|arp|vox|vocal|piano|guitar|flute|string|choir|808",
                           cname.lower())
    if generic and named_role:
        title = cname.lower()
    elif generic:
        role = guess_role([n for n in pat.notes if n.channel in mel], proj.ppq)
        title = f"{cname} {role}".lower()
    else:
        title = f"{cname} {pname}".lower()
    if title in taken:
        title = f"{title} {sum(t.startswith(title) for t in taken) + 1}"
    return title


TYPES = ("tutorial", "buildup", "showcase")


def make_plan(proj: Project, *, hook: str = "how to make beats like", credits: str = "",
              loop_credit: str = "", preview_bars: int = 8, element_bars: int = 4,
              drum_bars: int = 8, final_bars: int = 12, fps: int = 60, max_instruments: int = 4,
              max_loops: int = 2, stem_dir: str | None = None, gap: float = 0.4,
              section: tuple[int, int] | None = None, kind: str = "tutorial") -> dict:
    """section: (first bar, end bar), the part of the song the instruments, loops and drums are shown
    from (the drop, say); without one, each comes from where it first plays.
    kind: what sort of video ("type" in the plan):
      tutorial  the hook into the beat, then each instrument, loop and the drums on its own, then the
                whole beat (the default)
      buildup   the hook into the beat, then the instruments one on top of the other with no gaps
                (each scene "stack"s on the one before), building up to the whole beat
      showcase  the hook into the beat, then the playlist of the section, all of it playing"""
    kind = kind if kind in TYPES else "tutorial"
    cls = classify(proj)
    have, missing = available_channels(proj, stem_dir)
    tpb = proj.ticks_per_bar
    n_bars = max(1, int(math.ceil(proj.song_bars)))
    if section is not None:
        lo = max(0, min(int(section[0]), n_bars - 1))
        section = (lo, max(lo + 1, min(int(section[1]), n_bars)))

    def inside(c) -> bool:
        return section is None or (c.pos < section[1] * tpb and c.pos + c.length > section[0] * tpb)

    def first_tick(c) -> int:                   # where the clip starts playing, in the section
        return c.pos if section is None else max(c.pos, section[0] * tpb)

    used: dict[int, int] = {}           # channel -> first tick used (in the section)
    for c in sorted((c for c in proj.clips if not c.muted and inside(c)), key=first_tick):
        for ch in proj.clip_channels(c):
            used.setdefault(ch, first_tick(c))
    anywhere = {ch for c in proj.clips if not c.muted for ch in proj.clip_channels(c)}

    scenes = []
    # 1) hook + preview -------------------------------------------------
    pstart = best_window(proj, preview_bars)
    scenes.append({
        "kind": "playlist", "title": "beat preview", "subtitle": credits,
        "start_bar": pstart, "bars": preview_bars, "audio": "mix",
        "flower": True, "visualizer": True, "tracks": "all",
        "intro_text": hook, "intro_voice": find_voice(hook),
        # the beat fades in for 2 beats after the voice and hits full exactly on the drop
        "pre_roll": round(2 * 60 / proj.tempo, 3), "enter": "drop",
        "style": "cam", "shot_bars": 2,     # filmed by a camera: a new angle every 2 bars
        "playhead": 0.03,                   # the playhead at the very left, the music coming at it
        "title_gap": 64,                    # room between the title and the playlist
    })

    # the song's own drop FX (stadium risers, crashes, impacts) land on the preview's drop too
    fx_words = r"transition|riser|crash|impact|sweep|uplift|whoosh|downlift"
    for b in range(4, int(proj.song_bars) + 1, 4):
        hits = sorted(c for c in buildup(proj, b) if c in proj.channels and _has(fx_words, proj.channels[c].name))
        if hits:
            scenes[0]["drop_fx"], scenes[0]["drop_fx_bar"] = hits, b
            break

    # 2) loops: original (unused long audio) then the flipped one ---------------
    loops_used = [i for i in sorted(used, key=lambda k: used[k]) if cls.get(i) == "loop" and i in have][:max_loops]
    loops_unused = [ch.index for ch in proj.channels.values()
                    if cls.get(ch.index) == "loop" and ch.index not in anywhere and ch.sample_path and ch.index in have]
    if loops_used and loops_unused:
        orig = proj.channels[loops_unused[0]]
        scenes.append({
            "kind": "waveform", "title": "original loop" + (f" by {loop_credit}" if loop_credit else ""),
            "subtitle": "", "channel": orig.index, "label": orig.name,
            "sample_offset": 0.0, "bars": element_bars, "audio": "sample",
        })
    for i, li in enumerate(loops_used):
        ch = proj.channels[li]
        first = int(used[li] // proj.ticks_per_bar)
        if loops_unused and i == 0:
            title = "flipped and processed"
        elif credit_in(ch.name):
            title = f"loop by {credit_in(ch.name)}"
        else:
            title = "the loop" if i == 0 else "second loop"
        scenes.append({
            "kind": "waveform", "title": title, "subtitle": "", "channel": li, "label": ch.name,
            "start_bar": first, "bars": element_bars, "audio": [li],
        })

    # 3) melodic instruments: piano roll per pattern (from a chosen section: every instrument in it,
    # the ones past max_instruments left out of the video until you turn them on) ----------------
    seen_channels: set[int] = set()
    n_inst = 0
    cap = 16 if section else max_instruments
    for c in sorted((c for c in proj.clips if inside(c)), key=first_tick) if section else proj.clips:
        if c.kind != "pattern" or c.muted or n_inst >= cap:
            continue
        pat = proj.patterns.get(c.ref)
        if not pat or not pat.notes:
            continue
        mel = [ch for ch in pat.channels() if cls.get(ch) == "melodic" and ch not in seen_channels and ch in have]
        if not mel:
            continue
        seen_channels.update(mel)
        n_inst += 1
        title = instrument_title(proj, pat, mel, [s["title"] for s in scenes])
        scenes.append({
            "kind": "pianoroll", "title": title, "subtitle": "", "pattern": pat.id,
            "channels": mel, "start_bar": int(first_tick(c) // tpb),
            "bars": element_bars, "audio": mel,
        })
        if n_inst > max_instruments:
            scenes[-1]["skip"] = True

    # 4) drums (+ atmos) ------------------------------------------------------
    drums = {i for i in used if cls.get(i) == "drums" and i in have}
    fx = {i for i in used if cls.get(i) == "fx" and i in have}
    if drums:
        group = drums | fx
        dstart, build = drum_window(proj, drum_bars, group, within=section)
        build = {c for c in build if c in have}
        group |= build
        tracks = sorted({c.track for c in proj.clips if proj.clip_channels(c) & group})
        title = "hard hitting drums" + ("\n+ atmospheric sounds" if fx else "")
        scenes.append({
            "kind": "playlist", "title": title, "subtitle": "",
            "start_bar": dstart, "bars": drum_bars,
            "audio": sorted(group), "tracks": tracks, "visualizer": False, "flower": False,
            # the song's own build-up (risers, crashes, rolls) ends this scene, and their tails ring
            # on over the start of the final beat, so the cut lands like the drop
            "ring_out": sorted(build),
        })

    # 5) final ------------------------------------------------------------------
    fbars = min(final_bars, max(4, int(proj.song_bars)))
    fstart = best_window(proj, fbars, drop=True)
    scenes.append({
        "kind": "playlist", "title": "final beat!", "subtitle": credits,
        "start_bar": fstart, "bars": fbars, "audio": "mix", "flower": False,
        "visualizer": True, "tracks": "all", "fade_out": 2.5, "enter": "drop",
        # straight out of the drums: no gap, no dip, the drums keep playing and the rest comes in
        "seamless": True,
    })

    if kind == "buildup":
        scenes = [scenes[0]] + layers(proj, cls, have, section, element_bars, max_instruments) + [scenes[-1]]
        scenes[-1].update(title="full beat!", start_bar=scenes[-2]["start_bar"] if len(scenes) > 2 else fstart)
        if len(scenes) == 2:                               # (nothing to build up: the beat after the preview)
            scenes[-1].pop("seamless", None)
    elif kind == "showcase":
        scenes = [showcase(proj, scenes[0], section, credits)]

    out = {
        "project": proj.path, "fps": fps, "width": 1080, "height": 1920, "type": kind,
        "gap": gap, "fade": 0.3, "fade_in": 0.05,
        "missing_samples": missing,
        "scenes": scenes,
    }
    if section is not None:
        out["section"] = list(section)
    return out


TIMED = ("aims", "reactions", "overlays")   # what a scene times in beats from its start ("at")


def carry(old: list[dict], was, plan: dict, before: list[dict] | None = None) -> list[dict]:
    """plan's scenes, planned again from another part of the song (its "section"), with what you made
    kept. `old`: your scenes, from the part `was`; `before`: what was planned for that part, to tell
    the bars you set from the ones it planned. A scene that's planned again (the same instrument or
    loop, or the playlist in the same place) is yours as you left it: bars it planned are planned again
    (the whole part becomes the new part), bars you set stay if they're still in the part, else move to
    where the plan has it; what's timed in it (moves, reactions, overlays) stays on the same music, if
    any of it's still in. A scene that isn't planned again stays where you had it, left out of the video
    if its bars were in the old part and aren't in the new one (not thrown away). One that's new (an
    instrument only in the new part) comes in where the plan has it."""
    new = plan.get("scenes") or []
    now = plan.get("section")
    if not old or not now:
        return new
    match = _match(old, new)                               # new scene -> the old one it is
    planned = {i: before[k] for k, i in _match(old, before).items()} if before else {}
    mine = {i: j for j, i in match.items()}
    out: list[tuple[str, int, dict]] = []
    for i, o in enumerate(old):
        if i in mine:
            out.append(("old", i, _carried(o, new[mine[i]], planned.get(i), was, now)))
        else:
            w = _window(o)
            gone = w is not None and was is not None and _inside(w, was) and not _inside(w, now)
            out.append(("old", i, {**o, "skip": True} if gone else dict(o)))
    after = -1                                             # where the last of the plan's scenes went
    for j, n in enumerate(new):
        if j in match:
            after = next(k for k, e in enumerate(out) if e[0] == "old" and e[1] == match[j])
        else:
            after += 1
            out.insert(after, ("new", j, n))
    return [e[2] for e in out]


def _match(old: list[dict], new: list[dict]) -> dict[int, int]:
    """which of `old` each of `new` is (new index -> old index): the same instrument or loop; the
    playlists the first, the last, then the rest in order"""
    match: dict[int, int] = {}
    taken: set[int] = set()

    def pair(j: int, i: int) -> None:
        match[j] = i
        taken.add(i)

    for j, n in enumerate(new):
        if n.get("kind") != "playlist":
            i = next((i for i, o in enumerate(old) if i not in taken and _same(o, n)), None)
            if i is not None:
                pair(j, i)
    op = [i for i, o in enumerate(old) if o.get("kind") == "playlist"]
    np_ = [j for j, n in enumerate(new) if n.get("kind") == "playlist"]
    if op and np_:
        pair(np_[0], op[0])
        if len(op) > 1 and len(np_) > 1:
            pair(np_[-1], op[-1])
            for j in np_[1:-1]:
                listy = isinstance(new[j].get("audio"), list)
                i = next((i for i in op[1:-1] if i not in taken and isinstance(old[i].get("audio"), list) == listy), None)
                if i is not None:
                    pair(j, i)
    return match


def _same(a: dict, b: dict) -> bool:
    """the same instrument or loop's scene (playlists go by their place)"""
    if a.get("kind") != b.get("kind"):
        return False
    if a.get("kind") == "pianoroll":
        return a.get("pattern") == b.get("pattern") and bool(set(a.get("channels") or []) & set(b.get("channels") or []))
    if a.get("kind") == "waveform":
        return a.get("channel") == b.get("channel") and (a.get("audio") == "sample") == (b.get("audio") == "sample")
    return False


def _window(s: dict):
    if not isinstance(s.get("start_bar"), (int, float)) or not isinstance(s.get("bars"), (int, float)):
        return None
    return float(s["start_bar"]), float(s["start_bar"]) + float(s["bars"])


def _inside(w, part) -> bool:
    return w[0] >= part[0] - 1e-6 and w[1] <= part[1] + 1e-6


def _carried(o: dict, n: dict, b: dict | None, was, now) -> dict:
    s = dict(o)
    w, nw = _window(o), _window(n)
    if w is None or nw is None:
        return s
    lo, hi = float(now[0]), float(now[1])
    bw = _window(b) if b is not None else None
    if bw is not None and abs(w[0] - bw[0]) < 1e-6 and abs(w[1] - bw[1]) < 1e-6:
        start, bars = nw[0], nw[1] - nw[0]                 # the bars it planned: planned again
    elif bw is None and was is not None and abs(w[0] - was[0]) < 1e-6 and abs(w[1] - was[1]) < 1e-6:
        start, bars = lo, hi - lo                          # (not knowing) it was the part: the new one
    elif _inside(w, now) or (was is not None and not _inside(w, was)):
        return s                                           # still in it, or never was about it
    else:                                                  # gone out of it: where the plan has it
        bars = min(w[1] - w[0], hi - lo)
        start = max(lo, min(float(n.get("start_bar", lo)), hi - bars))
    if abs(start - w[0]) < 1e-6 and abs(start + bars - w[1]) < 1e-6:
        return s
    d = (w[0] - start) * 4                                 # beats the music moves by, in the scene
    s["start_bar"], s["bars"] = int(round(start)), max(1, int(round(bars)))
    if d and w[0] < start + bars and start < w[1]:         # (on the same music, if any of it's still in)
        for key in TIMED:
            if isinstance(s.get(key), list):
                s[key] = [{**x, "at": round(float(x["at"]) + d, 4)}
                          if isinstance(x, dict) and isinstance(x.get("at"), (int, float)) else x for x in s[key]]
    return s


def layers(proj: Project, cls: dict[int, str], have: set[int], section: tuple[int, int] | None,
           bars: int, max_instruments: int) -> list[dict]:
    """The build-up: the same bars over and over, a sound more each time (the loops, the instruments,
    then the drums), with no gaps. Each scene shows its new sound and stacks on the one before (its
    sounds play over everything that one plays). The instruments past max_instruments come left out."""
    tpb = proj.ticks_per_bar
    n = max(1, int(math.ceil(proj.song_bars)))
    within = section or (0, n)
    live = [c for c in proj.clips if not c.muted]
    mine = {ch for c in live for ch in proj.clip_channels(c)
            if ch in have and cls.get(ch) in ("loop", "melodic", "drums", "fx")}
    start = best_window(proj, bars, mine or None, within=within)
    a, b = start * tpb, (start + bars) * tpb
    here = sorted((c for c in live if c.pos < b and c.pos + c.length > a), key=lambda c: (max(c.pos, a), c.track))
    out: list[dict] = []
    seen: set[int] = set()
    n_inst = 0

    def add(scene: dict) -> None:
        if out:
            scene.update(stack=True, seamless=True)
            scene["title"] = "+ " + scene["title"]
        out.append(scene)

    for c in here:                                         # the loops first: what the beat is built on
        for li in sorted(proj.clip_channels(c)):
            if cls.get(li) == "loop" and li in have and li not in seen:
                seen.add(li)
                ch = proj.channels[li]
                add({"kind": "waveform", "title": f"loop by {credit_in(ch.name)}" if credit_in(ch.name) else
                     "the loop" if not out else "another loop", "subtitle": "", "channel": li, "label": ch.name,
                     "start_bar": start, "bars": bars, "audio": [li]})
    for c in here:                                         # then each instrument as it comes in
        pat = proj.patterns.get(c.ref) if c.kind == "pattern" else None
        if not pat or not pat.notes:
            continue
        mel = [ch for ch in pat.channels() if cls.get(ch) == "melodic" and ch not in seen and ch in have]
        if not mel:
            continue
        seen.update(mel)
        n_inst += 1
        add({"kind": "pianoroll", "title": instrument_title(proj, pat, mel, [s["title"].lstrip("+ ") for s in out]),
             "subtitle": "", "pattern": pat.id, "channels": mel, "start_bar": start, "bars": bars, "audio": mel})
        if n_inst > max_instruments:
            out[-1]["skip"] = True
    group = {ch for c in here for ch in proj.clip_channels(c)
             if ch in have and ch not in seen and cls.get(ch) in ("drums", "fx")}
    if group:                                              # the drums (and atmos) last: the beat drops
        fx = any(cls.get(ch) == "fx" for ch in group)
        tracks = sorted({c.track for c in here if proj.clip_channels(c) & group})
        add({"kind": "playlist", "title": "hard hitting drums" + ("\n+ atmospheric sounds" if fx else ""),
             "subtitle": "", "start_bar": start, "bars": bars, "audio": sorted(group), "tracks": tracks,
             "visualizer": False, "flower": False})
    return out


def showcase(proj: Project, preview: dict, section: tuple[int, int] | None, credits: str) -> dict:
    """the beat showcase: the hook into the playlist of the section (else the busiest 16 bars), the
    whole beat playing"""
    lo, hi = section or suggest_section(proj)
    name = re.sub(r"[_]+", " ", proj.name or "").strip().lower()
    keep = {k: v for k, v in preview.items() if k in ("intro_text", "intro_voice", "pre_roll", "drop_fx", "drop_fx_bar")}
    return {"kind": "playlist", "title": name or "the beat", "subtitle": credits, "start_bar": lo,
            "bars": max(1, hi - lo), "audio": "mix", "tracks": "all", "flower": True, "visualizer": True,
            "enter": "drop", "fade_out": 2.5, **keep}


def stacked_audio(scenes: list[dict], i: int):
    """what scene i plays: its own sounds, plus (with "stack") everything the scene before it plays.
    scenes: the ones in the video (left-out ones aren't), in order"""
    own = scenes[i].get("audio", "mix")
    if not scenes[i].get("stack") or i == 0 or not isinstance(own, list):
        return own
    under = stacked_audio(scenes, i - 1)
    if under == "mix":
        return "mix"
    if not isinstance(under, list):                        # (an original loop's own file: nothing to add)
        return own
    return sorted({int(c) for c in own} | {int(c) for c in under})


def save(plan: dict, path: str) -> None:
    with open(path, "w") as f:
        json.dump(plan, f, indent=2)


def load(path: str) -> dict:
    with open(path) as f:
        return json.load(f)
