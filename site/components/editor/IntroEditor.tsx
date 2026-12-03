"use client";
/* The intro: the hook's words, its voice line and effects, the key word and picture, and how the song
   comes in under it into the drop (as IntroEditor.swift and IntroTimeline.swift). */
import { useEffect, useRef, useState } from "react";
import type { Dict, Info } from "@/lib/web-render";
import { SIZE, coloursOf, num, set, str } from "@/lib/plan";
import { VoiceEQ, eqChanged } from "./VoiceEQ";
import { Check, Field, Folded, NumberInput, Section, Segments, Select, Slider, Tabs, textButton, useStored } from "./ui";
import { usePlayButton, useStudio, type Studio } from "./studio";
import { DEFAULT_ACCENT, PartColour, SizeSlider } from "./SettingsEditor";

const wordKey = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const words = (d: Dict) => str(d, "intro_text").split(/\s+/).filter(Boolean);

/** the hook's key words: "hook_accent" (one string, a comma list, or a list), else the word after "make" */
export function keyWords(d: Dict, ws: string[]): Set<string> {
  const keys = ws.map(wordKey);
  const a = d.hook_accent;
  if (Array.isArray(a) && !a.length) return new Set();
  const want = typeof a === "string" ? a.split(",").map(wordKey).filter(Boolean) : Array.isArray(a) ? (a as string[]).map(wordKey) : null;
  if (want) {
    const hit = want.filter((w) => keys.includes(w));
    if (hit.length) return new Set(hit);
  }
  const i = keys.slice(0, -1).indexOf("make");
  return i >= 0 ? new Set([keys[i + 1]]) : new Set();
}

/** The intro with new hook words. The word timings go (they were for the old words; typing the old
 *  text back restores them), and the voice line that says the most of the new words is picked:
 *  "how to make melodies like ken carson" gets the "how to make melodies like" line. */
export function hookEdit(intro: Dict, v: string, info: Info, opened: { text: string; times: unknown }): Dict {
  let d = set(intro, "intro_text", v);
  d = set(d, "intro_word_times", v === opened.text ? opened.times : undefined);
  const norm = v.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean).join(" ");
  const voice = info.voices
    .filter((x) => norm === x.text || norm.startsWith(x.text + " "))
    .sort((a, b) => b.text.length - a.text.length)[0];
  const own = str(intro, "intro_voice");
  const ours = !own || info.voices.some((x) => x.path === own);
  if (voice && ours) d = set(d, "intro_voice", voice.path);
  return d;
}

/** the words (and how the key word looks), the voice saying them, the way into the drop, what's on top */
type Tab = "words" | "voice" | "drop" | "extras";

export function IntroEditor({ intro, info, top, onChange, onTop, extras, extrasCount }: {
  intro: Dict;
  info: Info;
  top: Dict;
  onChange: (d: Dict) => void;
  /** the plan's own settings changed (the hook's size is the video's) */
  onTop: (t: Dict) => void;
  /** its overlays */
  extras: React.ReactNode;
  extrasCount: number;
}) {
  const files = useStudio();
  const [stored, setTab] = useStored<string>("introTab", "words");
  const tab = (["words", "voice", "drop", "extras"].includes(stored) ? stored : "words") as Tab;
  const [opened] = useState(() => ({ text: str(intro, "intro_text"), times: intro.intro_word_times }));
  const voiceSecs = useVoiceSeconds(str(intro, "intro_voice"), files);

  const setHook = (v: string) => onChange(hookEdit(intro, v, info, opened));

  return (
    <div className="flex flex-col gap-9">
      <div>
        <span className="text-[11px] font-semibold tracking-[0.12em] text-pink uppercase">Intro · the hook</span>
        <textarea
          className="mt-3 w-full resize-none bg-transparent text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink outline-none placeholder:text-faint"
          rows={2}
          value={str(intro, "intro_text")}
          placeholder="how to make beats like"
          spellCheck={false}
          onChange={(e) => setHook(e.target.value.replace(/\n/g, " "))}
        />
        <p className="text-[14px] text-muted">Spoken over a white screen before the first scene. The beat fades in under it and drops on the first scene.</p>
      </div>
      <div className="flex flex-col gap-7">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            ["words", "Words"],
            ["voice", "Voice"],
            ["drop", "Into the drop"],
            ["extras", extrasCount ? `Extras  ${extrasCount}` : "Extras"],
          ]}
        />
        <div key={tab} className="tab-in flex flex-col gap-10">
          {tab === "words" && (
            <>
              <Words d={intro} onChange={onChange} voiceSecs={voiceSecs} />
              <Look d={intro} top={top} onChange={onChange} onTop={onTop} />
            </>
          )}
          {tab === "voice" && <Voice d={intro} info={info} onChange={onChange} />}
          {tab === "drop" && <Drop d={intro} info={info} voiceSecs={voiceSecs} onChange={onChange} />}
          {tab === "extras" && extras}
        </div>
      </div>
    </div>
  );
}

function useVoiceSeconds(path: string, files: Studio) {
  const [secs, setSecs] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!path || secs[path] !== undefined) return;
    let gone = false;
    files
      .url(path)
      .then((u) => {
        const a = new Audio(u);
        a.onloadedmetadata = () => !gone && setSecs((s) => ({ ...s, [path]: a.duration }));
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [path, files, secs]);
  return path ? secs[path] : 0;
}

/** a URL for a file the renderer has, once it's ready */
function useFileURL(path: string, files: Studio) {
  const [got, setGot] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!path) return;
    let gone = false;
    files
      .url(path)
      .then((url) => !gone && setGot({ path, url }))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [path, files]);
  return got && got.path === path ? got.url : null;
}

// ------------------------------------------------------------------------------------------ words
function Words({ d, onChange, voiceSecs }: { d: Dict; onChange: (d: Dict) => void; voiceSecs?: number }) {
  const ws = words(d);
  const keys = keyWords(d, ws);
  const times = Array.isArray(d.intro_word_times) ? (d.intro_word_times as number[]) : null;
  const pic = (d.hook_images as Dict[] | undefined)?.[0];
  const picWord = pic && typeof pic.word === "string" ? wordKey(pic.word) : null;
  if (!ws.length) return <p className="text-[14px] text-faint">Type the hook above.</p>;
  const setKey = (k: string, on: boolean) => {
    const s = new Set(keys);
    if (on) s.add(k);
    else s.delete(k);
    const ordered = [...new Set(ws.map(wordKey).filter((w) => s.has(w)))];
    onChange(set(d, "hook_accent", ordered.length === 1 ? ordered[0] : ordered));
  };
  const setPicWord = (w: string | null) => {
    let imgs = ((d.hook_images as Dict[] | undefined) ?? []).map((x) => ({ ...x }));
    if (!imgs.length) {
      if (w === null) return;
      imgs = [{ size: 260 }];
    }
    if (w) imgs[0].word = w;
    else delete imgs[0].word;
    onChange(set(d, "hook_images", imgs));
  };
  const guess = () => {
    const dur = voiceSecs || 2;
    return ws.map((_, i) => Math.round(((i / ws.length) * dur * 0.9) * 100) / 100);
  };
  return (
    <Section
      aside={
        times ? (
          <button type="button" className={textButton} onClick={() => onChange(set(d, "intro_word_times", undefined))}>
            Time automatically
          </button>
        ) : (
          <button type="button" className={textButton} onClick={() => onChange(set(d, "intro_word_times", guess()))}>
            Set times by hand
          </button>
        )
      }
      title="Words"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-x-7 gap-y-1.5 text-[14px]">
        <span className="text-[12px] font-semibold text-muted">Word</span>
        <span className="text-[12px] font-semibold text-muted">Appears at</span>
        <span className="text-[12px] font-semibold text-muted">Key word</span>
        <span className="text-[12px] font-semibold text-muted">Picture</span>
        {ws.map((w, i) => {
          const k = wordKey(w);
          const key = keys.has(k);
          return (
            <div key={i} className="contents">
              <span className={`truncate ${key ? "font-bold text-pink" : "text-ink"}`}>{key ? w.toUpperCase() : w}</span>
              {times && i < times.length ? (
                <NumberInput
                  value={times[i]}
                  min={0}
                  max={30}
                  step={0.05}
                  unit="s"
                  onChange={(v) => onChange(set(d, "intro_word_times", times.map((t, j) => (j === i ? Math.round(v * 100) / 100 : t))))}
                />
              ) : (
                <span className="text-faint">auto</span>
              )}
              <Check checked={key} onChange={(on) => setKey(k, on)} />
              <Check checked={picWord === k} onChange={(on) => setPicWord(on ? k : null)} />
            </div>
          );
        })}
      </div>
      {!times && <p className="text-[13px] text-faint">Times are found from the voice&apos;s loudness. Set them by hand if they&apos;re off.</p>}
    </Section>
  );
}

// ------------------------------------------------------------------------------------------ voice
const NOTE_NAMES: [number, string][] = [
  [0.0625, "1/64"], [1 / 12, "1/32 triplet"], [0.125, "1/32"], [1 / 6, "1/16 triplet"], [0.1875, "dotted 1/32"], [0.25, "1/16"],
  [1 / 3, "1/8 triplet"], [0.375, "dotted 1/16"], [0.5, "1/8"], [2 / 3, "1/4 triplet"], [0.75, "dotted 1/8"], [1, "1/4"],
];

function Voice({ d, info, onChange }: { d: Dict; info: Info; onChange: (d: Dict) => void }) {
  const files = useStudio();
  const path = str(d, "intro_voice");
  const spectrum = useSpectrum(d, files);
  const [showEQ, setShowEQ] = useStored("showVoiceEQ", false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploaded, setUploaded] = useState<[string, string][]>([]);
  const who = (p: string) => {
    const file = p.slice(p.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "").toLowerCase();
    return file.split("how to")[0].trim();
  };
  const options: [string, string][] = [
    ...(path ? [] : [["", "Found from the hook"] as [string, string]]),
    ...info.voices.map((v) => [v.path, who(v.path) ? `${v.text} (${who(v.path)})` : v.text] as [string, string]),
    ...uploaded,
    ...(path && !info.voices.some((v) => v.path === path) && !uploaded.some(([p]) => p === path) ? [[path, path.slice(path.lastIndexOf("/") + 1)] as [string, string]] : []),
  ];
  const hits = num(d, "voice_stutter", 0);
  const crush = num(d, "voice_crush", 0);
  const pitch = num(d, "voice_pitch", 0);
  const beats = num(d, "voice_stutter_beats", 0.25);
  const fxKeys = ["voice_pitch", "voice_pitch_tape", "voice_crush", "voice_crush_on", "voice_stutter", "voice_stutter_beats"];
  const noteName = (v: number) => {
    const n = NOTE_NAMES.find(([b]) => Math.abs(b - v) < 1e-4);
    if (n) return n[1];
    const lo = [...NOTE_NAMES].reverse().find(([b]) => b < v);
    const hi = NOTE_NAMES.find(([b]) => b > v);
    return lo && hi ? `${lo[1]} → ${hi[1]}` : "";
  };
  return (
    <>
      <Section title="Line">
        <Field label="Voice line">
          <div className="flex flex-wrap items-center gap-3">
            <Select value={path} options={options} onChange={(v) => onChange(set(d, "intro_voice", v || undefined))} />
            <button type="button" className="h-10 rounded-full bg-field px-4 text-[14px] font-medium text-ink hover:bg-black/[0.08]" onClick={() => fileInput.current?.click()}>
              Your own…
            </button>
            <VoicePlay />
            <input
              ref={fileInput}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                const p = await files.upload(f.name, f);
                setUploaded((u) => [...u, [p, f.name]]);
                onChange(set(d, "intro_voice", p));
              }}
            />
          </div>
        </Field>
        <Field label="Voice volume">
          <Slider value={num(d, "voice_db", 0)} min={-12} max={12} step={0.5} def={0} unit="dB" onChange={(v) => onChange(set(d, "voice_db", v || undefined))} />
        </Field>
      </Section>

      <Section
        title="Effects"
        aside={
          fxKeys.some((k) => d[k] !== undefined) && (
            <button type="button" className={textButton} onClick={() => onChange(Object.fromEntries(Object.entries(d).filter(([k]) => !fxKeys.includes(k))))}>
              Clear
            </button>
          )
        }
      >
        <Field label="Pitch" help={pitch === 0 ? "Semitones up or down. Decimals are cents: 0.5 is a quarter tone." : undefined}>
          <Slider value={pitch} min={-12} max={12} step={0.1} def={0} unit="st" onChange={(v) => onChange(set(d, "voice_pitch", v ? Math.round(v * 10) / 10 : undefined))} />
        </Field>
        {pitch !== 0 && (
          <Field label="Timing" help={d.voice_pitch_tape ? "Like speeding up a tape: higher is shorter and faster." : undefined}>
            <Segments value={d.voice_pitch_tape === true} options={[[false, "Keep timing"], [true, "Tape speed"]]} onChange={(v) => onChange(set(d, "voice_pitch_tape", v || undefined))} />
          </Field>
        )}
        <Field label="Stutter" help="The start of the line, repeated on the beat before it plays: “h-h-h-how to make”. 0 is off.">
          <NumberInput value={hits} min={0} max={12} unit={hits === 1 ? "hit" : "hits"} onChange={(v) => onChange(set(d, "voice_stutter", v ? Math.round(v) : undefined))} />
        </Field>
        {hits > 0 && (
          <Field label="Each hit" help="Anything from a 64th to a quarter note. It clicks onto the usual lengths.">
            <Slider
              value={Math.log2(Math.min(1, Math.max(0.0625, beats)))}
              min={-4}
              max={0}
              step={0.005}
              def={-2}
              format={() => `${noteName(beats)} · ${Math.round((beats * 60000) / info.tempo)} ms`}
              onChange={(p) => {
                if (p === undefined) return onChange(set(d, "voice_stutter_beats", undefined));
                const v = Math.pow(2, p);
                const snap = NOTE_NAMES.find(([b]) => Math.abs(Math.log2(v / b)) < 0.035);
                const b = snap ? snap[0] : Math.round(v * 1000) / 1000;
                onChange(set(d, "voice_stutter_beats", Math.abs(b - 0.25) < 1e-6 ? undefined : b));
              }}
            />
          </Field>
        )}
        <Field label="Bitcrush" help="Fewer bits and a lower sample rate: gritty at 30%, a broken toy at 100%.">
          <Slider value={Math.round(crush * 100)} min={0} max={100} step={1} def={0} unit="%" onChange={(v) => onChange(set(d, "voice_crush", v && v >= 0.5 ? Math.round(v) / 100 : undefined))} />
        </Field>
        {crush > 0 && hits > 0 && (
          <Field label="Crush">
            <Segments value={str(d, "voice_crush_on", "all")} options={[["all", "Whole line"], ["stutter", "Just the stutter"]]} onChange={(v) => onChange(set(d, "voice_crush_on", v === "all" ? undefined : v))} />
          </Field>
        )}
      </Section>

      <Folded title="EQ" open={showEQ} onOpen={setShowEQ} changed={eqChanged(d)}>
        <VoiceEQ d={d} onChange={onChange} spectrum={spectrum} />
      </Folded>
    </>
  );
}

/** plays the voice line with its effects, as the video has it */
function VoicePlay() {
  const files = useStudio();
  const b = usePlayButton("voice", files.voice);
  return (
    <>
      <button
        type="button"
        className="inline-flex h-10 items-center gap-2 rounded-full bg-field pr-4 pl-3.5 text-[14px] font-medium text-ink hover:bg-black/[0.08] disabled:opacity-70"
        disabled={b.making}
        onClick={b.toggle}
      >
        {b.making ? (
          <span className="size-3 animate-spin rounded-full border-[1.5px] border-ink/25 border-t-ink" />
        ) : b.playing ? (
          <svg viewBox="0 0 12 12" className="size-3" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1" /></svg>
        ) : (
          <svg viewBox="0 0 12 12" className="size-3" fill="currentColor"><path d="M3 1.8v8.4a.6.6 0 0 0 .9.5l7-4.2a.6.6 0 0 0 0-1L3.9 1.3a.6.6 0 0 0-.9.5z" /></svg>
        )}
        {b.playing ? "Stop" : "Play"}
      </button>
      {b.error && <span className="text-[13px] text-pink-deep">{b.error}</span>}
    </>
  );
}

const SHAPE_KEYS = ["intro_text", "intro_voice", "voice_pitch", "voice_pitch_tape", "voice_crush", "voice_crush_on", "voice_stutter", "voice_stutter_beats"];

/** the voice line's spectrum going into the EQ (drawn behind its curve), when the line or its effects change */
function useSpectrum(d: Dict, files: Studio) {
  const key = JSON.stringify(SHAPE_KEYS.map((k) => d[k] ?? null));
  const [got, setGot] = useState<{ key: string; db: number[] } | null>(null);
  useEffect(() => {
    let gone = false;
    const t = setTimeout(() => {
      files
        .voiceSpectrum()
        .then((s) => !gone && setGot({ key, db: s.db }))
        .catch(() => {});
    }, 400);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [key, files]);
  return got?.db;
}

// ------------------------------------------------------------------------------------------ key word & picture
function Look({ d, top, onChange, onTop }: { d: Dict; top: Dict; onChange: (d: Dict) => void; onTop: (t: Dict) => void }) {
  const files = useStudio();
  const img = (d.hook_images as Dict[] | undefined)?.[0];
  const imgInput = useRef<HTMLInputElement>(null);
  const fontInput = useRef<HTMLInputElement>(null);
  const preview = useFileURL(img && typeof img.path === "string" ? img.path : "", files);
  const font = str(d, "hook_font");
  const accent = str(top, "accent", DEFAULT_ACCENT);
  const hook = str(coloursOf(top), "hook"); // (a hook of its own colour: a tint of that)
  const rgb = Array.isArray(d.hook_color) ? (d.hook_color as number[]) : null;
  const hex = rgb ? `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}` : tint(hook || accent, hook ? "" : str(top, "look"));
  return (
    <>
    <Section title="Key word">
      <Field label="Font" help={font ? undefined : "The video's own type. Add a .ttf or .otf for your own."}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[14px] text-ink">{font ? font.slice(font.lastIndexOf("/") + 1) : "Default"}</span>
          <button type="button" className={textButton} onClick={() => fontInput.current?.click()}>
            {font ? "Change" : "Your own font…"}
          </button>
          {font && (
            <button type="button" className={textButton} onClick={() => onChange(set(d, "hook_font", undefined))}>
              Default
            </button>
          )}
          <input
            ref={fontInput}
            type="file"
            accept=".ttf,.otf"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) onChange(set(d, "hook_font", await files.upload(f.name, f)));
            }}
          />
        </div>
      </Field>
      <Field label="Colour">
        <div className="flex h-10 items-center gap-4">
          <label className="relative size-8 cursor-pointer overflow-hidden rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.1)]" style={{ background: hex }}>
            <input
              type="color"
              className="absolute inset-0 cursor-pointer opacity-0"
              value={hex}
              onChange={(e) => {
                const v = e.target.value;
                onChange(set(d, "hook_color", [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16))));
              }}
            />
          </label>
          {rgb && (
            <button type="button" className={textButton} onClick={() => onChange(set(d, "hook_color", undefined))}>
              Reset
            </button>
          )}
        </div>
      </Field>
    </Section>
    <Section title="Words">
      <Field label="Size">
        <SizeSlider d={top} part={SIZE.hook} onChange={onTop} />
      </Field>
      <Field label="Colour" help="The whole video's hook (Look & settings, Colours).">
        <PartColour d={top} part="hook" fallback={accent} onChange={onTop} />
      </Field>
    </Section>
    <Section title="Picture">
      <Field label="Picture" help={img ? undefined : "A transparent PNG that pops in on a word of the hook."}>
        <div className="flex flex-wrap items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local file's blob URL */}
          {preview && <img src={preview} alt="" className="size-14 rounded-[10px] bg-field object-contain" />}
          <button type="button" className="h-10 rounded-full bg-field px-4 text-[14px] font-medium text-ink hover:bg-black/[0.08]" onClick={() => imgInput.current?.click()}>
            {img?.path ? "Change…" : "Choose image…"}
          </button>
          {img && (
            <button type="button" className={textButton} onClick={() => onChange(set(d, "hook_images", undefined))}>
              Remove
            </button>
          )}
          <input
            ref={imgInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              const p = await files.upload(f.name, f);
              let imgs = ((d.hook_images as Dict[] | undefined) ?? []).map((x) => ({ ...x }));
              if (!imgs.length) imgs = [{ size: 260, word: wordKey(words(d).at(-1) ?? "") }];
              imgs[0].path = p;
              onChange(set(d, "hook_images", imgs));
            }}
          />
        </div>
      </Field>
      {img && (
        <Field label="Size">
          <Slider
            value={num(img, "size", 260)}
            min={80}
            max={700}
            step={10}
            def={260}
            unit="px"
            onChange={(v) => onChange(set(d, "hook_images", [{ ...img, size: v ?? 260 }, ...((d.hook_images as Dict[]).slice(1))]))}
          />
        </Field>
      )}
    </Section>
    </>
  );
}

/** the key word's colour when the hook doesn't set one: a lighter tint of the accent (style.set_look) */
function tint(accent: string, look: string) {
  const h = accent.replace("#", "");
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (look === "mono") return accent;
  if (accent.toLowerCase() === "#ff2d6f") return "#ff80a8";
  return `#${c.map((v) => Math.round(v + (255 - v) * 0.395).toString(16).padStart(2, "0")).join("")}`;
}

// ------------------------------------------------------------------------------------------ into the drop
function Drop({ d, info, voiceSecs, onChange }: { d: Dict; info: Info; voiceSecs?: number; onChange: (d: Dict) => void }) {
  const beat = 60 / Math.max(1, info.tempo);
  const voice = voiceSecs ?? 0;
  const pre = num(d, "pre_roll", 0.25);
  const auto = d.drop_gap === undefined;
  const secs = num(d, "intro_seconds", 0);
  const gap = secs > 0 ? Math.max(0, secs - voice) : voice === 0 ? Math.max(1.5, pre) : !auto ? Math.max(0, num(d, "drop_gap", 0)) : Math.max(0.19, pre - 0.15);
  const keys = ["drop_gap", "pre_curve", "pre_db", "pre_duck"];
  const curve = num(d, "pre_curve", 1.6);
  const inVoice = -pre + (voice + gap);
  const where = !voice
    ? ""
    : inVoice < -0.01
      ? `, ${(-inVoice).toFixed(1)} s before the voice`
      : inVoice < voice
        ? `, ${inVoice.toFixed(1)} s into the voice`
        : `, ${(inVoice - voice).toFixed(1)} s after the voice`;
  return (
    <Section
      title="Into the drop"
      aside={
        keys.some((k) => d[k] !== undefined) && (
          <button type="button" className={textButton} onClick={() => onChange(Object.fromEntries(Object.entries(d).filter(([k]) => !keys.includes(k))))}>
            Reset
          </button>
        )
      }
    >
      <p className="text-[14px] text-muted">
        The song comes in {pre.toFixed(2)} s before the drop{where}.
      </p>
      <Field label="Pre-drop" help="How much of the song before the first scene plays, building into the drop.">
        <NumberInput
          value={Math.round((pre / beat) * 4) / 4}
          min={0}
          max={64}
          step={0.25}
          unit="beats"
          onChange={(v) => {
            let s = d;
            if (auto) s = set(s, "drop_gap", Math.round(gap * 1000) / 1000); // the voice stays put
            onChange(set(s, "pre_roll", Math.round(v * beat * 1000) / 1000));
          }}
        />
      </Field>
      <Field label="Voice ends" help={auto ? "Before the drop. Automatic: just long enough for the song to come in under the end of the voice." : "Before the drop."}>
        <div className="flex flex-wrap items-center gap-4">
          <NumberInput
            value={Math.round((gap / beat) * 4) / 4}
            min={0}
            max={32}
            step={0.25}
            unit="beats"
            onChange={(v) => onChange(set(d, "drop_gap", Math.round(Math.max(0, v) * beat * 1000) / 1000))}
          />
          {auto ? (
            <span className="text-[13px] text-faint">auto</span>
          ) : (
            <button type="button" className={textButton} onClick={() => onChange(set(d, "drop_gap", undefined))}>
              Automatic
            </button>
          )}
        </div>
      </Field>
      <Field label="Starts from">
        <Slider
          value={num(d, "pre_db", -48)}
          min={-48}
          max={0}
          step={0.5}
          def={-48}
          format={(v) => (v <= -47.9 ? "silence" : `${v.toFixed(1)} dB`)}
          onChange={(v) => onChange(set(d, "pre_db", v === undefined || v <= -47.9 ? undefined : Math.round(v * 2) / 2))}
        />
      </Field>
      <Field label="Fade shape" help="Early: loud soon after it comes in. Late: stays low and swells into the drop.">
        <Slider
          value={Math.log(curve) / Math.log(4)}
          min={-1}
          max={1}
          step={0.01}
          def={Math.log(1.6) / Math.log(4)}
          format={(p) => {
            const c = Math.pow(4, p);
            return c < 0.8 ? "early" : c <= 1.25 ? "even" : c < 2.2 ? "late" : "very late";
          }}
          onChange={(p) => {
            if (p === undefined) return onChange(set(d, "pre_curve", undefined));
            const c = Math.round(Math.pow(4, p) * 20) / 20;
            onChange(set(d, "pre_curve", Math.abs(c - 1.6) < 0.001 ? undefined : c));
          }}
        />
      </Field>
      <Field label="Under the voice" help="Dips the song while the voice speaks, so you can bring it up without burying the hook.">
        <Slider value={num(d, "pre_duck", 0)} min={0} max={18} step={0.5} def={0} unit="dB" onChange={(v) => onChange(set(d, "pre_duck", v || undefined))} />
      </Field>
    </Section>
  );
}
