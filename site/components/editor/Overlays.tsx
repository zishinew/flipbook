"use client";
/* Overlays over a scene or the hook (as Overlays.swift): GIFs, videos and pictures of your own, or the
   presets drawn in the colour (fltut/overlays.py). Pick one to set where and when it's up; drag it
   about on the preview. The visualizers (fltut/visualizers.py) are in the same list, shown in their own
   section. */
import { friendly } from "@/lib/friendly";
import { useEffect, useRef, useState } from "react";
import { TimeMap, barSpot } from "./TimeMap";
import type { Dict, Info } from "@/lib/web-render";
import { flag, num, set, str } from "@/lib/plan";
import { ColourPicker, PART_PRESETS } from "./SettingsEditor";
import { Check, Field, NumberInput, Segments, Select, Slider, textButton } from "./ui";
import { useStudio } from "./studio";

/** how far a label's lines run when it has no width of its own (fltut's Label.WRAP, over the frame) */
export const LABEL_WIDTH = 0.63;

/** a preset and where it starts out (keep in step with PRESETS in fltut/overlays.py) */
export type OverlayPreset = {
  name: string;
  label: string;
  w: number;
  x: number;
  y: number;
  aspect: number;
  blend?: string;
  enter?: string;
  feather?: number;
  particles?: boolean;
  /** a visualizer: drawn from the music */
  viz?: boolean;
  /** a visualizer's bars by default, and how many it can have */
  count?: number;
  lo?: number;
  hi?: number;
  /** footage (drawn in its own colours) */
  clip?: boolean;
};

export const PRESETS: OverlayPreset[] = [
  { name: "label", label: "Label", w: 0.3, x: 0.5, y: 0.72, aspect: 0.3 },
  { name: "sakura", label: "Sakura", w: 0.3, x: 0.8, y: 0.14, aspect: 1 },
  { name: "petals", label: "Falling petals", w: 1, x: 0.5, y: 0.5, aspect: 16 / 9, enter: "fade", particles: true },
  { name: "sparkles", label: "Sparkles", w: 0.5, x: 0.5, y: 0.3, aspect: 1, particles: true },
  { name: "hearts", label: "Hearts", w: 0.28, x: 0.78, y: 0.7, aspect: 1.5, particles: true },
  { name: "notes", label: "Music notes", w: 0.28, x: 0.22, y: 0.7, aspect: 1.5, particles: true },
  { name: "confetti", label: "Confetti", w: 1, x: 0.5, y: 0.5, aspect: 16 / 9, enter: "fade", particles: true },
  { name: "circle", label: "Circle it", w: 0.55, x: 0.5, y: 0.45, aspect: 0.62, enter: "fade" },
  { name: "arrow", label: "Arrow", w: 0.34, x: 0.3, y: 0.62, aspect: 0.5, enter: "fade" },
  { name: "underline", label: "Underline", w: 0.55, x: 0.5, y: 0.56, aspect: 0.2, enter: "fade" },
  { name: "burst", label: "Burst", w: 0.5, x: 0.5, y: 0.45, aspect: 1, enter: "cut" },
  { name: "vinyl", label: "Record", w: 0.26, x: 0.8, y: 0.84, aspect: 1 },
  { name: "blossoms", label: "Pink blossoms", w: 1.2, x: 0.5, y: 0.13, aspect: 406 / 720, blend: "multiply", enter: "fade", feather: 0.3, clip: true },
  { name: "white_blossoms", label: "White blossoms", w: 1.2, x: 0.5, y: 0.13, aspect: 406 / 720, blend: "multiply", enter: "fade", feather: 0.3, clip: true },
  { name: "sakura_clip", label: "Sakura branch", w: 1.2, x: 0.5, y: 0.13, aspect: 406 / 720, blend: "multiply", enter: "fade", feather: 0.3, clip: true },
  { name: "viz_wave", label: "Waveform box", w: 560 / 1080, x: 0.5, y: 0.17, aspect: 170 / 560, enter: "fade", viz: true },
  { name: "viz_bars", label: "Bars", w: 0.62, x: 0.5, y: 0.17, aspect: 0.4, enter: "fade", viz: true, count: 24, lo: 4, hi: 96 },
  { name: "viz_mirror", label: "Mirrored bars", w: 0.72, x: 0.5, y: 0.17, aspect: 0.32, enter: "fade", viz: true, count: 32, lo: 6, hi: 128 },
  { name: "viz_line", label: "Waveform line", w: 0.72, x: 0.5, y: 0.17, aspect: 0.26, enter: "fade", viz: true },
  { name: "viz_ring", label: "Ring", w: 0.34, x: 0.5, y: 0.16, aspect: 1, viz: true, count: 48, lo: 12, hi: 128 },
  { name: "viz_blocks", label: "Blocks", w: 0.46, x: 0.5, y: 0.17, aspect: 0.6, enter: "fade", viz: true, count: 12, lo: 3, hi: 32 },
];
const VIZ = PRESETS.filter((p) => p.viz);
const FILE: OverlayPreset = { name: "", label: "", w: 0.5, x: 0.5, y: 0.5, aspect: 1 };

export const presetOf = (src: string) => PRESETS.find((p) => p.name === src) ?? FILE;
export const isLabel = (o: Dict) => o.src === "label";
export const overlayTitle = (o: Dict) => {
  const src = str(o, "src");
  if (src === "label") {
    const t = str(o, "text").split("\n").join(" ");
    return t ? `\u201C${t}\u201D` : "Label";
  }
  return PRESETS.find((p) => p.name === src)?.label ?? src.slice(src.lastIndexOf("/") + 1);
};

/** a scene's (or the hook's) overlays; a bare string is a src */
export function overlayItems(d: Dict, key: string): Dict[] {
  const a = d[key];
  return Array.isArray(a) ? a.map((o) => (typeof o === "string" ? { src: o } : (o as Dict))) : [];
}

export function storeOverlays(d: Dict, key: string, list: Dict[]): Dict {
  const out = { ...d };
  if (list.length) out[key] = list;
  else delete out[key];
  return out;
}

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** where a new visualizer goes: its own spot over the title, else under the playlist, unless another
    visualizer (or the waveform box under the playlist) is there; else just under the last one */
function vizSpot(items: Dict[], base: OverlayPreset, underTaken: boolean): number {
  const tall = (w: number, p: OverlayPreset) => (w * p.aspect * 1080) / 1920;
  const h = tall(base.w, base);
  const boxes = items
    .filter((o) => !flag(o, "off") && presetOf(str(o, "src")).viz)
    .map((o) => {
      const p = presetOf(str(o, "src"));
      const w = num(o, "w", p.w);
      return { x: num(o, "x", p.x), y: num(o, "y", p.y), w, h: tall(w, p) };
    });
  const lastY = boxes.length ? boxes[boxes.length - 1].y : base.y;
  if (underTaken) boxes.push({ x: 0.5, y: 0.85, w: 560 / 1080, h: 170 / 1920 });
  const free = (y: number) => boxes.every((b) => Math.abs(b.y - y) >= (b.h + h) / 2 || Math.abs(b.x - base.x) >= (b.w + base.w) / 2);
  for (const y of [base.y, 0.86]) if (free(y)) return y;
  return r4(Math.min(0.95, lastY + 0.04));
}
const ACCEPT = "image/gif,image/png,image/jpeg,image/webp,image/apng,video/mp4,video/quicktime,video/webm,.gif,.png,.jpg,.jpeg,.webp,.apng,.mp4,.mov,.m4v,.webm";

export function OverlaysSection({
  d,
  dKey,
  hook,
  viz = false,
  info,
  picked,
  onPick,
  onChange,
  now,
  playhead,
  accent,
}: {
  d: Dict;
  /** the video's colour (Look & settings): a drawn overlay's own colour is kept apart from it */
  accent: string;
  /** "overlays", or "intro_overlays" on the hook */
  dKey: string;
  hook: boolean;
  /** where the preview is in this scene, in seconds (a new label starts there) */
  now?: () => number | null;
  /** what's on the preview of this scene, in seconds (the playhead over an overlay's time) */
  playhead?: () => number | null;
  /** the visualizers, or everything else */
  viz?: boolean;
  info: Info;
  picked: number | null;
  onPick: (i: number | null) => void;
  onChange: (d: Dict) => void;
}) {
  const studio = useStudio();
  const items = overlayItems(d, dKey);
  const store = (list: Dict[]) => onChange(storeOverlays(d, dKey, list));
  const update = (i: number, f: (o: Dict) => Dict) => store(items.map((o, k) => (k === i ? f(o) : o)));
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const replacing = useRef<number | null>(null);
  const have = new Set((info.overlay_presets ?? []).map((p) => p.name));
  const presets = PRESETS.filter((p) => have.has(p.name) && !!p.viz === viz);
  const shown = items.map((o, i) => [o, i] as const).filter(([o]) => !!presetOf(str(o, "src")).viz === viz);

  const add = (src: string) => {
    const base = presetOf(src);
    const o: Dict = src === "label" ? { src, text: "your words", x: base.x, y: base.y } : { src, x: base.x, y: base.y, w: base.w };
    const t = src === "label" && !hook ? now?.() : null;
    if (t && info.tempo > 0) {
      const b = Math.floor((t / (60 / info.tempo)) * 4 + 1e-6) / 4; // where the preview is, to the 16th (up by then)
      if (b > 0) o.at = b;
    }
    const last = items[items.length - 1];
    if (base === FILE && last && presetOf(str(last, "src")) === FILE) o.x = r4(Math.min(0.8, num(last, "x", 0.5) + 0.08));
    if (base.viz) o.y = vizSpot(items, base, !hook && str(d, "kind", "playlist") === "playlist" && flag(d, "visualizer"));
    store([...items, o]);
    onPick(items.length);
    setAdding(false);
  };

  const chooseFile = async (f: File) => {
    setError(null);
    setBusy(/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name) ? "Reading the video…" : "Adding…");
    try {
      const path = await studio.uploadOverlay(f.name, f);
      const i = replacing.current;
      if (i !== null) update(i, (o) => ({ ...o, src: path }));
      else add(path);
    } catch (e) {
      setError(friendly(e, "Couldn't use that file. Try a PNG, GIF or MP4."));
    } finally {
      setBusy(null);
      replacing.current = null;
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {!shown.length && (
        <p className="text-[14px] text-muted">
          {viz
            ? "Bars, rings and waves that move with the music. Add as many as you like, then drag them about on the preview."
            : `${hook ? "Labels, GIFs, videos and drawn loops over the hook." : "Labels, GIFs, videos and drawn loops over this scene, like the sakura."} Add one, then drag it about on the preview.`}
        </p>
      )}
      {shown.length > 0 && (
        <div className="overflow-hidden rounded-[16px] shadow-[0_0_0_1px_var(--color-hair)]">
          {shown.map(([o, i]) => (
            <OverlayRow
              key={i}
              o={o}
              i={i}
              hook={hook}
              zero={hook ? 0 : num(d, "start_bar", 0) * 4}
              bars={Math.max(0.25, num(d, "bars", 8))}
              placed={typeof d.start_bar === "number"}
              shown={playhead}
              onSettled={() => onPick(i)}
              accent={accent}
              info={info}
              picked={picked === i}
              onPick={() => onPick(picked === i ? null : i)}
              update={(f) => update(i, f)}
              onRemove={() => {
                store(items.filter((_, k) => k !== i));
                if (picked !== null) onPick(picked === i ? null : picked > i ? picked - 1 : picked);
              }}
              onDuplicate={() => {
                const base = presetOf(str(o, "src"));
                const c = { ...o, x: r4(num(o, "x", base.x) + 0.05), y: r4(num(o, "y", base.y) + 0.03) };
                store([...items.slice(0, i + 1), c, ...items.slice(i + 1)]);
                onPick(i + 1);
              }}
              onOtherFile={() => {
                replacing.current = i;
                file.current?.click();
              }}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={textButton} onClick={() => setAdding(!adding)} disabled={!!busy}>
          {adding ? "Cancel" : shown.length ? "+ Add another" : viz ? "+ Add a visualizer" : "+ Add a label or overlay"}
        </button>
        {busy && <span className="text-[13px] text-muted">{busy}</span>}
        {error && <span className="text-[13px] text-pink-deep">{error}</span>}
      </div>
      {adding && (
        <div className="flex flex-col gap-3 rounded-[16px] bg-field p-4">
          {!viz && <span className="text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">Drawn in the colour</span>}
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button key={p.name} type="button" className="flex h-9 items-center gap-2 rounded-full bg-white px-3 text-[13px] font-medium text-ink hover:bg-black/[0.04]" onClick={() => add(p.name)}>
                <PresetIcon name={p.name} className="size-4 text-pink" />
                {p.label}
              </button>
            ))}
          </div>
          {!viz && (
            <button
              type="button"
              className="h-9 self-start rounded-full bg-ink px-4 text-[13px] font-semibold text-white hover:bg-[#333]"
              onClick={() => {
                replacing.current = null;
                file.current?.click();
              }}
            >
              Your own GIF, video or picture…
            </button>
          )}
        </div>
      )}
      <input
        ref={file}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void chooseFile(f);
          else replacing.current = null;
        }}
      />
    </div>
  );
}

function OverlayRow({
  o,
  i,
  hook,
  zero,
  bars,
  placed,
  shown,
  onSettled,
  accent,
  info,
  picked,
  onPick,
  update,
  onRemove,
  onDuplicate,
  onOtherFile,
}: {
  o: Dict;
  i: number;
  hook: boolean;
  accent: string;
  /** the scene's start in the song, in beats: times show in the song's bars, like FL's playlist */
  zero: number;
  /** how long the scene is, in bars */
  bars: number;
  /** it plays a stretch of the song (not a sample on its own) */
  placed: boolean;
  shown?: () => number | null;
  /** its time was dragged */
  onSettled: () => void;
  info: Info;
  picked: boolean;
  onPick: () => void;
  update: (f: (o: Dict) => Dict) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onOtherFile: () => void;
}) {
  const off = flag(o, "off");
  const beat = 60 / info.tempo;
  const at = num(o, "at", 0);
  const n = num(o, "beats", 0);
  const song = zero + at;
  const start = hook ? `from ${(at * beat).toFixed(1)} s` : `bar ${Math.floor(song / 4) + 1}, beat ${+((song % 4) + 1).toFixed(2)}`;
  const stays = n > 0 ? `for ${+n.toFixed(2)} beats` : hook ? "until the drop" : "to the end";
  return (
    <div className={`border-b border-hair last:border-b-0 ${picked ? "bg-field/60" : ""}`}>
      <div className={`group relative flex cursor-pointer items-center gap-3 px-3 py-2.5 ${picked ? "" : "hover:bg-field/40"}`} onClick={onPick}>
        {picked && <span className="absolute top-0 bottom-0 left-0 w-0.5 bg-pink" />}
        <OverlayThumb src={str(o, "src")} className={off ? "opacity-40" : ""} />
        <div className="min-w-0 flex-1">
          <div className={`truncate text-[14px] font-medium ${off ? "text-faint" : "text-ink"}`}>{overlayTitle(o) || `Overlay ${i + 1}`}</div>
          <div className="text-[12px] text-faint tabular-nums">
            {start} · {stays}
          </div>
        </div>
        <button
          type="button"
          title={off ? "Show it again" : "Leave it out of the video (it stays here)"}
          className={`text-[12px] font-medium ${off ? "text-pink" : "text-muted opacity-0 group-hover:opacity-100"} hover:text-ink`}
          onClick={(e) => {
            e.stopPropagation();
            update((x) => {
              const y = { ...x };
              if (off) delete y.off;
              else y.off = true;
              return y;
            });
          }}
        >
          {off ? "Hidden" : "Hide"}
        </button>
        <button
          type="button"
          aria-label={presetOf(str(o, "src")).viz ? "Remove this visualizer" : "Remove this overlay"}
          className={`grid size-7 place-items-center rounded-full text-muted hover:bg-black/[0.06] hover:text-ink ${picked ? "" : "opacity-0 group-hover:opacity-100"}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <svg viewBox="0 0 16 16" className="size-3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
          </svg>
        </button>
      </div>
      {picked && <OverlayControls o={o} hook={hook} zero={zero} bars={bars} placed={placed} shown={shown} onSettled={onSettled} accent={accent} info={info} update={update} onDuplicate={onDuplicate} onOtherFile={onOtherFile} />}
    </div>
  );
}

function OverlayControls({
  o,
  hook,
  zero,
  bars,
  placed,
  shown,
  onSettled,
  accent,
  info,
  update,
  onDuplicate,
  onOtherFile,
}: {
  o: Dict;
  hook: boolean;
  zero: number;
  bars: number;
  placed: boolean;
  shown?: () => number | null;
  onSettled: () => void;
  accent: string;
  info: Info;
  update: (f: (o: Dict) => Dict) => void;
  onDuplicate: () => void;
  onOtherFile: () => void;
}) {
  const src = str(o, "src");
  const base = presetOf(src);
  const file = base === FILE;
  const beat = 60 / info.tempo;
  const at = num(o, "at", 0);
  const n = num(o, "beats", 0);
  // a number of the overlay's; its default leaves the key out (x, y and w always stay)
  const setNum = (k: string, def: number) => (v: number | undefined) =>
    update((x) => {
      const y = { ...x };
      const val = v ?? def;
      if (Math.abs(val - def) < 1e-9 && !["x", "y", "w"].includes(k)) delete y[k];
      else y[k] = r4(val);
      return y;
    });
  const setText = (k: string, def: string) => (v: string) =>
    update((x) => {
      const y = { ...x };
      if (v === def) delete y[k];
      else y[k] = v;
      return y;
    });
  const setAt = (v: number) =>
    update((x) => {
      const y = { ...x };
      if (v <= 0) delete y.at;
      else y.at = r4(v);
      return y;
    });
  // when it's up, in the song's bars: [from, to) is the scene
  const from = zero / 4;
  const to = from + bars;
  const ws = Math.min(to - 0.25, from + at / 4);
  const win: [number, number] = [ws, n > 0 ? Math.min(to, ws + n / 4) : to];
  const setWindow = (s0: number, e0: number) =>
    update((x) => {
      const y = { ...x };
      const a = r4((s0 - from) * 4);
      if (a <= 0) delete y.at;
      else y.at = a;
      if (e0 >= to - 1e-6) delete y.beats;
      else y.beats = Math.max(0.25, r4((e0 - s0) * 4));
      return y;
    });
  const where = (v: number, lo: string, hi: string) => {
    const d = v - 50;
    return Math.abs(d) < 0.25 ? "middle" : `${d < 0 ? lo : hi} ${Math.round(Math.abs(d))}`;
  };
  const count = base.count ?? 0;
  const label = isLabel(o);
  return (
    <div className="flex flex-col gap-4 px-3 pt-3 pb-5">
      {label && (
        <>
          <Field label="Words" help="A new line starts a new line">
            <textarea
              className="w-full max-w-[340px] resize-y rounded-[16px] bg-field px-4 py-2 text-[14px] leading-snug text-ink outline-none placeholder:text-faint focus:shadow-[inset_0_0_0_2px_var(--color-pink)]"
              rows={Math.min(5, Math.max(1, str(o, "text").split("\n").length))}
              value={str(o, "text")}
              placeholder="Your words"
              onChange={(e) => update((x) => ({ ...x, text: e.target.value }))}
            />
          </Field>
          <Field label="Look">
            <Segments
              value={str(o, "style", "plain")}
              options={[
                ["plain", "Plain"],
                ["box", "Box"],
                ["ink", "Dark"],
              ]}
              onChange={setText("style", "plain")}
            />
          </Field>
          <Field label="Align" help="Its lines, against each other">
            <Segments
              value={str(o, "align", "center")}
              options={[
                ["left", "Left"],
                ["center", "Centre"],
                ["right", "Right"],
              ]}
              onChange={setText("align", "center")}
            />
          </Field>
        </>
      )}
      {base.viz && (
        <Field label="Kind">
          <Select
            value={src}
            options={VIZ.map((p) => [p.name, p.label] as [string, string])}
            onChange={(v) =>
              update((x) => {
                const y: Dict = { ...x, src: v };
                delete y.bars;
                return y;
              })
            }
          />
        </Field>
      )}
      {count > 0 && (
        <Field label={src === "viz_blocks" ? "Columns" : "Bars"} help="How many">
          <Slider
            value={num(o, "bars", count)}
            min={base.lo ?? 2}
            max={base.hi ?? 128}
            step={1}
            def={count}
            format={(v) => String(Math.round(v))}
            onChange={(v) =>
              update((x) => {
                const y = { ...x };
                const n = Math.round(v ?? count);
                if (n === count) delete y.bars;
                else y.bars = n;
                return y;
              })
            }
          />
        </Field>
      )}
      {!file && !base.clip && !(label && str(o, "style") === "ink") && ( // (drawn ones: not your files or footage)
        <Field label="Colour">
          <ColourPicker
            small
            value={str(o, "color") || undefined}
            fallback={accent}
            presets={PART_PRESETS}
            onChange={(v) => update((x) => set(x, "color", v))}
          />
        </Field>
      )}
      <Field label="Left – right" help="Or drag it on the preview.">
        <Slider value={num(o, "x", base.x) * 100} min={-25} max={125} step={0.5} def={base.x * 100} format={(v) => where(v, "left", "right")} onChange={(v) => setNum("x", base.x)(v === undefined ? undefined : v / 100)} />
      </Field>
      <Field label="Up – down" help="Or drag it on the preview.">
        <Slider value={num(o, "y", base.y) * 100} min={-25} max={125} step={0.5} def={base.y * 100} format={(v) => where(v, "top", "bottom")} onChange={(v) => setNum("y", base.y)(v === undefined ? undefined : v / 100)} />
      </Field>
      {label ? (
        <>
          <Field label="Size" help="100% is the titles' size. Or drag its corner on the preview.">
            <Slider value={num(o, "size", 1) * 100} min={20} max={400} step={5} def={100} unit="%" onChange={(v) => setNum("size", 1)(v === undefined ? undefined : v / 100)} />
          </Field>
          <Field label="Width" help="How far its lines run before they wrap, in % of the frame's width. Or drag its side on the preview.">
            <Slider value={num(o, "width", LABEL_WIDTH) * 100} min={10} max={100} step={1} def={LABEL_WIDTH * 100} unit="%" onChange={(v) => setNum("width", LABEL_WIDTH)(v === undefined ? undefined : v / 100)} />
          </Field>
        </>
      ) : (
        <Field label="Size" help="Its width, in % of the frame's. Or drag its corner on the preview.">
          <Slider value={num(o, "w", base.w) * 100} min={3} max={200} step={1} def={base.w * 100} unit="%" onChange={(v) => setNum("w", base.w)(v === undefined ? undefined : v / 100)} />
        </Field>
      )}
      {hook ? (
        <>
          <Field label="Starts" help="Seconds into the hook">
            <NumberInput value={Math.round(at * beat * 10) / 10} min={0} max={60} step={0.1} unit="s" onChange={(v) => setAt(v / beat)} />
          </Field>
          <Field label="Stays">
            <div className="flex flex-wrap items-center gap-3">
              <Segments
                value={n > 0}
                options={[
                  [false, "Until the drop"],
                  [true, "For"],
                ]}
                onChange={(v) =>
                  update((x) => {
                    const y = { ...x };
                    if (v) y.beats = 8;
                    else delete y.beats;
                    return y;
                  })
                }
              />
              {n > 0 && <NumberInput value={n} min={0.25} max={512} step={1} unit="beats" onChange={(v) => update((x) => ({ ...x, beats: Math.max(0.25, v) }))} />}
            </div>
          </Field>
        </>
      ) : (
        <Field label="When" help="Drag the pink window to when it's up, or its edges to when it comes in and goes, as in FL's playlist.">
          <div className="flex flex-col gap-2.5">
            <div className="pt-2 text-[14px] text-ink tabular-nums">
              {barSpot(win[0])} → {win[1] >= to - 1e-6 ? "the end" : barSpot(win[1]).toLowerCase()}
            </div>
            <TimeMap info={placed ? info : null} from={from} to={to} start={win[0]} end={win[1]} onChange={setWindow} onSettled={onSettled} playhead={shown} />
          </div>
        </Field>
      )}
      <Field label="Comes in" help="Pops in with a bounce, fades, slides in from the nearest side, or just cuts.">
        <Segments
          value={str(o, "enter", base.enter ?? "pop")}
          options={[
            ["pop", "Pop"],
            ["fade", "Fade"],
            ["slide", "Slide"],
            ["cut", "Cut"],
          ]}
          onChange={setText("enter", base.enter ?? "pop")}
        />
      </Field>
      {!base.viz && !label && (
        <Field label="Blend" help="Multiply: white goes see-through (drawings on white paper). Screen: black goes see-through (sparkles and light on black).">
          <Segments
            value={str(o, "blend", base.blend ?? "normal")}
            options={[
              ["normal", "Normal"],
              ["multiply", "Multiply"],
              ["screen", "Screen"],
            ]}
            onChange={setText("blend", base.blend ?? "normal")}
          />
        </Field>
      )}
      <Field label="Opacity">
        <Slider value={num(o, "opacity", 1) * 100} min={0} max={100} step={1} def={100} unit="%" onChange={(v) => setNum("opacity", 1)(v === undefined ? undefined : v / 100)} />
      </Field>
      <Field label="Turn" help="Degrees, clockwise">
        <div className="flex flex-wrap items-center gap-x-5">
          <div className="min-w-[260px] flex-1">
            <Slider value={num(o, "rotate", 0)} min={-180} max={180} step={1} def={0} unit="°" onChange={setNum("rotate", 0)} />
          </div>
          <Check
            checked={flag(o, "flip")}
            onChange={(v) =>
              update((x) => {
                const y = { ...x };
                if (v) y.flip = true;
                else delete y.flip;
                return y;
              })
            }
          >
            Mirror
          </Check>
        </div>
      </Field>
      {!base.viz && !label && (
        <>
          <Field label="Speed" help="How fast it plays">
            <Slider value={num(o, "speed", 1)} min={0.25} max={3} step={0.05} def={1} format={(v) => `${+v.toFixed(2)}×`} onChange={setNum("speed", 1)} />
          </Field>
          <Field label="Soft edges" help="Its edges fade into the page over this much of its shorter side.">
            <Slider value={num(o, "feather", base.feather ?? 0) * 100} min={0} max={50} step={1} def={(base.feather ?? 0) * 100} unit="%" onChange={(v) => setNum("feather", base.feather ?? 0)(v === undefined ? undefined : v / 100)} />
          </Field>
        </>
      )}
      {file && (
        <Field label="Wobble" help="Drawn under the page's hand-drawn wobble, so it boils like everything else.">
          <div className="flex h-10 items-center">
            <Check
              checked={flag(o, "wobble")}
              onChange={(v) =>
                update((x) => {
                  const y = { ...x };
                  if (v) y.wobble = true;
                  else delete y.wobble;
                  return y;
                })
              }
            >
              Boil with the page
            </Check>
          </div>
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-5 sm:pl-[166px]">
        {file ? (
          <button type="button" className={textButton} onClick={onOtherFile}>
            Other file…
          </button>
        ) : (
          base.particles && (
            <button type="button" className={textButton} title={`Place its ${base.label.toLowerCase()} again, differently`} onClick={() => update((x) => ({ ...x, seed: num(x, "seed", 0) + 1 }))}>
              Shuffle
            </button>
          )
        )}
        <button type="button" className={textButton} onClick={onDuplicate}>
          Duplicate
        </button>
      </div>
    </div>
  );
}

/** a small square picture of an overlay: the preset's mark in the colour, your file's first frame */
export function OverlayThumb({ src, className = "" }: { src: string; className?: string }) {
  const preset = PRESETS.some((p) => p.name === src);
  const url = useThumb(src, !preset);
  return (
    <div className={`grid size-10 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-field ${className}`}>
      {preset ? (
        <PresetIcon name={src} className="size-[18px] text-pink" />
      ) : url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        <svg viewBox="0 0 16 16" className="size-4 text-faint" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="2" y="3" width="12" height="10" rx="2" />
          <path d="M2.5 11l3.5-3.5 3 3 2-2 2.5 2.5" />
        </svg>
      )}
    </div>
  );
}

/** a picture of a file of yours (a video's first frame), once it's ready */
export function useThumb(src: string, on = true) {
  const studio = useStudio();
  const [got, setGot] = useState<{ src: string; url: string } | null>(null);
  useEffect(() => {
    if (!on || !src) return;
    let gone = false;
    studio
      .thumb(src)
      .then((url) => !gone && setGot({ src, url }))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [src, on, studio]);
  return got && got.src === src ? got.url : null;
}

/** each preset's little mark */
export function PresetIcon({ name, className = "" }: { name: string; className?: string }) {
  const p = { viewBox: "0 0 16 16", className, fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (name) {
    case "label":
      return (
        <svg {...p}>
          <path d="M3 3.5h10M8 3.5v9.5" />
        </svg>
      );
    case "sakura":
    case "petals":
    case "blossoms":
    case "white_blossoms":
    case "sakura_clip":
      return (
        <svg {...p}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="8" cy="4.6" rx="2" ry="3" transform={`rotate(${a} 8 8)`} />
          ))}
        </svg>
      );
    case "sparkles":
    case "burst":
      return (
        <svg {...p}>
          <path d="M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4M3.4 3.4l2.2 2.2M10.4 10.4l2.2 2.2M12.6 3.4l-2.2 2.2M5.6 10.4l-2.2 2.2" />
        </svg>
      );
    case "hearts":
      return (
        <svg {...p}>
          <path d="M8 13.5S2 9.8 2 5.9A3 3 0 0 1 8 4.6a3 3 0 0 1 6 1.3c0 3.9-6 7.6-6 7.6Z" />
        </svg>
      );
    case "notes":
      return (
        <svg {...p}>
          <path d="M6 12V3.5l7-1.5V10.5" />
          <circle cx="4.3" cy="12" r="1.8" />
          <circle cx="11.3" cy="10.5" r="1.8" />
        </svg>
      );
    case "confetti":
      return (
        <svg {...p}>
          <path d="M2.5 13.5l3-8 5 5-8 3ZM9 2.5v1.5M12.5 3.5l-1 1M13.5 7H12M11 1.5l.5.5" />
        </svg>
      );
    case "circle":
      return (
        <svg {...p}>
          <ellipse cx="8" cy="8" rx="6" ry="4.5" />
        </svg>
      );
    case "arrow":
      return (
        <svg {...p}>
          <path d="M3 13L13 3M7 3h6v6" />
        </svg>
      );
    case "underline":
      return (
        <svg {...p}>
          <path d="M2 11c3-1.5 8-1.5 12 0" />
        </svg>
      );
    case "vinyl":
      return (
        <svg {...p}>
          <circle cx="8" cy="8" r="6" />
          <circle cx="8" cy="8" r="1.5" />
        </svg>
      );
    case "viz_wave":
      return (
        <svg {...p}>
          <rect x="1.5" y="4" width="13" height="8" rx="1" />
          <path d="M4 8h1l1-2 1.2 4 1.3-5 1.2 4.5L11 7l.6 1H12" strokeWidth="1.1" />
        </svg>
      );
    case "viz_bars":
      return (
        <svg {...p}>
          <path d="M3 13.5V8M6.3 13.5V3.5M9.7 13.5V6.5M13 13.5V9.5" strokeWidth="2" strokeLinecap="butt" />
        </svg>
      );
    case "viz_mirror":
      return (
        <svg {...p}>
          <path d="M3 10V6M6.3 12.5v-9M9.7 11V5M13 9.5v-3" strokeWidth="2" strokeLinecap="butt" />
        </svg>
      );
    case "viz_line":
      return (
        <svg {...p}>
          <path d="M1.5 8h2l1.5-4 2 8 2-7 1.5 5 1.2-2h2.8" />
        </svg>
      );
    case "viz_ring":
      return (
        <svg {...p}>
          <circle cx="8" cy="8" r="3" />
          <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" />
        </svg>
      );
    case "viz_blocks":
      return (
        <svg {...p} fill="currentColor" stroke="none">
          {[2, 3, 1].flatMap((lit, c) => Array.from({ length: lit }, (_, r) => <rect key={`${c}${r}`} x={2 + c * 4.3} y={10.8 - r * 4.3} width="3.2" height="3.2" rx="0.6" />))}
        </svg>
      );
    default:
      return (
        <svg {...p}>
          <rect x="2" y="3" width="12" height="10" rx="2" />
        </svg>
      );
  }
}
