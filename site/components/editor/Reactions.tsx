"use client";
/* A scene's reactions (as Reactions.swift): a meme and its sound effect come in when they're picked
   on a small FL playlist of the scene, like overlays, from fltut/assets/reactions or your own picture
   and sound. */
import { useEffect, useRef, useState } from "react";
import type { Dict, Info } from "@/lib/web-render";
import { num, str } from "@/lib/plan";
import { Field, NumberInput, Segments, Select, Slider, textButton } from "./ui";
import { usePlayButton, useStudio } from "./studio";
import { useThumb } from "./Overlays";
import { TimeMap, barSpot } from "./TimeMap";

const title = (name: string) => name.replace(/_/g, " ");

/** the middles of fltut's spots, as fractions of the frame (reactions.py's _centre): where your own starts */
const SPOTS: Record<string, [number, number]> = { below: [0.5, 0.76], center: [0.5, 0.5], top: [0.5, 0.3], left: [0.32, 0.5], right: [0.68, 0.5] };

/** where along the frame, in words: "middle", "left 20", "right 35" */
function along(v: number, lo: string, hi: string): string {
  const d = v - 50;
  return Math.abs(d) < 0.25 ? "middle" : `${d < 0 ? lo : hi} ${Math.round(Math.abs(d))}`;
}

/** the scene's reactions ("reaction": "name" reads as one, one bar in) */
function items(d: Dict): Dict[] {
  if (Array.isArray(d.reactions)) return (d.reactions as unknown[]).map((r) => (typeof r === "string" ? { name: r } : (r as Dict)));
  return typeof d.reaction === "string" ? [{ name: d.reaction }] : [];
}

function store(d: Dict, list: Dict[]): Dict {
  const out = { ...d };
  delete out.reaction;
  if (list.length) out.reactions = list;
  else delete out.reactions;
  return out;
}

export { items as reactionItems };

/** a reaction's size (its longer side, px): fltut's usual, and as small and big as it goes here */
export const REACTION_SIZE = { usual: 540, min: 108, max: 1080 };
const px = (v: number) => Math.round(Math.min(REACTION_SIZE.max, Math.max(REACTION_SIZE.min, v)));

/** put one where you dragged it on the preview (its middle, as fractions of the frame); with no size of its
 * own, it keeps the size it was drawn (`drawn`, px), so it doesn't jump */
export function moveReaction(d: Dict, i: number, x: number, y: number, drawn?: number): Dict {
  const list = items(d);
  if (!list[i]) return d;
  const c = (v: number) => Math.round(Math.min(1.25, Math.max(-0.25, v)) * 1000) / 1000;
  const sized = (r: Dict) => (drawn !== undefined && typeof r.size !== "number" ? { ...r, size: px(drawn) } : r);
  return store(d, list.map((r, k) => (k === i ? sized({ ...r, where: [c(x), c(y)] }) : r)));
}

/** its size from its corner on the preview (its longer side, px); one under the picture stays just where it is
 * (`x`, `y`), else it'd shrink back to fit the space */
export function resizeReaction(d: Dict, i: number, size: number, x: number, y: number): Dict {
  const list = items(d);
  if (!list[i]) return d;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const below = (r: Dict) => !Array.isArray(r.where) && (r.where === undefined || r.where === "below" || r.where === "bottom");
  return store(d, list.map((r, k) => (k === i ? { ...r, size: px(size), ...(below(r) ? { where: [r3(x), r3(y)] } : {}) } : r)));
}

/** the preview of the scene: where it is (seconds into the scene), and taking it to a moment */
type PreviewHooks = { playhead?: () => number | null; reveal?: (start: number, end: number, settle: number) => void };

/** a sound file's length in seconds, once it's read (`fallback` until then, or if it can't be) */
function useSeconds(path: string, fallback: number): number {
  const studio = useStudio();
  const [secs, setSecs] = useState<{ path: string; s: number } | null>(null);
  useEffect(() => {
    if (!path) return;
    let gone = false;
    const a = new Audio();
    a.preload = "metadata";
    a.muted = true;
    a.onloadedmetadata = () => {
      if (!gone && Number.isFinite(a.duration)) setSecs({ path, s: a.duration });
    };
    studio.url(path).then(
      (u) => {
        if (!gone) a.src = u;
      },
      () => {},
    );
    return () => {
      gone = true;
      a.removeAttribute("src");
    };
  }, [path, studio]);
  return path && secs?.path === path ? secs.s : fallback;
}

export function ReactionsSection({ d, info, onChange, playhead, reveal }: { d: Dict; info: Info; onChange: (d: Dict) => void } & PreviewHooks) {
  const list = items(d);
  const library = info.reactions ?? [];
  const update = (i: number, f: (r: Dict) => Dict) => onChange(store(d, list.map((r, k) => (k === i ? f(r) : r))));
  const add = (name: string) => {
    const last = list.length ? num(list[list.length - 1], "at", 4) : 0;
    onChange(store(d, [...list, { name, at: list.length ? last + 8 : 4 }]));
  };
  return (
    <div className="flex flex-col gap-6">
      {!library.length && <p className="text-[14px] text-faint">No reactions in this build.</p>}
      {list.map((r, i) => (
        <Row key={i} i={i} r={r} d={d} info={info} preview={{ playhead, reveal }} update={(f) => update(i, f)} onRemove={() => onChange(store(d, list.filter((_, k) => k !== i)))} />
      ))}
      {library.length > 0 && (
        <Field label={list.length ? "" : "Reaction"} help={list.length ? undefined : "A meme and its sound effect that pop in on this scene, like a reaction to the sound."}>
          <Select value="" options={[["", list.length ? "Add another…" : "Add a reaction…"], ...library.map((x) => [x.name, title(x.name)] as [string, string])]} onChange={(v) => v && add(v)} />
        </Field>
      )}
    </div>
  );
}

function Row({ i, r, d, info, preview, update, onRemove }: { i: number; r: Dict; d: Dict; info: Info; preview: PreviewHooks; update: (f: (r: Dict) => Dict) => void; onRemove: () => void }) {
  const studio = useStudio();
  const name = str(r, "name");
  const lib = (info.reactions ?? []).find((x) => x.name === name);
  const image = str(r, "image") || lib?.image || "";
  const sound = str(r, "sound") || lib?.sound || "";
  const at = Math.max(0, num(r, "at", 4));
  // when it's up, in the song's bars like FL's playlist ([from, to) is the scene); stored in beats from
  // the scene's start, and how long only once its end is moved (until then, its sound and a little after)
  const beat = 60 / info.tempo;
  const from = num(d, "start_bar", 0);
  const to = from + Math.max(0.25, num(d, "bars", 8));
  const n = num(r, "beats", 0);
  const secs = useSeconds(str(r, "sound"), lib?.seconds ?? 0);
  const s = Math.min(to - 0.25, from + at / 4);
  const e = Math.min(to, s + (n > 0 ? n / 4 : Math.max(0.9, secs + 0.3) / beat / 4));
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  const dragged = useRef<[number, number] | null>(null); // where it was let go (this render may be behind)
  const setWindow = (a: number, b: number) => {
    dragged.current = [a, b];
    update((x) => {
      const y: Dict = { ...x, at: Math.max(0, r4((a - from) * 4)) };
      if (Math.abs(b - a - (e - s)) > 1e-6) y.beats = Math.max(0.25, r4((b - a) * 4)); // (not just moved)
      return y;
    });
  };
  const thumb = useThumb(image);
  const play = usePlayButton(`reaction:${i}:${sound}`, () => studio.url(sound), true);
  const pick = useRef<HTMLInputElement>(null);
  const choosing = useRef<"image" | "sound">("image");
  // where it sits: one of fltut's spots (under the picture finds the free space there), or just where you
  // put it, by its middle ([x, y] of the frame); turned to an angle, or leaning its own way
  const named = str(r, "where", "below") === "bottom" ? "below" : str(r, "where", "below");
  const own = Array.isArray(r.where) && r.where.length === 2 && r.where.every((v) => typeof v === "number") ? (r.where as [number, number]) : null;
  const setOwn = (k: 0 | 1, v: number | undefined) =>
    update((x) => {
      const p: [number, number] = Array.isArray(x.where) && x.where.length === 2 ? [...(x.where as [number, number])] : [0.5, 0.5];
      p[k] = v === undefined ? 0.5 : Math.round(v * 100) / 10000;
      return { ...x, where: p };
    });
  const turned = typeof r.rotate === "number" ? r.rotate : null;
  const sized = typeof r.size === "number" ? r.size : null;
  const without = (r: Dict, k: string) => Object.fromEntries(Object.entries(r).filter(([x]) => x !== k));
  return (
    <div className="flex flex-col gap-4">
      <Field label={`Reaction ${i + 1}`}>
        <div className="flex flex-wrap items-start gap-4">
          <div className="grid h-[72px] w-24 shrink-0 place-items-center overflow-hidden rounded-[12px] bg-field">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {thumb && <img src={thumb} alt={title(name)} className="size-full object-contain" />}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                value={name}
                options={[...(info.reactions ?? []).map((x) => [x.name, title(x.name)] as [string, string]), ...(lib ? [] : [[name, name || "None"] as [string, string]])]}
                onChange={(v) => update((x) => ({ ...without(without(x, "image"), "sound"), name: v }))}
              />
              {sound && (
                <button type="button" className={textButton} onClick={play.toggle} disabled={play.making}>
                  {play.playing ? "Stop" : "Play"}
                </button>
              )}
              <button type="button" aria-label="Remove this reaction" className="grid size-7 place-items-center rounded-full text-muted hover:bg-black/[0.06] hover:text-ink" onClick={onRemove}>
                <svg viewBox="0 0 16 16" className="size-3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
                </svg>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
              Volume
              <NumberInput value={num(r, "db", 0)} min={-24} max={12} unit="dB" onChange={(v) => update((x) => (v === 0 ? without(x, "db") : { ...x, db: v }))} />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              <button
                type="button"
                className={textButton}
                onClick={() => {
                  choosing.current = "image";
                  pick.current?.setAttribute("accept", "image/*");
                  pick.current?.click();
                }}
              >
                {r.image ? "Other picture…" : "Use my own picture…"}
              </button>
              {!!r.image && (
                <button type="button" className={textButton} onClick={() => update((x) => without(x, "image"))}>
                  Back to the meme
                </button>
              )}
              <button
                type="button"
                className={textButton}
                onClick={() => {
                  choosing.current = "sound";
                  pick.current?.setAttribute("accept", "audio/*");
                  pick.current?.click();
                }}
              >
                {r.sound ? "Other sound…" : "Own sound…"}
              </button>
              {!!r.sound && (
                <button type="button" className={textButton} onClick={() => update((x) => without(x, "sound"))}>
                  Back to its sound
                </button>
              )}
            </div>
          </div>
        </div>
        <input
          ref={pick}
          type="file"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const path = await studio.upload(f.name, f);
            const k = choosing.current;
            update((x) => ({ ...x, [k]: path }));
          }}
        />
      </Field>
      <Field label="When" help="Drag the pink window to when it's up, or its edges to when it comes in and goes, as in FL's playlist.">
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline gap-x-5 pt-2">
            <span className="text-[14px] text-ink tabular-nums">
              {barSpot(s)} → {barSpot(e).toLowerCase()}
            </span>
            {n > 0 && (
              <button type="button" className={textButton} onClick={() => update((x) => without(x, "beats"))}>
                As long as its sound
              </button>
            )}
          </div>
          <TimeMap
            info={typeof d.start_bar === "number" ? info : null}
            from={from}
            to={to}
            start={s}
            end={e}
            onChange={setWindow}
            playhead={preview.playhead}
            onSettled={() => {
              const [a, b] = dragged.current ?? [s, e];
              dragged.current = null;
              preview.reveal?.((a - from) * 4 * beat, (b - from) * 4 * beat, 0.15);
            }}
          />
        </div>
      </Field>
      <Field label="Comes in" help="Pops in with a bounce, slides in from the nearest side, or none (it's just there).">
        <Segments
          value={str(r, "enter", "pop")}
          options={[
            ["pop", "Pop"],
            ["slide", "Slide"],
            ["cut", "None"],
          ]}
          onChange={(v) => update((x) => (v === "pop" ? without(x, "enter") : { ...x, enter: v }))}
        />
      </Field>
      <Field label="Where" help={!own && named === "below" ? "In the free space under the FL picture, so it never covers the notes." : undefined}>
        <Select
          value={own ? "own" : named}
          options={[
            ["below", "Under the picture"],
            ["center", "Middle"],
            ["top", "Top"],
            ["left", "Left"],
            ["right", "Right"],
            ["own", "Where I put it"],
          ]}
          onChange={(v) => update((x) => (v === "own" ? { ...x, where: SPOTS[named] ?? SPOTS.below } : v === "below" ? without(x, "where") : { ...x, where: v }))}
        />
      </Field>
      {own && (
        <>
          <Field label="Left – right" help="Where its middle is, across the frame.">
            <Slider value={own[0] * 100} min={-25} max={125} step={0.5} def={50} format={(v) => along(v, "left", "right")} onChange={(v) => setOwn(0, v)} />
          </Field>
          <Field label="Up – down" help="Where its middle is, down the frame.">
            <Slider value={own[1] * 100} min={-25} max={125} step={0.5} def={50} format={(v) => along(v, "top", "bottom")} onChange={(v) => setOwn(1, v)} />
          </Field>
        </>
      )}
      <Field label="Size" help="Against the usual. Until it's sized, each one is a little bigger or smaller its own way.">
        <div className="flex flex-wrap items-center gap-x-5">
          <div className="min-w-[260px] flex-1">
            <Slider
              value={((sized ?? REACTION_SIZE.usual) / REACTION_SIZE.usual) * 100}
              min={20}
              max={200}
              step={1}
              format={(v) => (sized === null ? "its own size" : `${Math.round(v)}%`)}
              onChange={(v) => update((x) => (v === undefined ? without(x, "size") : { ...x, size: Math.round((REACTION_SIZE.usual * v) / 100) }))}
            />
          </div>
          {sized !== null && (
            <button type="button" className={textButton} onClick={() => update((x) => without(x, "size"))}>
              Its own size
            </button>
          )}
        </div>
      </Field>
      <Field label="Turn" help="Degrees, clockwise. Until it's turned, each one leans a little its own way.">
        <div className="flex flex-wrap items-center gap-x-5">
          <div className="min-w-[260px] flex-1">
            <Slider
              value={turned ?? 0}
              min={-180}
              max={180}
              step={1}
              format={(v) => (turned === null ? "its own lean" : `${Math.round(v)}°`)}
              onChange={(v) => update((x) => (v === undefined ? without(x, "rotate") : { ...x, rotate: Math.round(v) }))}
            />
          </div>
          {turned !== null && (
            <button type="button" className={textButton} onClick={() => update((x) => without(x, "rotate"))}>
              Its own lean
            </button>
          )}
        </div>
      </Field>
    </div>
  );
}
