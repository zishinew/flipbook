"use client";
/* One scene: its title, part of the song, and four tabs, each named for what you're thinking about:
   how it looks, what you hear, how it starts and ends, and what's added on top (as the Mac app's
   SceneEditor.swift). Every change goes through `settle`, so a piano roll follows its sounds. */
import { useState } from "react";
import type { Dict, Info } from "@/lib/web-render";
import { COLOUR, SIZE, channelName, coloursOf, flag, ints, num, scenePatterns, set, storePatterns, str } from "@/lib/plan";
import { ChannelPicker, SongMap, TrackPicker } from "./Pickers";
import { Check, Field, Folded, Menu, NumberInput, Section, Segments, Select, Slider, Tabs, TextInput, textButton, useStored } from "./ui";
import { TimeMap, barSpot } from "./TimeMap";
import { PartColour, SizeSlider, videoColour } from "./SettingsEditor";

export type SceneTab = "picture" | "sound" | "transition" | "extras";

export function SceneEditor({
  d,
  n,
  first,
  info,
  top,
  playing,
  tab,
  onTab,
  onChange,
  onPlay,
  onListen,
  onDuplicate,
  onDelete,
  visualizers,
  extras,
  playhead,
  reveal,
}: {
  d: Dict;
  n: number;
  first: boolean;
  info: Info;
  top: Dict;
  /** what it plays, with what it stacks on (plan.playingAudio) */
  playing?: unknown;
  tab: SceneTab;
  onTab: (t: SceneTab) => void;
  onChange: (d: Dict) => void;
  onPlay: () => void;
  onListen: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** its visualizers (the ones laid over it, after the waveform box under the playlist) */
  visualizers: React.ReactNode;
  /** its reactions and overlays */
  extras: React.ReactNode;
  /** what's on the preview of this scene, in seconds */
  playhead?: () => number | null;
  /** the preview goes to `settle` s after `start` (seconds into the scene), if it's outside start..end */
  reveal?: (start: number, end: number, settle: number) => void;
}) {
  const kind = str(d, "kind", "playlist");
  const setKey = (k: string, v: unknown) => onChange(set(d, k, v));
  const count =
    (Array.isArray(d.reactions) ? d.reactions.length : 0) +
    (Array.isArray(d.overlays) ? d.overlays.length : 0) +
    (kind === "playlist" && flag(d, "visualizer") ? 1 : 0) +
    (kind === "playlist" && flag(d, "flower") ? 1 : 0);

  return (
    <div className="flex flex-col gap-9">
      <div>
        <div className="flex items-center gap-4">
          <span className={`text-[11px] font-semibold tracking-[0.12em] uppercase ${n ? "text-pink" : "text-muted"}`}>{n ? `Scene ${n}` : "Left out"}</span>
          <span className="flex-1" />
          <Check checked={!d.skip} onChange={(on) => setKey("skip", on ? undefined : true)}>
            In the video
          </Check>
          <Menu
            label="More for this scene"
            items={[
              ["Play in preview", onPlay, !n],
              ["Listen from here", onListen, !n],
              null,
              ["Duplicate", onDuplicate],
              null,
              ["Delete scene", onDelete],
            ]}
          />
        </div>
        <textarea
          className="mt-3 w-full resize-none bg-transparent text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink outline-none placeholder:text-faint"
          rows={Math.min(3, str(d, "title").split("\n").length)}
          value={str(d, "title")}
          placeholder="Title"
          onChange={(e) => setKey("title", e.target.value)}
        />
        <input
          className="mt-1 w-full bg-transparent text-[16px] text-muted outline-none placeholder:text-faint"
          value={str(d, "subtitle")}
          placeholder="Subtitle or credit, e.g. @yourname"
          onChange={(e) => setKey("subtitle", e.target.value)}
        />
      </div>

      <SongSection d={d} info={info} onChange={onChange} />

      <div className="flex flex-col gap-7">
        <Tabs<SceneTab>
          value={tab}
          onChange={onTab}
          tabs={[
            ["picture", "Picture"],
            ["sound", "Sound"],
            ["transition", "In & out"],
            ["extras", count ? `Extras  ${count}` : "Extras"],
          ]}
        />
        <div key={tab} className="tab-in flex flex-col gap-6">
          {tab === "picture" && <PictureSection d={d} info={info} kind={kind} top={top} onChange={onChange} preview={{ playhead, reveal }} />}
          {tab === "sound" && <SoundSection d={d} info={info} kind={kind} top={top} playing={playing} canStack={n > 1} onChange={onChange} />}
          {tab === "transition" && <TransitionSection d={d} info={info} first={first} top={top} onChange={onChange} />}
          {tab === "extras" && (
            <div className="flex flex-col gap-10">
              <Section title="Visualizers">
                {kind === "playlist" && (
                  <Field label="Waveform box" help="Under the playlist, dropping in with it.">
                    <div className="flex h-10 items-center">
                      <Check checked={flag(d, "visualizer")} onChange={(v) => onChange(set(d, "visualizer", v || undefined))}>
                        On
                      </Check>
                    </div>
                  </Field>
                )}
                {kind === "playlist" && flag(d, "visualizer") && str(d, "style") !== "3d" && (
                  <>
                    <Field label="Box size">
                      <SizeSlider d={d} part={SIZE.box} def={num(top, SIZE.box.key, 1)} onChange={onChange} />
                    </Field>
                    <Field label="Box colour">
                      <PartColour d={d} part="box" fallback={videoColour(top, "box")} onChange={onChange} />
                    </Field>
                  </>
                )}
                {visualizers}
              </Section>
              {kind === "playlist" && (
                <Section title="Decorations">
                  <Field label="Sakura flower" help="A flower spinning next to the title.">
                    <div className="flex h-10 items-center">
                      <Check checked={flag(d, "flower")} onChange={(v) => onChange(set(d, "flower", v || undefined))}>
                        On
                      </Check>
                    </div>
                  </Field>
                  {flag(d, "flower") && (
                    <Field label="Sakura colour">
                      <PartColour d={d} part="flower" fallback={videoColour(top, "flower")} onChange={onChange} />
                    </Field>
                  )}
                </Section>
              )}
              {extras}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ part of the song
function SongSection({ d, info, onChange }: { d: Dict; info: Info; onChange: (d: Dict) => void }) {
  const sample = d.audio === "sample";
  const song = Math.max(1, Math.ceil(info.song_bars));
  const lit = (() => {
    let heard: Set<number>;
    if (d.audio === "mix" || d.audio === undefined) heard = new Set(info.channels.map((c) => c.index));
    else if (sample) heard = new Set([num(d, "channel", -1)]);
    else heard = new Set(ints(d, "audio") ?? []);
    return new Set(info.tracks.filter((t) => t.channels.some((c) => heard.has(c))).map((t) => t.index));
  })();
  const bars = num(d, "bars", 4);
  return (
    <Section title="Part of the song">
      {sample ? (
        <>
          <Field label="Starts" help="Plays the sample file itself, from this many seconds in.">
            <NumberInput value={num(d, "sample_offset", 0)} min={0} max={600} step={0.5} unit="s" onChange={(v) => onChange(set(d, "sample_offset", v || undefined))} />
          </Field>
          <Field label="Length">
            <NumberInput value={bars} min={1} max={128} unit="bars" onChange={(v) => onChange(set(d, "bars", v))} />
          </Field>
        </>
      ) : (
        <>
          <SongMap
            info={info}
            start={num(d, "start_bar", 0)}
            bars={bars}
            lit={lit}
            marker={typeof d.drop_fx_bar === "number" ? d.drop_fx_bar : undefined}
            onChange={(s, b) => onChange({ ...d, start_bar: s, bars: b })}
          />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <span className="flex items-center gap-2 text-[14px] text-muted">
              From bar
              <NumberInput value={num(d, "start_bar", 0) + 1} min={1} max={song} onChange={(v) => onChange(set(d, "start_bar", Math.max(0, v - 1)))} />
            </span>
            <span className="flex items-center gap-2 text-[14px] text-muted">
              for
              <NumberInput value={bars} min={1} max={song} unit="bars" onChange={(v) => onChange(set(d, "bars", v))} />
            </span>
            <span className="text-[13px] text-faint tabular-nums">{(bars * info.sec_per_bar).toFixed(1)} s</span>
          </div>
        </>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------------------------------ sound
function SoundSection({
  d,
  info,
  kind,
  top,
  playing,
  canStack,
  onChange,
}: {
  d: Dict;
  info: Info;
  kind: string;
  top: Dict;
  playing?: unknown;
  canStack: boolean;
  onChange: (d: Dict) => void;
}) {
  type Source = "mix" | "sounds" | "sample";
  const source: Source = d.audio === "mix" || d.audio === undefined ? "mix" : d.audio === "sample" ? "sample" : "sounds";
  const chosen = ints(d, "audio") ?? [];
  const setSource = (v: Source) => {
    if (v === "mix") return onChange(set(d, "audio", "mix"));
    if (v === "sample") return onChange(set(d, "audio", "sample"));
    let chans: number[] = [];
    if (kind === "pianoroll") chans = ints(d, "channels") ?? [];
    else if (kind === "waveform" && typeof d.channel === "number") chans = [d.channel];
    else {
      const tr = ints(d, "tracks");
      if (tr) chans = [...new Set(info.tracks.filter((t) => tr.includes(t.index)).flatMap((t) => t.channels))].sort((a, b) => a - b);
    }
    onChange(set(d, "audio", chans));
  };
  return (
    <>
      <Field label="Plays">
        <Segments<Source>
          value={source}
          onChange={setSource}
          options={[["mix", "Full mix"], ["sounds", "Chosen sounds"], ...(kind === "waveform" ? [["sample", "Raw sample"] as [Source, string]] : [])]}
        />
        {source === "sounds" && (
          <div className="mt-4">
            <div className="mb-3 flex items-center gap-4 text-[13px] text-muted">
              {chosen.length} of {info.channels.length} sounds
              {kind === "playlist" && (ints(d, "tracks") ?? []).length > 0 && (
                <button
                  type="button"
                  className={textButton}
                  onClick={() => {
                    const tr = ints(d, "tracks")!;
                    onChange(set(d, "audio", [...new Set(info.tracks.filter((t) => tr.includes(t.index)).flatMap((t) => t.channels))].sort((a, b) => a - b)));
                  }}
                >
                  Match the tracks shown
                </button>
              )}
            </div>
            <ChannelPicker value={chosen} onChange={(v) => onChange(set(d, "audio", v))} channels={info.channels} window={[num(d, "start_bar", 0), num(d, "bars", 4)]} />
          </div>
        )}
      </Field>
      {source === "sounds" && canStack && (
        <Field label="Build-up" help="Plays over everything the scene before it plays, with no gap between them: a beat that builds up a sound at a time.">
          <Check
            checked={flag(d, "stack")}
            onChange={(v) => onChange(v ? { ...d, stack: true, seamless: true } : set(d, "stack", undefined))}
          >
            Over the scene before
          </Check>
          {flag(d, "stack") && (
            <p className="mt-2 text-[13px] text-muted">
              {(() => {
                if (playing === "mix") return "Over the full mix";
                const extra = Array.isArray(playing) ? playing.filter((c) => !chosen.includes(c as number)).length : 0;
                return extra ? `Plus ${extra} sound${extra === 1 ? "" : "s"} from the scenes before` : "Nothing else plays under it";
              })()}
            </p>
          )}
        </Field>
      )}
      {source !== "mix" && (
        <Field label="Master chain">
          <Check checked={flag(d, "master", flag(top, "master", true))} onChange={(v) => onChange(set(d, "master", v))}>
            Through my master chain
          </Check>
        </Field>
      )}
      <Field label="Volume" help="On top of the automatic level matching. Listen to check it against the other scenes.">
        <Slider value={num(d, "gain_db", 0)} min={-18} max={12} step={0.5} def={0} unit="dB" onChange={(v) => onChange(set(d, "gain_db", v || undefined))} />
      </Field>
    </>
  );
}

// ------------------------------------------------------------------------------------------ picture
/** the preview, for a camera move's window: where it is, and taking it to a moment */
type PreviewHooks = { playhead?: () => number | null; reveal?: (start: number, end: number, settle: number) => void };

function PictureSection({ d, info, kind, top, onChange, preview }: { d: Dict; info: Info; kind: string; top: Dict; onChange: (d: Dict) => void; preview: PreviewHooks }) {
  const setKind = (k: string) => {
    if (k === kind) return;
    let s: Dict = { ...d, kind: k };
    if (k === "pianoroll" && s.pattern === undefined && info.patterns[0]) s = { ...s, pattern: info.patterns[0].id, channels: info.patterns[0].channels };
    else if (k === "waveform" && s.channel === undefined) {
      const c = info.channels.find((x) => x.role === "loop") ?? info.channels[0];
      if (c) s = { ...s, channel: c.index, label: c.name };
    } else if (k === "playlist" && s.tracks === undefined) s.tracks = "all";
    if (s.audio === "sample" && k !== "waveform") s.audio = "mix";
    onChange(s);
  };
  return (
    <>
      <Field label="Shows">
        <Segments value={kind} onChange={setKind} options={[["playlist", "Playlist"], ["pianoroll", "Piano roll"], ["waveform", "Sample waveform"]]} />
      </Field>
      {kind === "pianoroll" ? <PianoRoll d={d} info={info} onChange={onChange} /> : kind === "waveform" ? <Waveform d={d} info={info} onChange={onChange} /> : <Playlist d={d} info={info} onChange={onChange} preview={preview} />}
      {!(kind === "playlist" && str(d, "style") === "3d") && (
        <>
          <Sizes d={d} kind={kind} top={top} onChange={onChange} />
          <Colours d={d} kind={kind} top={top} onChange={onChange} />
        </>
      )}
    </>
  );
}

/** this scene's sizes: the video's (Look & settings) unless it has its own */
function Sizes({ d, kind, top, onChange }: { d: Dict; kind: string; top: Dict; onChange: (d: Dict) => void }) {
  const [open, setOpen] = useStored("sceneSizes", false);
  const parts = [SIZE.title, SIZE.credit, SIZE.screen];
  const screen = kind === "pianoroll" ? "Piano roll" : kind === "waveform" ? "Waveform" : "Playlist";
  return (
    <Folded title="Sizes" open={open} onOpen={setOpen} changed={parts.some((p) => d[p.key] !== undefined)}>
      {parts.map((p) => (
        <Field key={p.key} label={p === SIZE.screen ? screen : p.label}>
          <SizeSlider d={d} part={p} def={num(top, p.key, 1)} onChange={onChange} />
        </Field>
      ))}
    </Folded>
  );
}

/** this scene's colours: the video's (Look & settings) unless it has its own */
function Colours({ d, kind, top, onChange }: { d: Dict; kind: string; top: Dict; onChange: (d: Dict) => void }) {
  const [open, setOpen] = useStored("sceneColours", false);
  const parts = [COLOUR.title, COLOUR.credit, COLOUR.screen];
  const screen = kind === "pianoroll" ? "Piano roll" : kind === "waveform" ? "Waveform" : "Playlist";
  const own = coloursOf(d);
  return (
    <Folded title="Colours" open={open} onOpen={setOpen} changed={parts.some((p) => own[p.key] !== undefined)}>
      {parts.map((p) => (
        <Field key={p.key} label={p === COLOUR.screen ? screen : p.label}>
          <PartColour d={d} part={p.key} fallback={videoColour(top, p.key)} onChange={onChange} />
        </Field>
      ))}
    </Folded>
  );
}

function Playlist({ d, info, onChange, preview }: { d: Dict; info: Info; onChange: (d: Dict) => void; preview: PreviewHooks }) {
  const style = str(d, "style", "flat");
  const all = d.tracks === undefined || d.tracks === "all";
  const heard = ints(d, "audio");
  const held = style === "cam" && str(d, "cam_between") === "all";
  return (
    <>
      <Field
        label="Look"
        help={style === "cam" ? "Filmed by a camera: close angles that punch on the kick and tilt on the clap." : "The flat FL playlist sliding in."}
      >
        <Segments value={style === "3d" ? "cam" : style} onChange={(v) => onChange(set(d, "style", v === "flat" ? undefined : v))} options={[["flat", "Flat"], ["cam", "Camera"]]} />
      </Field>
      {style === "cam" && (
        <Field
          label="Camera"
          help={held ? "The whole playlist, straight on, the way FL zooms out: add moves to zoom in on a pattern for a while." : "New angles, cutting on the bar, closer or further back."}
        >
          <Segments value={held} onChange={(v) => onChange(set(d, "cam_between", v ? "all" : undefined))} options={[[false, "Angles"], [true, "Whole playlist"]]} />
        </Field>
      )}
      {style !== "flat" && !held && (
        <Field label="New angle every">
          <NumberInput value={num(d, "shot_bars", 2)} min={0.5} max={16} step={0.5} unit="bars" onChange={(v) => onChange(set(d, "shot_bars", v))} />
        </Field>
      )}
      {style === "cam" && !held && (
        <Field label="How close" help="Further back shows more of the playlist">
          <Slider
            value={num(d, "cam_zoom", 1) * 100}
            min={50}
            max={200}
            step={5}
            def={100}
            unit="%"
            onChange={(v) => onChange(set(d, "cam_zoom", v === undefined || Math.abs(v - 100) < 0.5 ? undefined : (Math.round(v / 5) * 5) / 100))}
          />
        </Field>
      )}
      {style === "flat" && (
        <Field label="How close" help="Closer shows fewer tracks, bigger, round the playhead. Moves zoom in from here.">
          <Slider
            value={num(d, "view_zoom", 1) * 100}
            min={100}
            max={400}
            step={5}
            def={100}
            unit="%"
            onChange={(v) => onChange(set(d, "view_zoom", v === undefined || v < 100.5 ? undefined : (Math.round(v / 5) * 5) / 100))}
          />
        </Field>
      )}
      {style === "flat" && (num(d, "view_zoom", 1) > 1 || (Array.isArray(d.aims) && d.aims.length > 0)) && (
        <Field label="Zoom height" help="Where it zooms round, from the top track (0) to the bottom one (100). That spot stays put, and moves bring their track to it.">
          <Slider
            value={num(d, "view_y", 0.5) * 100}
            min={0}
            max={100}
            step={1}
            def={50}
            unit="%"
            onChange={(v) => onChange(set(d, "view_y", v === undefined || Math.abs(v - 50) < 0.5 ? undefined : Math.round(v) / 100))}
          />
        </Field>
      )}
      {(style === "cam" || style === "flat") && <CameraAims d={d} info={info} onChange={onChange} preview={preview} />}
      <Field label="Tracks shown">
        <Segments
          value={all}
          onChange={(v) => {
            if (v) return onChange(set(d, "tracks", "all"));
            const h = new Set(heard ?? []);
            const p = info.tracks.filter((t) => t.channels.some((c) => h.has(c))).map((t) => t.index);
            onChange(set(d, "tracks", p.length ? p : info.tracks.map((t) => t.index)));
          }}
          options={[[true, "All tracks"], [false, "Chosen tracks"]]}
        />
      </Field>
      {!all && (
        <div className="sm:pl-[174px]">
          {heard && (
            <button
              type="button"
              className={`mb-3 ${textButton}`}
              onClick={() => onChange(set(d, "tracks", info.tracks.filter((t) => t.channels.some((c) => heard.includes(c))).map((t) => t.index)))}
            >
              Match the sounds playing
            </button>
          )}
          <TrackPicker value={ints(d, "tracks") ?? []} onChange={(v) => onChange(set(d, "tracks", v))} info={info} />
        </div>
      )}
      <FineTune d={d} onChange={onChange} />
    </>
  );
}

/** where the playhead sits, how many bars fit, the room under the title: rarely touched */
function FineTune({ d, onChange }: { d: Dict; onChange?: (d: Dict) => void }) {
  const [open, setOpen] = useStored("fineTune", false);
  const playhead = num(d, "playhead", 0.33);
  const visible = num(d, "visible_bars", 3);
  const gap = num(d, "title_gap", 26);
  const change = onChange ?? (() => {});
  return (
    <Folded title="Fine-tune" open={open} onOpen={setOpen} changed={playhead !== 0.33 || visible !== 3 || gap !== 26}>
      <Field label="Playhead at">
        <Slider
          value={playhead}
          min={0}
          max={0.6}
          step={0.01}
          def={0.33}
          format={(v) => (v < 0.08 ? "far left" : v < 0.25 ? "left" : v < 0.42 ? "a third in" : "middle")}
          onChange={(v) => change(set(d, "playhead", v))}
        />
      </Field>
      <Field label="Bars on screen">
        <NumberInput value={visible} min={1} max={16} step={0.5} unit="bars" onChange={(v) => change(set(d, "visible_bars", v === 3 ? undefined : v))} />
      </Field>
      <Field label="Room under title">
        <Slider value={gap} min={0} max={160} step={2} def={26} unit="px" onChange={(v) => change(set(d, "title_gap", v))} />
      </Field>
    </Folded>
  );
}

function PianoRoll({ d, info, onChange }: { d: Dict; info: Info; onChange: (d: Dict) => void }) {
  const list = scenePatterns(d);
  const pat = (id: number) => info.patterns.find((p) => p.id === id);
  const chans = (xs: number[]) => new Set(xs.flatMap((id) => pat(id)?.channels ?? []));
  // shows these patterns instead: the sounds (and notes) of the ones that went go too, new ones' come in
  const show = (next: number[], title?: string) => {
    const before = scenePatterns(d);
    const gone = [...chans(before)].filter((c) => !chans(next).has(c));
    const added = next.filter((id) => !before.includes(id)).flatMap((id) => pat(id)?.channels ?? []);
    const update = (l: number[]) => [...l.filter((c) => !gone.includes(c)), ...added.filter((c) => !l.includes(c))];
    let s = storePatterns(d, next);
    s = set(s, "channels", update(ints(d, "channels") ?? [...chans(before)].sort((a, b) => a - b)));
    const a = ints(d, "audio");
    if (a) s = set(s, "audio", update(a));
    if (title !== undefined) s = set(s, "title", title);
    onChange(s);
  };
  const several = [...chans(list)];
  return (
    <>
      <Field
        label={list.length > 1 ? "Patterns" : "Pattern"}
        help={ints(d, "audio") ? "Follows the sounds this scene plays. Two or more stack, one above the other." : "Two or more stack, one above the other."}
      >
        <div className="flex flex-col gap-2">
          {list.map((id, i) => (
            <div key={`${i}-${id}`} className="flex items-center gap-3">
              <Select
                value={id}
                options={info.patterns.map((p) => [p.id, p.name] as [number, string])}
                onChange={(v) => {
                  const next = list.map((x, k) => (k === i ? v : x));
                  const o = pat(id);
                  const title = next.length === 1 && o && str(d, "title").toLowerCase() === o.name.toLowerCase() ? pat(v)?.name.toLowerCase() : undefined;
                  show(next, title);
                }}
              />
              {list.length > 1 && (
                <button type="button" className="text-[13px] text-faint hover:text-ink" onClick={() => show(list.filter((_, k) => k !== i))}>
                  Remove
                </button>
              )}
            </div>
          ))}
          {info.patterns.some((p) => !list.includes(p.id)) && (
            <Select
              value={-1}
              options={[[-1, "Show another pattern…"] as [number, string], ...info.patterns.filter((p) => !list.includes(p.id)).map((p) => [p.id, p.name] as [number, string])]}
              onChange={(v) => v >= 0 && show([...list, v])}
            />
          )}
        </div>
      </Field>
      {list.some((id) => (pat(id)?.channels.length ?? 0) > 1) && (
        <Field label="Notes from">
          <ChannelPicker value={ints(d, "channels") ?? []} onChange={(v) => onChange(set(d, "channels", v))} channels={info.channels.filter((c) => several.includes(c.index))} />
        </Field>
      )}
      <Field label="Bars on screen">
        <NumberInput value={num(d, "visible_bars", 2)} min={1} max={16} step={0.5} unit="bars" onChange={(v) => onChange(set(d, "visible_bars", v === 2 ? undefined : v))} />
      </Field>
    </>
  );
}

function Waveform({ d, info, onChange }: { d: Dict; info: Info; onChange: (d: Dict) => void }) {
  const ch = num(d, "channel", -1);
  return (
    <>
      <Field label="Sample">
        <Select
          value={ch}
          options={info.channels.filter((c) => c.kind !== "plugin").map((c) => [c.index, c.name] as [number, string])}
          onChange={(i) => {
            const c = info.channels.find((x) => x.index === i);
            if (!c) return;
            const old = info.channels.find((x) => x.index === ch);
            let s = set(d, "channel", i);
            if (d.label === undefined || d.label === old?.name) s = set(s, "label", c.name);
            if (Array.isArray(d.audio)) s = set(s, "audio", [i]);
            onChange(s);
          }}
        />
      </Field>
      <Field label="Label">
        <TextInput className="max-w-[340px]" value={str(d, "label")} placeholder="Name shown on the waveform" onChange={(v) => onChange(set(d, "label", v))} />
      </Field>
    </>
  );
}

// ------------------------------------------------------------------------------------------ transition
function TransitionSection({ d, info, first, top, onChange }: { d: Dict; info: Info; first: boolean; top: Dict; onChange: (d: Dict) => void }) {
  const seamless = flag(d, "seamless") && !first;
  const enter = str(d, "enter", "build");
  const fx = info.channels.filter((c) => c.role === "fx" || c.role === "drums" || c.role === "melodic");
  const [open, setOpen] = useState<"drop" | "ring" | null>(null);
  const names = (l: number[]) => (l.length ? l.map((i) => channelName(info, i)).join(", ") : "None");
  const dropFx = ints(d, "drop_fx") ?? [];
  const ring = ints(d, "ring_out") ?? [];
  return (
    <>
      {!first && (
        <Field label="Flow" help={seamless ? "No gap, no fade: the music never stops between the two scenes." : undefined}>
          <div className="flex h-10 items-center">
            <Check checked={seamless} onChange={(v) => onChange(set(d, "seamless", v || undefined))}>
              Carry straight on from the scene before
            </Check>
          </div>
        </Field>
      )}
      <Field
        label="Comes in"
        help={enter === "drop" ? "Lands whole on the first beat, with a zoom punch." : enter === "cut" ? "Appears at once, no build." : "Pieces slide in one after another."}
      >
        <Segments value={enter} onChange={(v) => onChange(set(d, "enter", v))} options={[["build", "Builds in"], ["drop", "Drop"], ["cut", "Cut"]]} />
      </Field>
      {!seamless && !first && (
        <Field label="Silence before">
          <Slider value={num(d, "gap", num(top, "gap", 0.4))} min={0} max={2} step={0.05} def={num(top, "gap", 0.4)} unit="s" onChange={(v) => onChange(set(d, "gap", v))} />
        </Field>
      )}
      <Field label="Fade out">
        <Slider value={num(d, "fade_out", num(top, "fade", 0.3))} min={0} max={4} step={0.05} def={num(top, "fade", 0.3)} unit="s" onChange={(v) => onChange(set(d, "fade_out", v))} />
      </Field>
      <Field label="Sounds on the drop" help="Sounds from the song (risers, crashes) that land on this scene's first beat.">
        <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1">
          <span className={`text-[14px] ${dropFx.length ? "text-ink" : "text-faint"}`}>{names(dropFx)}</span>
          <button type="button" className={textButton} onClick={() => setOpen(open === "drop" ? null : "drop")}>
            {open === "drop" ? "Done" : "Choose"}
          </button>
        </div>
        {open === "drop" && (
          <div className="mt-3 flex flex-col gap-4">
            <span className="flex items-center gap-2 text-[14px] text-muted">
              Taken from bar
              <NumberInput
                value={num(d, "drop_fx_bar", num(d, "start_bar", 0)) + 1}
                min={1}
                max={Math.max(1, Math.ceil(info.song_bars))}
                onChange={(v) => onChange(set(d, "drop_fx_bar", Math.max(0, v - 1)))}
              />
            </span>
            <ChannelPicker
              value={dropFx}
              channels={fx}
              roles={["fx", "drums", "melodic"]}
              onChange={(v) => {
                let s = set(d, "drop_fx", v.length ? [...v].sort((a, b) => a - b) : undefined);
                if (v.length && s.drop_fx_bar === undefined) s = set(s, "drop_fx_bar", num(d, "start_bar", 0));
                onChange(s);
              }}
            />
          </div>
        )}
      </Field>
      <Field label="Ring into next" help="Sounds that keep ringing into the next scene when it carries straight on.">
        <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1">
          <span className={`text-[14px] ${ring.length ? "text-ink" : "text-faint"}`}>{names(ring)}</span>
          <button type="button" className={textButton} onClick={() => setOpen(open === "ring" ? null : "ring")}>
            {open === "ring" ? "Done" : "Choose"}
          </button>
        </div>
        {open === "ring" && (
          <div className="mt-3">
            <ChannelPicker value={ring} channels={fx} roles={["fx", "drums", "melodic"]} onChange={(v) => onChange(set(d, "ring_out", v.length ? [...v].sort((a, b) => a - b) : undefined))} />
          </div>
        )}
      </Field>
    </>
  );
}

// ------------------------------------------------------------------------------------------ camera aims
type AimOption = { track: number; label: string; at: number };

/** the tracks shown that play something in the scene's bars, named for their busiest pattern there */
function aimOptions(d: Dict, info: Info): AimOption[] {
  const start = num(d, "start_bar", 0);
  const end = start + num(d, "bars", 4);
  const shown = Array.isArray(d.tracks) ? new Set(ints(d, "tracks")) : null;
  return info.tracks.flatMap((t) => {
    if (shown && !shown.has(t.index)) return [];
    const here = t.clips.filter(([a, b]) => b > start && a < end);
    if (!here.length) return [];
    const length = new Map<string, number>();
    for (const [a, b, name] of here) length.set(name, (length.get(name) ?? 0) + Math.min(b, end) - Math.max(a, start));
    const name = [...length].sort((x, y) => y[1] - x[1])[0][0];
    return [{ track: t.index, label: `${name}  ·  track ${t.index + 1}`, at: Math.max(0, (here[0][0] - start) * 4) }];
  });
}

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** A playlist scene's moves ("aims" in the plan, fltut/camview.py, fltut/zoomview.py): it zooms in on one
 *  pattern (the camera also out to the whole playlist) for a while. Each has its window over the scene's
 *  bars, like an overlay's, and whips there or glides (a smooth zoom, straight on). (mac: CameraAims.swift) */
function CameraAims({ d, info, onChange, preview }: { d: Dict; info: Info; onChange: (d: Dict) => void; preview: PreviewHooks }) {
  const aims = Array.isArray(d.aims) ? (d.aims as Dict[]) : [];
  const options = aimOptions(d, info);
  const flat = str(d, "style", "flat") === "flat";
  const held = !flat && str(d, "cam_between") === "all";
  const store = (list: Dict[]) => onChange(set(d, "aims", list.length ? list : undefined));
  const update = (i: number, f: (a: Dict) => Dict) => store(aims.map((a, j) => (j === i ? f(a) : a)));
  // after the last one
  const after = Math.max(0, ...aims.map((a) => num(a, "at", 0) + num(a, "beats", 8)));
  const add = (o: AimOption) => {
    // after the last one, else when the pattern comes in; over the whole playlist it glides in
    const at = aims.length ? Math.max(o.at, after) : o.at;
    let a: Dict = { track: o.track };
    if (at > 0) a.at = at;
    if (held) a = { ...a, glide: 4 };
    store([...aims, a]);
  };
  const addWhole = () => store([...aims, after > 0 ? { all: true, glide: 4, at: after } : { all: true, glide: 4 }]);
  const adds: [number, string][] = [...(held || flat ? [] : [[-2, "The whole playlist"] as [number, string]]), ...options.map((o): [number, string] => [o.track, o.label])];
  return (
    <Field
      label="Moves"
      help={
        flat
          ? "Zoom in on a track at the playhead for a while, sharp up close. Drag a move's window to when it's on."
          : held
          ? "Zoom in on a pattern for a while, then back out to the whole playlist. Drag a move's window to when it's on."
          : "Zoom in on a pattern, or out to the whole playlist, for a while, instead of the usual angles. Drag a move's window to when it's on."
      }
    >
      <div className="flex flex-col gap-3">
        {aims.map((a, i) => (
          <AimRow key={i} aim={a} scene={d} info={info} options={options} preview={preview} set={(f) => update(i, f)} remove={() => store(aims.filter((_, j) => j !== i))} />
        ))}
        {adds.length > 0 && (
          <Select
            value={-1}
            options={[[-1, aims.length ? "Add another…" : "Add a move…"], ...adds]}
            onChange={(v) => {
              if (v === -2) return addWhole();
              const o = options.find((x) => x.track === v);
              if (o) add(o);
            }}
          />
        )}
      </div>
    </Field>
  );
}

/** one move: what it's on, when, how close, how it gets there */
function AimRow({
  aim,
  scene,
  info,
  options,
  preview,
  set: change,
  remove,
}: {
  aim: Dict;
  scene: Dict;
  info: Info;
  options: AimOption[];
  preview: PreviewHooks;
  set: (f: (a: Dict) => Dict) => void;
  remove: () => void;
}) {
  const whole = aim.all === true;
  const flat = str(scene, "style", "flat") === "flat";
  const track = num(aim, "track", 0);
  const held = !flat && str(scene, "cam_between") === "all";
  const opts: [number, string][] = options.map((o) => [o.track, o.label]);
  if (!whole && !options.some((o) => o.track === track)) opts.push([track, `Track ${track + 1} (not shown)`]);
  if (whole || (!held && !flat)) opts.unshift([-1, flat ? "The whole playlist (the camera's)" : "The whole playlist"]);
  // its window, in the song's bars like the rest of the editor; stored in beats from the scene's start
  const from = num(scene, "start_bar", 0);
  const to = from + Math.max(0.25, num(scene, "bars", 4));
  const s = Math.min(to - 0.25, from + num(aim, "at", 0) / 4);
  const e = Math.min(to, s + num(aim, "beats", 8) / 4);
  const beat = 60 / info.tempo;
  const glide = num(aim, "glide", 0);
  const pick = (v: number) =>
    change((x) => {
      const y = { ...x };
      if (v < 0) {
        y.all = true;
        delete y.track;
        delete y.bar;
        delete y.zoom;
        if (y.glide === undefined) y.glide = 4;
      } else {
        delete y.all;
        delete y.bar;
        y.track = v;
      }
      return y;
    });
  const setWindow = (a: number, b: number) =>
    change((x) => {
      const y = { ...x };
      const at = r4((a - from) * 4);
      if (at <= 0) delete y.at;
      else y.at = at;
      const n = Math.max(0.25, r4((b - a) * 4));
      if (n === 8) delete y.beats;
      else y.beats = n;
      return y;
    });
  return (
    <div className="flex flex-col gap-2.5 bg-field/60 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <Select value={whole ? -1 : track} options={opts} onChange={pick} />
        <span className="flex-1" />
        <button type="button" className={textButton} onClick={remove}>
          Remove
        </button>
      </div>
      <div className="text-[13px] text-ink tabular-nums">
        {barSpot(s)} → {barSpot(e).toLowerCase()}
      </div>
      <TimeMap
        info={info}
        from={from}
        to={to}
        start={s}
        end={e}
        onChange={setWindow}
        playhead={preview.playhead}
        // to where it's got there
        onSettled={() => preview.reveal?.((s - from) * 4 * beat, (e - from) * 4 * beat, (glide / 2) * beat + 0.3)}
      />
      {!whole && (
        <div className="flex items-center gap-3 text-[13px] text-muted">
          Closer
          <Slider
            value={num(aim, "zoom", 1) * 100}
            min={50}
            max={200}
            step={5}
            def={100}
            unit="%"
            onChange={(v) => change((x) => set(x, "zoom", v === undefined || Math.abs(v - 100) < 0.5 ? undefined : (Math.round(v / 5) * 5) / 100))}
          />
        </div>
      )}
      <div
        className="flex items-center gap-3"
        title={flat ? "Whip: a quick zoom straight in. Glide: a smooth zoom, taking this long" : "Whip: a quick cut there at an angle, like the camera's own. Glide: a smooth zoom, straight on, taking this long"}
      >
        <Segments value={glide > 0} onChange={(v) => change((x) => set(x, "glide", v ? 4 : undefined))} options={[[false, "Whip"], [true, "Glide"]]} />
        {glide > 0 && <NumberInput value={glide} min={0.25} max={64} step={1} unit="beats" onChange={(v) => change((x) => set(x, "glide", Math.max(0.25, v)))} />}
      </div>
      {flat && !whole && (
        <Check checked={flag(aim, "names")} onChange={(v) => change((x) => set(x, "names", v || undefined))}>
          Names on the clips
        </Check>
      )}
    </div>
  );
}
