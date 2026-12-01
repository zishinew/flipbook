"""Minimal FL Studio .flp reader (tested on FL Studio 2026 / 26.1.x projects).

Only reads what the tutorial renderer needs: tempo, channels, patterns + notes,
playlist arrangement, mixer routing.
"""
from __future__ import annotations

import math
import os
import struct
from dataclasses import dataclass, field

# Event ids (byte 0-63, word 64-127, dword 128-191, var-length 192-255)
EV_CH_TYPE = 21
EV_CH_NEW = 64
EV_PAT_NEW = 65
EV_TEMPO_COARSE = 66
EV_ARR_NEW = 99
EV_CH_ROUTE = 104          # mixer insert the channel is routed to
EV_PAT_COLOR = 150
EV_TEMPO = 156             # bpm * 1000
EV_CH_NAME_DEFAULT = 192
EV_PAT_NAME = 193
EV_TITLE = 194
EV_ARTISTS = 207
EV_SAMPLE_PATH = 196
EV_VERSION = 199
EV_PLUGIN_INTERNAL = 201
EV_PLUGIN_NAME = 203
EV_INSERT_NAME = 204
EV_CH_PARAMS = 215
EV_CH_LEVELS = 219
EV_NOTES = 224
EV_PLAYLIST = 233
EV_INSERT_FLAGS = 236
EV_TRACK_DATA = 238
EV_TRACK_NAME = 239
EV_ARR_NAME = 241

PATTERN_BASE = 20480
MAX_TRACKS = 500

# FL 2024+ writes event 172 with a 3-byte payload, which breaks the classic
# size-by-id rule. We try the known quirks first and fall back to plain rules.
_QUIRKS = ({172: 3}, {})


@dataclass
class Note:
    pos: int        # ticks from pattern start
    length: int     # ticks (0 = step-sequencer note)
    key: int        # 60 == C5 in FL
    vel: int
    channel: int
    pan: int = 64
    fine: int = 120


@dataclass
class Channel:
    index: int
    name: str = ""
    kind: str = "sampler"          # sampler | plugin | audio_clip | layer | automation
    plugin: str = ""               # internal plugin (e.g. "Fruity Wrapper" for VST)
    sample_path: str = ""
    insert: int = 0
    root_note: int = 60
    volume: float = 1.0            # relative to FL's default 78%
    pan: float = 0.0
    raw_type: int = 0
    stretch_beats: float = 0.0     # FL time-stretch target: whole sample spans this many beats
    stretch_cents: int = 0         # pitch knob in the time-stretch section
    stretch_mode: int = 0          # 0 = resample (speed+pitch), others = pitch-preserving stretch


@dataclass
class Pattern:
    id: int
    name: str = ""
    notes: list[Note] = field(default_factory=list)
    color: int | None = None

    def channels(self) -> set[int]:
        return {n.channel for n in self.notes}

    def length_ticks(self) -> int:
        return max((n.pos + max(n.length, 1) for n in self.notes), default=0)


@dataclass
class Clip:
    pos: int                 # ticks
    length: int              # ticks
    track: int               # 0-based playlist track
    kind: str                # "pattern" | "channel"
    ref: int                 # pattern id or channel index
    start_off: float = math.nan   # pattern: ticks, audio: ms (-1 / nan == none)
    end_off: float = math.nan
    muted: bool = False


@dataclass
class Project:
    path: str
    version: str = ""
    ppq: int = 96
    tempo: float = 140.0
    title: str = ""
    artists: str = ""
    channels: dict[int, Channel] = field(default_factory=dict)
    patterns: dict[int, Pattern] = field(default_factory=dict)
    clips: list[Clip] = field(default_factory=list)
    track_names: dict[int, str] = field(default_factory=dict)
    insert_names: dict[int, str] = field(default_factory=dict)

    # ---- timing helpers -------------------------------------------------
    @property
    def ticks_per_bar(self) -> int:
        return self.ppq * 4

    def ticks_to_sec(self, ticks: float) -> float:
        return ticks / self.ppq * 60.0 / self.tempo

    def bars_to_sec(self, bars: float) -> float:
        return self.ticks_to_sec(bars * self.ticks_per_bar)

    @property
    def song_ticks(self) -> int:
        return max((c.pos + c.length for c in self.clips), default=0)

    @property
    def song_bars(self) -> float:
        return self.song_ticks / self.ticks_per_bar

    @property
    def name(self) -> str:
        return os.path.splitext(os.path.basename(self.path))[0]

    def clip_name(self, clip: Clip) -> str:
        if clip.kind == "pattern":
            p = self.patterns.get(clip.ref)
            return (p.name if p and p.name else f"Pattern {clip.ref}")
        ch = self.channels.get(clip.ref)
        return ch.name if ch else f"Channel {clip.ref}"

    def clip_channels(self, clip: Clip) -> set[int]:
        if clip.kind == "pattern":
            p = self.patterns.get(clip.ref)
            return p.channels() if p else set()
        return {clip.ref}

    def used_tracks(self) -> list[int]:
        return sorted({c.track for c in self.clips})


# --------------------------------------------------------------------------
def _read_events(data: bytes, start: int, end: int, quirks: dict[int, int]):
    p = start
    out = []
    while p < end:
        i = data[p]
        p += 1
        if i in quirks:
            n = quirks[i]
            v = data[p:p + n]
            p += n
        elif i < 64:
            v = data[p]
            p += 1
        elif i < 128:
            v = struct.unpack_from("<H", data, p)[0]
            p += 2
        elif i < 192:
            v = struct.unpack_from("<I", data, p)[0]
            p += 4
        else:
            n = 0
            s = 0
            while True:
                b = data[p]
                p += 1
                n |= (b & 0x7F) << s
                s += 7
                if not b & 0x80:
                    break
            v = data[p:p + n]
            p += n
        out.append((i, v))
    return out, p


def _text(v: bytes) -> str:
    if not v:
        return ""
    # FL >= 11.5 stores UTF-16LE; version string is ASCII.
    if len(v) >= 2 and len(v) % 2 == 0 and v[1:2] == b"\x00":
        try:
            return v.decode("utf-16-le").rstrip("\x00")
        except UnicodeDecodeError:
            pass
    return v.decode("latin-1").rstrip("\x00")


def _expand_path(p: str) -> str:
    if not p:
        return p
    p = p.replace("\\", "/")
    for token, base in (
        ("%FLStudioFactoryData%", "/Applications/FL Studio 2026.app/Contents/Resources/FL/"),
        ("%FLStudioUserData%", os.path.expanduser("~/Documents/Image-Line/FL Studio/")),
    ):
        p = p.replace(token, base)
    return p


def _parse_playlist(v: bytes) -> list[Clip]:
    size = None
    for sz in (88, 60, 32, 64, 96, 120):
        if len(v) % sz:
            continue
        ok = all(struct.unpack_from("<H", v, k + 4)[0] == PATTERN_BASE for k in range(0, len(v), sz))
        if ok:
            size = sz
            break
    if size is None:
        return []
    clips = []
    for k in range(0, len(v), size):
        pos, base, idx, length, rv, _grp = struct.unpack_from("<IHHIHH", v, k)
        flags = struct.unpack_from("<H", v, k + 18)[0]
        so, eo = struct.unpack_from("<ff", v, k + 24)
        if idx > base:
            kind, ref = "pattern", idx - base
        else:
            kind, ref = "channel", idx
        clips.append(Clip(pos=pos, length=length, track=MAX_TRACKS - 1 - rv, kind=kind, ref=ref,
                          start_off=so, end_off=eo, muted=bool(flags & 0x2000)))
    return clips


def load(path: str) -> Project:
    data = open(path, "rb").read()
    if data[:4] != b"FLhd":
        raise ValueError(f"{path} is not an FL Studio project")
    hl = struct.unpack_from("<I", data, 4)[0]
    _fmt, _nch, ppq = struct.unpack_from("<hHH", data, 8)
    p = 8 + hl
    if data[p:p + 4] != b"FLdt":
        raise ValueError("missing FLdt chunk")
    dlen = struct.unpack_from("<I", data, p + 4)[0]
    start, end = p + 8, p + 8 + dlen

    events = None
    for q in _QUIRKS:
        try:
            ev, stop = _read_events(data, start, end, q)
        except (IndexError, struct.error):
            continue
        if stop == end and any(i == EV_TEMPO for i, _ in ev):
            events = ev
            break
        if events is None and stop == end:
            events = ev
    if events is None:
        raise ValueError("could not decode project events (unsupported FL version?)")

    proj = Project(path=os.path.abspath(path), ppq=ppq or 96)
    cur_ch: Channel | None = None
    cur_pat: int | None = None
    cur_track: int | None = None
    in_arrangement = False
    arrangement_count = 0
    insert_idx = -1
    seen_channels_block = False
    tempo_coarse = None
    has_fine_tempo = any(i == EV_TEMPO for i, _ in events)

    for i, v in events:
        if i == EV_VERSION:
            proj.version = _text(v)
        elif i == EV_TEMPO:
            proj.tempo = v / 1000.0
        elif i == EV_TEMPO_COARSE and v and not seen_channels_block:
            tempo_coarse = float(v)
        elif i == EV_TITLE:
            proj.title = _text(v)
        elif i == EV_ARTISTS:
            proj.artists = _text(v)
        elif i == EV_PAT_NEW:
            cur_pat = v
            cur_ch = None
            proj.patterns.setdefault(v, Pattern(id=v))
        elif i == EV_NOTES and cur_pat is not None:
            pat = proj.patterns[cur_pat]
            for k in range(0, len(v) - 23, 24):
                (pos, _fl, rack, length, key, _grp, fine, _u, _rel, _mch, pan, vel, _mx, _my) = \
                    struct.unpack_from("<IHHIHHBBBBBBBB", v, k)
                pat.notes.append(Note(pos=pos, length=length, key=key, vel=vel, channel=rack, pan=pan, fine=fine))
        elif i == EV_PAT_NAME and cur_pat is not None:
            proj.patterns[cur_pat].name = _text(v)
        elif i == EV_PAT_COLOR and cur_pat is not None:
            proj.patterns[cur_pat].color = v
        elif i == EV_CH_NEW and not in_arrangement:
            # Early "64" events belong to automation/remote blocks before the
            # channel rack; real channels are followed by a type event.
            cur_ch = Channel(index=v)
            cur_pat = None
        elif i == EV_CH_TYPE and cur_ch is not None:
            seen_channels_block = True
            cur_ch.raw_type = v
            proj.channels[cur_ch.index] = cur_ch
        elif cur_ch is not None and cur_ch.index in proj.channels and proj.channels[cur_ch.index] is cur_ch:
            if i == EV_PLUGIN_INTERNAL:
                cur_ch.plugin = _text(v)
            elif i == EV_PLUGIN_NAME:
                cur_ch.name = _text(v)
            elif i == EV_CH_NAME_DEFAULT and not cur_ch.name:
                cur_ch.name = _text(v)
            elif i == EV_SAMPLE_PATH:
                cur_ch.sample_path = _expand_path(_text(v))
            elif i == EV_CH_ROUTE:
                cur_ch.insert = v
            elif i == EV_CH_LEVELS and len(v) >= 8:
                pan, vol = struct.unpack_from("<II", v, 0)
                cur_ch.pan = max(-1.0, min(1.0, pan / 6400.0 - 1.0))
                cur_ch.volume = max(0.0, vol / 10000.0)
            elif i == EV_CH_PARAMS and len(v) >= 20:
                root = struct.unpack_from("<I", v, 16)[0]
                if 0 <= root <= 131:
                    cur_ch.root_note = root
                if len(v) >= 112:
                    # +96 float: stretch length in 1/192 beats, +100 pitch in cents, +108 mode
                    t = struct.unpack_from("<f", v, 96)[0]
                    cents, mode = struct.unpack_from("<i", v, 100)[0], struct.unpack_from("<i", v, 108)[0]
                    if t == t and 0 < t < 1e7:
                        cur_ch.stretch_beats = t / 192.0
                    if -4800 <= cents <= 4800:
                        cur_ch.stretch_cents = cents
                    cur_ch.stretch_mode = mode

        if i == EV_ARR_NEW:
            in_arrangement = True
            arrangement_count += 1
            cur_ch = None
        elif i == EV_PLAYLIST and arrangement_count <= 1:
            proj.clips.extend(_parse_playlist(v))
        elif i == EV_TRACK_DATA and len(v) >= 4:
            cur_track = struct.unpack_from("<I", v, 0)[0] - 1
        elif i == EV_TRACK_NAME and cur_track is not None and arrangement_count <= 1:
            name = _text(v)
            if name:
                proj.track_names[cur_track] = name
        elif i == EV_INSERT_FLAGS:
            insert_idx += 1
        elif i == EV_INSERT_NAME and insert_idx >= 0:
            proj.insert_names[insert_idx] = _text(v)

    if not has_fine_tempo and tempo_coarse:
        proj.tempo = tempo_coarse

    for ch in proj.channels.values():
        t = ch.raw_type
        if t == 4 or (ch.sample_path and t not in (0, 2, 3, 5)):
            ch.kind = "audio_clip"
        elif t == 2:
            ch.kind = "plugin"
        elif t == 3:
            ch.kind = "layer"
        elif t == 5:
            ch.kind = "automation"
        else:
            ch.kind = "sampler"
        if not ch.name:
            ch.name = os.path.splitext(os.path.basename(ch.sample_path))[0] if ch.sample_path else f"Channel {ch.index + 1}"

    proj.clips.sort(key=lambda c: (c.pos, c.track))
    return proj


def describe(proj: Project) -> str:
    lines = [f"{proj.name}  |  FL {proj.version}  |  {proj.tempo:g} BPM  |  {proj.song_bars:.1f} bars "
             f"({proj.ticks_to_sec(proj.song_ticks):.1f}s)"]
    lines.append("channels:")
    used = set()
    for c in proj.clips:
        used |= proj.clip_channels(c)
    for ch in sorted(proj.channels.values(), key=lambda c: c.index):
        flag = "*" if ch.index in used else " "
        extra = f" -> insert {ch.insert}" if ch.insert else ""
        src = f"  [{os.path.basename(ch.sample_path)}]" if ch.sample_path else ""
        lines.append(f" {flag}{ch.index:3d} {ch.kind:10s} {ch.name}{extra}{src}")
    lines.append("patterns:")
    for p in sorted(proj.patterns.values(), key=lambda p: p.id):
        chs = ",".join(str(c) for c in sorted(p.channels()))
        lines.append(f"  {p.id:3d} {p.name!r:32s} notes={len(p.notes):4d} channels=[{chs}]")
    lines.append(f"playlist: {len(proj.clips)} clips on tracks {proj.used_tracks()}")
    return "\n".join(lines)
