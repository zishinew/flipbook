/* The plan, as the editor holds it: the same split the Mac app makes (mac/Sources/Flipbook/Studio.swift).
   The intro's keys live apart from the scenes and go on the first scene in the video when the plan is
   rendered; the plan's own settings ("top") are everything but the scenes. */
import type { Dict, Info, Plan } from "./web-render";

export const INTRO_KEYS = new Set([
  "intro_text", "intro_voice", "pre_roll", "intro_word_times", "hook_accent", "hook_images", "hook_font",
  "hook_color", "voice_gain", "voice_db", "intro_seconds", "voice_crush", "voice_crush_on", "voice_stutter",
  "voice_stutter_beats", "voice_pitch", "voice_pitch_tape", "voice_eq", "drop_gap", "pre_curve", "pre_db",
  "pre_duck", "intro_overlays",
  // older plans' voice EQ
  "voice_low_db", "voice_mid_db", "voice_mid_hz", "voice_high_db", "voice_low_cut", "voice_high_cut",
]);

const pick = (d: Dict, keep: (k: string) => boolean): Dict =>
  Object.fromEntries(Object.entries(d).filter(([k]) => keep(k)));

/** the parts of the page whose size can be set: "<part>_scale" in the plan (every scene) or in a scene
 *  (just it), over the usual size; min and max in percent (fltut/views.py SIZES) */
export type Part = { key: string; label: string; min: number; max: number };
export const SIZE = {
  hook: { key: "hook_scale", label: "Hook", min: 50, max: 150 },
  title: { key: "title_scale", label: "Title", min: 50, max: 200 },
  credit: { key: "credit_scale", label: "Credit", min: 50, max: 200 },
  screen: { key: "screen_scale", label: "Screen", min: 60, max: 140 },
  box: { key: "box_scale", label: "Waveform box", min: 40, max: 190 },
} satisfies Record<string, Part>;
export const SIZES: Part[] = [SIZE.hook, SIZE.title, SIZE.credit, SIZE.screen, SIZE.box];

/** the parts of the page that can have their own colour: "colors": {"<part>": "#rrggbb"} in the plan
 *  (every scene) or in a scene (just it); unset, the video's colour (fltut/views.py COLOR_PARTS) */
export type ColourPart = { key: string; label: string; help?: string };
export const COLOUR = {
  hook: { key: "hook", label: "Hook", help: "The hook's words. The key word is a lighter shade of it, unless it has its own." },
  title: { key: "title", label: "Title" },
  credit: { key: "credit", label: "Credit" },
  screen: { key: "screen", label: "Screen", help: "The playlist, piano roll or waveform, its playhead and what's playing." },
  box: { key: "box", label: "Waveform box" },
  flower: { key: "flower", label: "Sakura", help: "The flower next to the title, and the hook's." },
} satisfies Record<string, ColourPart>;
export const COLOURS: ColourPart[] = [COLOUR.hook, COLOUR.title, COLOUR.credit, COLOUR.screen, COLOUR.box, COLOUR.flower];
/** d's own part colours */
export const coloursOf = (d: Dict): Dict =>
  d.colors && typeof d.colors === "object" && !Array.isArray(d.colors) ? (d.colors as Dict) : {};

/** your defaults for new projects: the Look & settings page's settings (not the project's files), as
 *  the Mac app's Template */
export const TEMPLATE_KEYS = [
  "type", "accent", "colors", "look", "boil", "peek_eye", "peek_size", "master", "gap", "fade", "fade_in", "fps", "x264_preset", "crf",
  ...SIZES.map((p) => p.key),
];
export const templateOf = (top: Dict): Dict => pick(top, (k) => TEMPLATE_KEYS.includes(k));
export const sameTemplate = (a: Dict, b: Dict): boolean =>
  TEMPLATE_KEYS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

/** a new plan's settings, with your defaults in place of Flipbook's */
export function withTemplate(plan: Plan, t: Dict | undefined): Plan {
  if (!t) return plan;
  const out: Dict = { ...plan };
  for (const k of TEMPLATE_KEYS) {
    if (t[k] === undefined) delete out[k];
    else out[k] = t[k];
  }
  return out as Plan;
}

export type SceneItem = { id: string; d: Dict };
export type Draft = { top: Dict; intro: Dict; scenes: SceneItem[] };

let ids = 0;
const newId = () => `s${++ids}`;

export function fromPlan(plan: Plan): Draft {
  const { scenes, ...top } = plan;
  const raw = scenes ?? [];
  let first = raw.findIndex((s) => s.intro_text !== undefined);
  if (first < 0) first = raw.findIndex((s) => !s.skip);
  return {
    top,
    intro: first >= 0 ? pick(raw[first], (k) => INTRO_KEYS.has(k)) : {},
    scenes: raw.map((s) => ({ id: newId(), d: pick(s, (k) => !INTRO_KEYS.has(k)) })),
  };
}

export function toPlan(draft: Draft): Plan {
  const sc = draft.scenes.map((s) => pick(s.d, (k) => !INTRO_KEYS.has(k)));
  let i = sc.findIndex((s) => !s.skip);
  if (i < 0 && sc.length) i = 0;
  if (i >= 0) sc[i] = { ...sc[i], ...draft.intro };
  return { ...draft.top, scenes: sc } as Plan;
}

/** the kinds of video a plan starts as (fltut/plan.py TYPES, "type" in the plan) */
export const VIDEO_TYPES: [string, string][] = [["tutorial", "Tutorial"], ["buildup", "Build-up"], ["showcase", "Showcase"]];
export const videoType = (t: unknown): string => (VIDEO_TYPES.some(([k]) => k === t) ? (t as string) : "tutorial");
export function videoTypeHelp(t: unknown): string {
  switch (videoType(t)) {
    case "buildup": return "The hook, then the sounds stacking up one by one with no gaps, into the whole beat.";
    case "showcase": return "The hook, then the playlist of the part of the song, the whole beat playing.";
    default: return "The hook, then each instrument, loop and the drums on its own, then the whole beat.";
  }
}

/** what it is, in a line (setting up a project; as the Mac app's VideoType.blurb) */
export function videoTypeBlurb(t: string): string {
  switch (t) {
    case "buildup": return "The sounds stack up one by one, with no gaps, into the whole beat.";
    case "showcase": return "The beat playing, over FL's playlist.";
    default: return "Each instrument, loop and the drums on its own, then the whole beat.";
  }
}
/** what the part of the song is for, in this kind of video */
export function sectionHelp(t: unknown): string {
  switch (videoType(t)) {
    case "buildup": return "The sounds stack up from these bars, so pick where everything plays: usually the drop.";
    case "showcase": return "The video plays these bars: usually the drop.";
    default: return "Each instrument, loop and the drums gets its scene from these bars, so pick where everything plays: usually the drop.";
  }
}

/** what scene `id` plays: its own sounds, plus (when it stacks) everything the scene before it in the
 *  video plays (fltut/plan.py stacked_audio) */
export function playingAudio(draft: Draft, id: string): unknown {
  const inc = draft.scenes.filter((s) => !s.d.skip);
  const i = inc.findIndex((s) => s.id === id);
  if (i < 0) return draft.scenes.find((s) => s.id === id)?.d.audio;
  const stacked = (k: number): unknown => {
    const own = inc[k].d.audio ?? "mix";
    if (k === 0 || inc[k].d.stack !== true || !Array.isArray(own)) return own;
    const under = stacked(k - 1);
    if (under === "mix") return "mix";
    if (!Array.isArray(under)) return own;
    return [...new Set([...(own as number[]), ...(under as number[])])].sort((a, b) => a - b);
  };
  return stacked(i);
}

/** a scene as it plays on its own (a preview): with what it stacks on, and nothing that joins it to others */
export function alone(draft: Draft, id: string, d: Dict): Dict {
  const out: Dict = { ...d, audio: playingAudio(draft, id) };
  if (out.audio === undefined) delete out.audio;
  delete out.stack;
  return out;
}

/** the plan of a quick clip for the preview to play (as the Mac app's previewPlan): one scene on its
 *  own, or ("intro") the hook into the first scene in the video. Quick: as fast as it can be made
 *  (720p, 30 fps; see QUICK_SCALE in render.py). */
export function clipPlan(draft: Draft, target: string): Plan | null {
  const item = target === "intro" ? (draft.scenes.find((s) => !s.d.skip) ?? draft.scenes[0]) : draft.scenes.find((s) => s.id === target);
  if (!item) return null;
  const own = target === "intro" ? item.d : alone(draft, item.id, item.d);
  const scene: Dict = { ...pick(own, (k) => !INTRO_KEYS.has(k)), ...(target === "intro" ? draft.intro : {}) };
  delete scene.skip;
  delete scene.seamless;
  const top: Dict = { ...draft.top, fps: 30, quick: true };
  return { ...top, scenes: [scene] } as Plan;
}

// ------------------------------------------------------------------------------------------ reading
export const num = (d: Dict, k: string, def: number): number => (typeof d[k] === "number" ? (d[k] as number) : def);
export const str = (d: Dict, k: string, def = ""): string => (typeof d[k] === "string" ? (d[k] as string) : def);
export const ints = (d: Dict, k: string): number[] | null =>
  Array.isArray(d[k]) ? (d[k] as unknown[]).filter((x): x is number => typeof x === "number") : null;
export const flag = (d: Dict, k: string, def = false): boolean => (typeof d[k] === "boolean" ? (d[k] as boolean) : def);

/** d with k set; undefined removes it */
export function set(d: Dict, k: string, v: unknown): Dict {
  const out = { ...d };
  if (v === undefined) delete out[k];
  else out[k] = v;
  return out;
}

export const kindName: Record<string, string> = { playlist: "Playlist", pianoroll: "Piano roll", waveform: "Sample" };

export const sceneTitle = (d: Dict) => str(d, "title").replace(/\s*\n\s*/g, " ") || "untitled";

// ------------------------------------------------------------------------------------------ the scene list
export function newScene(kind: string, info: Info, startBar = 0): SceneItem {
  let d: Dict = { kind, title: "new scene", subtitle: "", start_bar: startBar, bars: kind === "playlist" ? 8 : 4 };
  if (kind === "pianoroll") {
    const p = info.patterns[0];
    d = { ...d, pattern: p?.id ?? 1, channels: p?.channels ?? [], audio: p?.channels ?? [] };
    if (p) d.title = p.name.toLowerCase();
  } else if (kind === "waveform") {
    const ch = info.channels.find((c) => c.role === "loop") ?? info.channels[0];
    d = { ...d, channel: ch?.index ?? 0, label: ch?.name ?? "", audio: ch ? [ch.index] : [], title: "the loop" };
  } else {
    d = { ...d, audio: "mix", tracks: "all", visualizer: true, flower: false };
  }
  return { id: newId(), d };
}

export function duplicate(s: SceneItem): SceneItem {
  return { id: newId(), d: { ...structuredClone(s.d), title: `${str(s.d, "title")} copy` } };
}

/** rough running time of the video, before rendering */
export function estimateSeconds(draft: Draft, info: Info): number {
  const gap = num(draft.top, "gap", 0.4);
  let t = 0;
  draft.scenes
    .filter((s) => !s.d.skip)
    .forEach((s, n) => {
      t += num(s.d, "bars", 4) * info.sec_per_bar;
      if (n === 0 && draft.intro.intro_text !== undefined) t += 3;
      else if (!s.d.seamless) t += num(s.d, "gap", gap);
    });
  return t;
}

// ------------------------------------------------------------------------------------------ project helpers
export const channelName = (info: Info, i: number) => info.channels.find((c) => c.index === i)?.name ?? `Channel ${i + 1}`;

/** a playlist track's name, or (FL's default "Track 7") what plays on it */
export function trackLabel(info: Info, t: Info["tracks"][number]): string {
  if (!/^Track \d+$/.test(t.name)) return t.name;
  const names = t.channels.map((c) => channelName(info, c));
  return names.length ? names.join(" + ") : t.name;
}

export const playsIn = (c: Info["channels"][number], start: number, bars: number) =>
  (c.plays ?? []).some(([a, b]) => b > start && a < start + bars);

/** how many bars of start..start+bars the playlist plays pattern `id` in */
export function playing(info: Info, id: number, start: number, bars: number): number {
  let n = 0;
  for (const t of info.tracks)
    for (const [a, b, , p] of t.clips) if (p === id) n += Math.max(0, Math.min(b, start + bars) - Math.max(a, start));
  return n;
}

/** the patterns a piano roll scene shows, top to bottom ("patterns", else the one "pattern") */
export function scenePatterns(d: Dict): number[] {
  const a = ints(d, "patterns");
  if (a && a.length) return a;
  return typeof d.pattern === "number" ? [d.pattern] : [];
}

/** writes them back: "pattern" is always the first (older plans read that), "patterns" only for several */
export function storePatterns(d: Dict, list: number[]): Dict {
  const seen = new Set<number>();
  const u = list.filter((x) => !seen.has(x) && seen.add(x));
  if (!u.length) return d;
  return set(set(d, "pattern", u[0]), "patterns", u.length > 1 ? u : undefined);
}

/** A sound just ticked that plays nowhere in the scene's bars moves the bars to the first place it
 *  plays (onto the start of the 4-bar phrase it falls in, when that still holds it). */
export function moveToNewSounds(d: Dict, before: number[], info: Info): Dict {
  const now = ints(d, "audio");
  if (!now) return d;
  const added = now.filter((x) => !before.includes(x)).map((i) => info.channels.find((c) => c.index === i)!).filter(Boolean);
  const start = num(d, "start_bar", 0);
  const bars = num(d, "bars", 4);
  if (!added.length || added.some((c) => playsIn(c, start, bars))) return d;
  const firsts = added.map((c) => c.plays?.[0]?.[0]).filter((x): x is number => x !== undefined);
  if (!firsts.length) return d;
  const first = Math.min(...firsts);
  const phrase = Math.floor(first / 4) * 4;
  let to = first < phrase + bars ? phrase : Math.floor(first);
  to = Math.max(0, Math.min(to, Math.max(0, Math.ceil(info.song_bars) - bars)));
  return to === start ? d : set(d, "start_bar", to);
}

/** A piano roll scene's patterns follow the sounds it plays: each one with notes shows the pattern of
 *  its the playlist plays most in the scene's bars (else its busiest); patterns none of whose sounds
 *  play any more go. A pattern already showing a sound stays, unless the bars moved off it. */
export function followSounds(d: Dict, info: Info, barsMoved: boolean): Dict {
  const chosen = ints(d, "audio");
  if (str(d, "kind") !== "pianoroll" || !chosen || !chosen.length) return d;
  const start = num(d, "start_bar", 0);
  const bars = num(d, "bars", 4);
  const pat = (id: number) => info.patterns.find((p) => p.id === id);
  const plays = (id: number) => playing(info, id, start, bars);
  const before = scenePatterns(d);
  const list = before.filter((id) => pat(id)?.channels.some((c) => chosen.includes(c)));
  for (const ch of chosen) {
    const mine = info.patterns.filter((p) => p.channels.includes(ch));
    if (!mine.length) continue;
    const better = (b: (typeof mine)[number], a: (typeof mine)[number]) =>
      plays(b.id) > plays(a.id) || (plays(b.id) === plays(a.id) && (b.notes ?? 0) > (a.notes ?? 0));
    const best = mine.reduce((a, b) => (better(b, a) ? b : a));
    const i = list.findIndex((id) => pat(id)?.channels.includes(ch));
    if (i >= 0) {
      if (barsMoved && list[i] !== best.id && plays(list[i]) === 0 && plays(best.id) > 0) list[i] = best.id;
    } else list.push(best.id);
  }
  if (!list.length) return d;
  let out = storePatterns(d, list);
  const shown = new Set(scenePatterns(out).flatMap((id) => pat(id)?.channels ?? []));
  const notes = chosen.filter((c) => shown.has(c));
  if (notes.length) out = set(out, "channels", notes);
  // a title that was just the old pattern's name follows it
  const after = scenePatterns(out);
  if (before.length === 1 && after.length === 1 && before[0] !== after[0]) {
    const o = pat(before[0]);
    const n = pat(after[0]);
    if (o && n && str(out, "title").toLowerCase() === o.name.toLowerCase()) out = set(out, "title", n.name.toLowerCase());
  }
  return out;
}

/** a scene changed by the editor: a piano roll's patterns follow its sounds and bars, as in the Mac app */
export function settle(before: Dict, after: Dict, info: Info): Dict {
  const moved0 = before.start_bar !== after.start_bar || before.bars !== after.bars;
  let d = after;
  let moved = moved0;
  if (JSON.stringify(before.audio) !== JSON.stringify(after.audio)) {
    const m = moveToNewSounds(d, ints(before, "audio") ?? [], info);
    if (m !== d) moved = true;
    d = m;
  } else if (!moved0) return after;
  return followSounds(d, info, moved);
}
