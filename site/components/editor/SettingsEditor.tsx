"use client";
/* Look & settings: what the whole video looks like, how it sounds between scenes, the file it makes
   (as SettingsEditor.swift). */
import { friendly } from "@/lib/friendly";
import { useEffect, useRef, useState } from "react";
import type { Dict, Info } from "@/lib/web-render";
import {
  COLOURS,
  SIZE,
  SIZES,
  VIDEO_TYPES,
  coloursOf,
  flag,
  num,
  sameTemplate,
  set,
  str,
  templateOf,
  videoType,
  videoTypeHelp,
  type Part,
} from "@/lib/plan";
import * as kept from "@/lib/store";
import { Check, Field, Folded, Section, Segments, Slider, Spinner, light, textButton, useStored } from "./ui";
import { useStudio } from "./studio";

export const DEFAULT_ACCENT = "#ff2d6f";
export const ACCENTS: [string, string][] = [
  ["#ff2d6f", "Pink"],
  ["#e8262b", "Red"],
  ["#ff6a13", "Orange"],
  ["#13a05a", "Green"],
  ["#2a62ff", "Blue"],
  ["#7b3cf0", "Violet"],
];
/** for a part of the page: the look's colours, and black */
export const PART_PRESETS: [string, string][] = [...ACCENTS, ["#1d1d1f", "Black"]];
/** what a part is drawn in when a scene doesn't set it: the video's colour for it, else the video's colour */
export const videoColour = (top: Dict, part: string) => str(coloursOf(top), part) || str(top, "accent", DEFAULT_ACCENT);
const LOOKS: [string, string][] = [
  ["filled", "Filled"],
  ["outline", "Outline"],
  ["tint", "Tint"],
  ["mono", "Mono"],
];
const LOOK_HELP: Record<string, string> = {
  filled: "Solid blocks of the colour, with what's in them cut out in white.",
  outline: "Clips, notes and the visualizer as outlines. The hook is outlined too.",
  tint: "Pale blocks of the colour, with what's in them drawn in the colour itself.",
  mono: "Black ink, with the colour only on what's playing.",
};

export function SettingsEditor({
  top,
  info,
  onChange,
  onType,
  planning = false,
}: {
  top: Dict;
  info: Info;
  onChange: (t: Dict) => void;
  /** plan the scenes again as another kind of video */
  onType?: (type: string) => void;
  planning?: boolean;
}) {
  const look = LOOKS.some(([l]) => l === top.look) ? str(top, "look") : "filled";
  const peek = flag(top, "peek_eye", true);
  const [showFades, setShowFades] = useStored("showFades", false);
  const [showSizes, setShowSizes] = useStored("showSizes", false);
  const [showColours, setShowColours] = useStored("showColours", false);
  const [showFiles, setShowFiles] = useStored("showFileColours", false);
  const files = audioFiles(info);
  // your defaults for new projects (kept in this browser): undefined while they're read
  const [template, setTemplate] = useState<Dict | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    void kept.get<Dict>("template").then((t) => !gone && setTemplate(t ?? null));
    return () => {
      gone = true;
    };
  }, []);
  const mine = templateOf(top);
  const isSaved = !!template && sameTemplate(template, mine);
  return (
    <div className="flex flex-col gap-10">
      <div>
        <span className="text-[11px] font-semibold tracking-[0.12em] text-pink uppercase">Look &amp; settings</span>
        <h3 className="mt-3 text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink">{info.name}</h3>
        <p className="mt-2 text-[15px] text-muted">
          {Math.round(info.tempo)} BPM · {Math.ceil(info.song_bars)} bars · {info.channels.length} sounds · {info.tracks.length} tracks
        </p>
        {info.missing_samples.length > 0 && (
          <p className="mt-2 text-[14px] text-pink-deep">
            Missing samples, silent in the video: {info.missing_samples.join(", ")}. Add them to the project folder and open it again.
          </p>
        )}
      </div>

      <Section title="Video">
        <Field label="Kind" help="Plans the scenes again as this kind of video, from the same part of the song. The intro and this page stay.">
          <div className="flex flex-col gap-2">
            <div className={`flex items-center gap-3 ${planning ? "pointer-events-none opacity-60" : ""}`}>
              <Segments value={videoType(top.type)} options={VIDEO_TYPES} onChange={(v) => onType?.(v)} />
              {planning && <Spinner className="size-4" />}
            </div>
            <p className="text-[13px] text-muted">{videoTypeHelp(top.type)}</p>
          </div>
        </Field>
      </Section>

      <Section title="Look">
        <Field label="Colour" help="The colour the video is drawn in. Each part can have its own below.">
          <ColourPicker value={str(top, "accent") || undefined} onChange={(v) => onChange(set(top, "accent", v))} />
        </Field>
        <Field label="Style" help={LOOK_HELP[look]}>
          <Segments value={look} options={LOOKS} onChange={(v) => onChange(set(top, "look", v === "filled" ? undefined : v))} />
        </Field>
        <Field label="Hand-drawn wobble" help="Every line wobbles a little, redrawn ten times a second.">
          <div className="flex h-10 items-center">
            <Check checked={flag(top, "boil", true)} onChange={(v) => onChange(set(top, "boil", v ? undefined : false))}>
              On
            </Check>
          </div>
        </Field>
        <Mascot peek={peek} top={top} onChange={onChange} />
        <Folded title="Sizes" open={showSizes} onOpen={setShowSizes} changed={SIZES.some((p) => top[p.key] !== undefined)}>
          {SIZES.map((p) => (
            <Field key={p.key} label={p.label} help={p === SIZE.screen ? "The playlist, piano roll or waveform." : undefined}>
              <SizeSlider d={top} part={p} onChange={onChange} />
            </Field>
          ))}
          <p className="text-[13px] text-muted sm:pl-[174px]">A scene can change its own in its Picture and Extras tabs.</p>
        </Folded>
        <Folded title="Colours" open={showColours} onOpen={setShowColours} changed={top.colors !== undefined}>
          {COLOURS.map((p) => (
            <Field key={p.key} label={p.label} help={p.help}>
              <PartColour d={top} part={p.key} fallback={str(top, "accent", DEFAULT_ACCENT)} onChange={onChange} />
            </Field>
          ))}
          <p className="text-[13px] text-muted sm:pl-[174px]">
            Unset, a part is in the colour above. A scene can change its own in its Picture and Extras tabs.
          </p>
        </Folded>
        {files.length > 0 && (
          <Folded title="Audio files" open={showFiles} onOpen={setShowFiles} changed={top.clip_colors !== undefined}>
            {files.map((name) => (
              <Field key={name} label={name}>
                <FileColour top={top} name={name} onChange={onChange} />
              </Field>
            ))}
            <p className="text-[13px] text-muted sm:pl-[174px]">
              Give a file&apos;s clips their own colour, so you can tell them apart. Unset, they&apos;re in the screen&apos;s colour.
            </p>
          </Folded>
        )}
      </Section>

      <Section title="Sound">
        <Field label="Master chain" help="Scenes that play only some sounds (the drums, one synth) get your master's clipping too, so they sound finished.">
          <div className="flex h-10 items-center">
            <Check checked={flag(top, "master", true)} onChange={(v) => onChange(set(top, "master", v ? undefined : false))}>
              Run everything through my master chain
            </Check>
          </div>
        </Field>
        <Field label="Between scenes" help="Silence between one scene and the next. A scene's own In & out tab can change it.">
          <Slider value={num(top, "gap", 0.4)} min={0} max={2} step={0.05} def={0.4} unit="s" onChange={(v) => onChange(set(top, "gap", v ?? 0.4))} />
        </Field>
        <Folded
          title="Fades"
          open={showFades}
          onOpen={setShowFades}
          changed={num(top, "fade", 0.3) !== 0.3 || num(top, "fade_in", 0.05) !== 0.05}
        >
          <Field label="Fade out">
            <Slider value={num(top, "fade", 0.3)} min={0} max={2} step={0.05} def={0.3} unit="s" onChange={(v) => onChange(set(top, "fade", v ?? 0.3))} />
          </Field>
          <Field label="Fade in">
            <Slider value={num(top, "fade_in", 0.05)} min={0} max={1} step={0.01} def={0.05} unit="s" onChange={(v) => onChange(set(top, "fade_in", v ?? 0.05))} />
          </Field>
        </Folded>
      </Section>

      <Section title="The video file">
        <Field label="Frame rate">
          <Segments value={num(top, "fps", 60)} options={[[30, "30 fps"], [60, "60 fps"]]} onChange={(v) => onChange(set(top, "fps", v))} />
        </Field>
      </Section>

      <Section title="New projects">
        <Field label="Defaults" help="New projects start as this kind of video, with this page's look, sizes, sound and frame rate.">
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              className={`${light} disabled:cursor-default disabled:opacity-60`}
              disabled={template === undefined || isSaved}
              onClick={() => {
                void kept.put("template", mine);
                setTemplate(mine);
              }}
            >
              {isSaved ? "Saved as your defaults" : "Save as my defaults"}
            </button>
            {template && (
              <button
                type="button"
                className={textButton}
                onClick={() => {
                  void kept.del("template");
                  setTemplate(null);
                }}
              >
                Forget my defaults
              </button>
            )}
          </div>
        </Field>
      </Section>
    </div>
  );
}

/** a few colours, then any colour; unset, it's `fallback` (as the Mac app's AccentPicker) */
export function ColourPicker({
  value,
  fallback = DEFAULT_ACCENT,
  presets = ACCENTS,
  small = false,
  onChange,
}: {
  value?: string;
  fallback?: string;
  presets?: [string, string][];
  small?: boolean;
  /** the colour, or undefined back at `fallback` */
  onChange: (hex: string | undefined) => void;
}) {
  const current = (value ?? fallback).toLowerCase();
  const custom = !presets.some(([h]) => h === current);
  const pick = (hex: string) => onChange(hex.toLowerCase() === fallback.toLowerCase() ? undefined : hex.toLowerCase());
  const ring = "shadow-[0_0_0_2px_white,0_0_0_4px_var(--color-ink)]";
  const size = small ? "size-6" : "size-8";
  return (
    <div className={`flex flex-wrap items-center ${small ? "h-10 gap-2.5" : "gap-2"}`}>
      {presets.map(([hex, name]) => (
        <button
          key={hex}
          type="button"
          title={name}
          onClick={() => pick(hex)}
          className={`${size} rounded-full transition-shadow ${current === hex ? ring : ""}`}
          style={{ background: hex }}
        />
      ))}
      <label
        title={custom ? current.toUpperCase() : "Your own"}
        className={`relative ${size} cursor-pointer overflow-hidden rounded-full ${custom ? ring : "bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]"}`}
        style={custom ? { background: current } : undefined}
      >
        <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={current} onChange={(e) => pick(e.target.value)} />
      </label>
      {value !== undefined && small && (
        <button type="button" className={`${textButton} ml-1`} onClick={() => onChange(undefined)}>
          Reset
        </button>
      )}
    </div>
  );
}

/** a part's own colour (in `d`'s "colors"); at `fallback` (what it's drawn in anyway) the key is left out
 *  (as the Mac app's PartColorPicker) */
export function PartColour({ d, part, fallback, onChange }: { d: Dict; part: string; fallback: string; onChange: (d: Dict) => void }) {
  const own = coloursOf(d);
  return (
    <ColourPicker
      small
      value={str(own, part) || undefined}
      fallback={fallback}
      presets={PART_PRESETS}
      onChange={(v) => {
        const c = set(own, part, v);
        onChange(set(d, "colors", Object.keys(c).length ? c : undefined));
      }}
    />
  );
}

/** the audio files on the playlist, in track order (an audio clip is named after its file's channel) */
export function audioFiles(info: Info): string[] {
  const audio = new Set(info.channels.filter((c) => c.kind === "audio_clip").map((c) => c.name));
  const out: string[] = [];
  for (const t of info.tracks)
    for (const [, , name, pid] of t.clips) if (pid < 0 && audio.has(name) && !out.includes(name)) out.push(name);
  return out;
}

/** an audio file's clips' own colour (the video's "clip_colors"); at the screen's colour the key is left out
 *  (as the Mac app's FileColorPicker) */
function FileColour({ top, name, onChange }: { top: Dict; name: string; onChange: (d: Dict) => void }) {
  const own = (top.clip_colors && typeof top.clip_colors === "object" ? top.clip_colors : {}) as Dict;
  const fallback = videoColour(top, "screen");
  return (
    <ColourPicker
      small
      value={str(own, name) || undefined}
      fallback={fallback}
      presets={PART_PRESETS}
      onChange={(v) => {
        const c = set(own, name, v);
        onChange(set(top, "clip_colors", Object.keys(c).length ? c : undefined));
      }}
    />
  );
}

/** a part's size in percent; at `def` (the usual size, or the video's for a scene) the key is left out
 *  (as the Mac app's SizeSlider) */
export function SizeSlider({ d, part, def = 1, onChange }: { d: Dict; part: Part; def?: number; onChange: (d: Dict) => void }) {
  return (
    <Slider
      value={Math.round(num(d, part.key, def) * 100)}
      min={part.min}
      max={part.max}
      step={5}
      def={Math.round(def * 100)}
      unit="%"
      onChange={(v) => {
        const x = v === undefined ? def : Math.round(v) / 100;
        onChange(set(d, part.key, Math.abs(x - def) < 1e-9 ? undefined : x));
      }}
    />
  );
}

/** who peeks in, in every project: Ziova (the eye, the only one whose pupil follows what's playing)
 *  or your own picture or GIF (kept in this browser) */
function Mascot({ peek, top, onChange }: { peek: boolean; top: Dict; onChange: (t: Dict) => void }) {
  const studio = useStudio();
  const [own, setOwn] = useState<{ name: string; url: string } | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let gone = false;
    studio
      .mascot()
      .then((m) => !gone && setOwn(m))
      .catch(() => !gone && setOwn(null));
    return () => {
      gone = true;
    };
  }, [studio]);
  const choose = async (f: File | null) => {
    setError(null);
    try {
      await studio.setMascot(f);
      if (own) URL.revokeObjectURL(own.url);
      setOwn(f ? { name: f.name, url: URL.createObjectURL(f) } : null);
    } catch (e) {
      setError(friendly(e, "Couldn't use that picture. Try a PNG or GIF."));
    }
  };
  return (
    <>
      <Field
        label="Mascot"
        help={
          own
            ? "Your mascot peeks in from an edge now and then, only where nothing is drawn."
            : "Ziova, the eye, peeks in from an edge now and then and watches what's playing. Only where nothing is drawn."
        }
      >
        <div className="flex h-10 items-center">
          <Check checked={peek} onChange={(v) => onChange(set(top, "peek_eye", v ? undefined : false))}>
            On
          </Check>
        </div>
        {peek && own !== undefined && (
          <div className="flex flex-col gap-3">
            <Segments
              value={own ? "own" : "ziova"}
              options={[
                ["ziova", "Ziova"],
                ["own", "Your own"],
              ]}
              onChange={(v) => (v === "ziova" ? void choose(null) : !own && input.current?.click())}
            />
            {own && (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={own.url} alt="" className="size-10 rounded-[10px] bg-field object-contain" />
                <span className="max-w-[220px] truncate text-[14px] text-ink">{own.name}</span>
                <button type="button" className={light} onClick={() => input.current?.click()}>
                  Choose…
                </button>
              </div>
            )}
            {error && <span className="text-[13px] text-pink-deep">{error}</span>}
            <span className="text-[12px] text-faint">The same in all your projects, in this browser.</span>
            <input
              ref={input}
              type="file"
              accept="image/png,image/gif,image/webp,image/apng,image/jpeg"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void choose(f);
              }}
            />
          </div>
        )}
      </Field>
      {peek && (
        <Field label="Mascot size">
          <Slider value={num(top, "peek_size", 300)} min={160} max={520} step={10} def={300} unit="px" onChange={(v) => onChange(set(top, "peek_size", v))} />
        </Field>
      )}
    </>
  );
}
