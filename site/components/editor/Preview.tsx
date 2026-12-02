"use client";
/* The live preview (as Preview.swift): a still of the scene being edited, redrawn as you edit, with
   a line under it to move through the scene. And Listen: the soundtrack, from the scene you're on. */
import { useEffect, useRef, useState } from "react";
import type { Dict, OverlayBox, Progress, Still, StillRequest } from "@/lib/web-render";
import { flag, num, sceneTitle, str, toPlan, type Draft } from "@/lib/plan";
import { presetOf } from "./Overlays";
import { Range, Spinner, textButton } from "./ui";
import { stop, useLoading, useStudio } from "./studio";

type Ask = { target: string; req: Omit<StillRequest, "at"> };

/** what the preview draws for a pane: a scene on its own, else the hook over the first scene */
export function stillRequest(draft: Draft, pane: string): Ask | null {
  const included = draft.scenes.filter((s) => !s.d.skip);
  const item = draft.scenes.find((s) => s.id === pane);
  if (item) {
    const last = included.length > 0 && included[included.length - 1].id === item.id;
    return {
      target: item.id,
      req: { scene: item.d, intro: false, last, width: 600 },
    };
  }
  const first = included[0] ?? draft.scenes[0];
  if (!first) return null;
  return {
    target: "intro",
    req: {
      scene: { ...first.d, ...draft.intro },
      intro: true,
      last: included.length <= 1,
      width: 600,
    },
  };
}

export function loadingNote(p: Progress | null) {
  return p ? `Loading the sounds${p.total ? ` ${p.done ?? 0}/${p.total}` : ""}…` : "";
}

/** the overlays of what the preview shows, to pick and drag about on it */
export type Handles = { items: Dict[]; picked: number | null; onPick: (i: number | null) => void; onMove: (i: number, o: Dict) => void };

export function PreviewPane({
  draft,
  pane,
  chosen,
  onChosen,
  handles,
  onShot,
}: {
  draft: Draft;
  pane: string;
  /** where you scrubbed to, per scene ("intro" or its id); none: a moment where everything's in */
  chosen: Record<string, number>;
  onChosen: (c: Record<string, number>) => void;
  handles?: Handles;
  onShot?: (target: string, boxes: OverlayBox[]) => void;
}) {
  const studio = useStudio();
  const loading = useLoading();
  const ask = stillRequest(draft, pane);
  const target = ask?.target ?? null;
  const [shot, setShot] = useState<{ target: string; still: Still } | null>(null);
  const [error, setError] = useState<{
    target: string;
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const setChosen = onChosen;
  const shotSeen = useRef(onShot);
  useEffect(() => {
    shotSeen.current = onShot;
  });
  const waiting = useRef(false);
  const queued = useRef<{ target: string; req: StillRequest } | null>(null);
  const shown = useRef<string | null>(null);
  const url = useRef<string | null>(null);
  const still = useRef(studio.still);

  // one picture at a time; only the newest edit waits behind it
  const pump = useRef(() => {});
  useEffect(() => {
    pump.current = () => {
      if (waiting.current || !queued.current) return;
      const q = queued.current;
      queued.current = null;
      waiting.current = true;
      setBusy(true);
      still
        .current(q.req)
        .then(
          (s) => {
            if (url.current) URL.revokeObjectURL(url.current);
            url.current = s.url;
            shown.current = q.target;
            setShot({ target: q.target, still: s });
            shotSeen.current?.(q.target, s.overlays);
            setError(null);
          },
          (e) =>
            setError({
              target: q.target,
              message: e instanceof Error ? e.message : String(e),
            }),
        )
        .finally(() => {
          waiting.current = false;
          if (queued.current) pump.current();
          else setBusy(false);
        });
    };
  }, []);
  useEffect(
    () => () => {
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );

  // a moment after each edit, so typing doesn't ask for a picture per key
  const at = target ? chosen[target] : undefined;
  const key = ask ? JSON.stringify([ask, at ?? null]) : "";
  useEffect(() => {
    if (!key) return;
    const a = JSON.parse(key)[0] as Ask;
    const t = setTimeout(
      () => {
        queued.current = {
          target: a.target,
          req: { ...a.req, at: at ?? null },
        };
        pump.current();
      },
      shown.current === a.target ? 160 : 20,
    );
    return () => clearTimeout(t);
  }, [key, at]);

  const current = !!shot && shot.target === target;
  const err = error && error.target === target ? error.message : null;
  const end = current ? shot.still.end : 0;
  const t = at ?? (current ? shot.still.at : 0);
  const scene = draft.scenes.find((s) => s.id === target);
  const when = (s: number) => {
    if (!scene || !current || shot.still.bar_sec <= 0) return `${s.toFixed(1)} s`;
    const beats = s / (shot.still.bar_sec / 4);
    return `Bar ${Math.floor(num(scene.d, "start_bar", 0) + beats / 4) + 1}, beat ${Math.floor(beats % 4) + 1}`;
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">Preview</span>
        <span className="truncate text-[12px] text-faint">{loading ? loadingNote(loading) : busy ? "Drawing…" : ""}</span>
      </div>
      <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[16px] bg-white shadow-[0_0_0_1px_var(--color-hair)]">
        {shot ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shot.still.url}
            alt={scene ? sceneTitle(scene.d) : "The hook"}
            className={`size-full object-contain transition-opacity duration-200 ${current ? "" : "opacity-45"}`}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center text-[13px] text-faint">
            {!err && <Spinner className="size-5" />}
            {err ? "" : loading ? loadingNote(loading) : "Drawing…"}
          </div>
        )}
        {current && handles && <OverlayHandles handles={handles} boxes={shot.still.overlays} />}
        {busy && <span className="absolute top-0 left-0 h-[3px] w-1/3 animate-[busy_1.1s_ease-in-out_infinite] rounded-full bg-pink" />}
      </div>
      {current && end > 0 && !err && target && (
        <div>
          <Range value={Math.min(t, end)} min={0} max={Math.max(0.01, end)} step={0.01} onChange={(v) => setChosen({ ...chosen, [target]: v })} />
          <div className="mt-2 flex items-center gap-3 text-[12px] tabular-nums">
            <span className="font-medium text-ink">{when(t)}</span>
            <span className="flex-1" />
            {at !== undefined && (
              <button
                type="button"
                className={textButton}
                title="Back to a moment where everything's in"
                onClick={() => setChosen(Object.fromEntries(Object.entries(chosen).filter(([k]) => k !== target)))}
              >
                Reset
              </button>
            )}
            <span className="text-faint">{target === "intro" ? `drops at ${end.toFixed(1)} s` : `${end.toFixed(1)} s`}</span>
          </div>
        </div>
      )}
      {err && <p className="text-[13px] leading-[1.45] text-pink-deep">{err}</p>}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ overlays on it
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const FRAME = 1080 / 1920;

/** the overlays' boxes over the preview: pick one, drag it to move it, drag its corner to size it */
function OverlayHandles({ handles, boxes }: { handles: Handles; boxes: OverlayBox[] }) {
  const { items, picked, onPick, onMove } = handles;
  const layer = useRef<HTMLDivElement>(null);
  const grab = useRef<{ i: number; resize: boolean; x: number; y: number; w: number; px: number; py: number; moved: boolean } | null>(null);
  const [guide, setGuide] = useState<{ x: boolean; y: boolean } | null>(null);
  // its height over its width as fractions of the frame: as the engine drew it, else the preset's shape
  const ratio = (i: number) => {
    const b = boxes.find((x) => x.i === i);
    return b && b.w > 0 ? b.h / b.w : presetOf(str(items[i], "src")).aspect * FRAME;
  };
  const rects = items
    .map((o, i) => {
      if (flag(o, "off")) return null;
      const base = presetOf(str(o, "src"));
      const x = num(o, "x", base.x);
      const y = num(o, "y", base.y);
      const w = num(o, "w", base.w);
      const h = w * ratio(i);
      return { i, x, y, w, h, l: x - w / 2, t: y - h / 2 };
    })
    .filter((r): r is NonNullable<typeof r> => !!r);
  const at = (e: React.PointerEvent) => {
    const r = layer.current!.getBoundingClientRect();
    return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height, w: r.width, h: r.height };
  };
  return (
    <div
      ref={layer}
      className="absolute inset-0 touch-none"
      onPointerDown={(e) => {
        const p = at(e);
        const sel = rects.find((r) => r.i === picked);
        if (sel && Math.hypot((p.fx - (sel.l + sel.w)) * p.w, (p.fy - (sel.t + sel.h)) * p.h) < 12) {
          grab.current = { i: sel.i, resize: true, x: sel.x, y: sel.y, w: sel.w, px: p.fx, py: p.fy, moved: false };
        } else {
          const hit = [...rects].reverse().find((r) => p.fx >= r.l && p.fx <= r.l + r.w && p.fy >= r.t && p.fy <= r.t + r.h);
          if (!hit) return;
          if (hit.i !== picked) onPick(hit.i);
          grab.current = { i: hit.i, resize: false, x: hit.x, y: hit.y, w: hit.w, px: p.fx, py: p.fy, moved: false };
        }
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const g = grab.current;
        if (!g) return;
        const p = at(e);
        if (!g.moved && Math.hypot((p.fx - g.px) * p.w, (p.fy - g.py) * p.h) < 2) return;
        g.moved = true;
        const o = items[g.i];
        if (g.resize) {
          const w = Math.min(2, Math.max(0.03, Math.max(2 * Math.abs(p.fx - g.x), (2 * Math.abs(p.fy - g.y)) / Math.max(ratio(g.i), 1e-3))));
          onMove(g.i, { ...o, w: r3(w) });
        } else {
          let x = g.x + p.fx - g.px;
          let y = g.y + p.fy - g.py;
          const sx = Math.abs(x - 0.5) < 0.012;
          const sy = Math.abs(y - 0.5) < 0.012;
          if (sx) x = 0.5;
          if (sy) y = 0.5;
          setGuide({ x: sx, y: sy });
          onMove(g.i, { ...o, x: r3(x), y: r3(y) });
        }
      }}
      onPointerUp={() => {
        grab.current = null;
        setGuide(null);
      }}
      onPointerCancel={() => {
        grab.current = null;
        setGuide(null);
      }}
    >
      {rects.map((r) => (
        <div
          key={r.i}
          className={`absolute cursor-move border ${r.i === picked ? "border-pink" : "border-transparent hover:border-ink/25"}`}
          style={{ left: `${r.l * 100}%`, top: `${r.t * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
        >
          {r.i === picked && <span className="absolute -right-1 -bottom-1 size-2 cursor-nwse-resize bg-pink" />}
        </div>
      ))}
      {guide?.x && <span className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-pink/60" />}
      {guide?.y && <span className="pointer-events-none absolute top-1/2 right-0 left-0 h-px bg-pink/60" />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ listen
export type Listening = {
  url: string;
  starts: number[];
  seconds: number;
  ids: string[];
  snapshot: string;
  from: number;
};

/** Listen: the soundtrack mixed in the worker, played from the scene `from` (an id) */
export function useListen(draft: Draft) {
  const studio = useStudio();
  const [listen, setListen] = useState<Listening | null>(null);
  const [mixing, setMixing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const snapshot = JSON.stringify(toPlan(draft));
  const start = async (from: string) => {
    stop();
    setMixing(true);
    setError(null);
    try {
      const ids = draft.scenes.filter((s) => !s.d.skip).map((s) => s.id);
      const r = await studio.soundtrack();
      setListen((old) => {
        if (old) URL.revokeObjectURL(old.url);
        const i = ids.indexOf(from);
        return { ...r, ids, snapshot, from: i >= 0 ? (r.starts[i] ?? 0) : 0 };
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setMixing(false);
    }
  };
  const close = () =>
    setListen((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });
  useEffect(() => () => stop(), []);
  return { listen, mixing, error, edited: !!listen && listen.snapshot !== snapshot, start, close };
}

/** the soundtrack playing, with the scenes along it: click one to go there */
export function ListenBar({
  listen,
  draft,
  edited,
  onAgain,
  onClose,
  onScene,
}: {
  listen: Listening;
  draft: Draft;
  edited: boolean;
  onAgain: () => void;
  onClose: () => void;
  onScene: (id: string) => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(listen.from);
  const [playing, setPlaying] = useState(false);
  const dur = Math.max(listen.seconds, 0.01);

  useEffect(() => {
    const a = audio.current!;
    stop(); // a sound playing on its own stops
    a.currentTime = listen.from;
    void a.play().catch(() => {});
    let raf = 0;
    const tick = () => {
      setTime(a.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      a.pause();
    };
  }, [listen]);

  const seek = (s: number) => {
    const a = audio.current!;
    a.currentTime = s;
    if (a.paused) void a.play();
    const i = listen.starts.findLastIndex((x) => x <= s + 1e-3);
    if (i >= 0) onScene(listen.ids[i]);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hair bg-field/50 px-5 py-3 sm:px-7">
      <audio ref={audio} src={listen.url} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <button
        type="button"
        aria-label={playing ? "Pause" : "Play"}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-white hover:bg-[#333]"
        onClick={() => (playing ? audio.current!.pause() : void audio.current!.play())}
      >
        {playing ? (
          <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor">
            <rect x="3" y="2" width="3.5" height="12" rx="1" />
            <rect x="9.5" y="2" width="3.5" height="12" rx="1" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" className="ml-0.5 size-3.5" fill="currentColor">
            <path d="M4 2.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 4 2.5Z" />
          </svg>
        )}
      </button>
      <span className="w-[92px] shrink-0 text-[13px] text-ink tabular-nums">
        {clock(time)} / {clock(dur)}
      </span>
      <div
        className="relative h-9 min-w-[200px] flex-1 cursor-pointer"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur);
        }}
      >
        <div className="absolute inset-0 flex gap-0.5">
          {listen.ids.map((id, i) => {
            const a = listen.starts[i];
            const b = i + 1 < listen.starts.length ? listen.starts[i + 1] : dur;
            const s = draft.scenes.find((x) => x.id === id);
            const on = time >= a && time < b;
            return (
              <div
                key={id}
                title={s ? sceneTitle(s.d) : ""}
                className={`flex min-w-0 items-center overflow-hidden rounded-[8px] px-2 text-[11px] whitespace-nowrap ${on ? "bg-pink/15 text-pink-deep" : "bg-black/[0.05] text-muted"}`}
                style={{ width: `${((b - a) / dur) * 100}%` }}
              >
                <span className="truncate">{s ? sceneTitle(s.d) : ""}</span>
              </div>
            );
          })}
        </div>
        <span className="pointer-events-none absolute -top-1 -bottom-1 w-0.5 rounded-full bg-pink" style={{ left: `${(time / dur) * 100}%` }} />
      </div>
      {edited && (
        <button type="button" className={textButton} onClick={onAgain}>
          Edited. Listen again
        </button>
      )}
      <button
        type="button"
        aria-label="Stop listening"
        className="grid size-8 place-items-center rounded-full text-muted hover:bg-black/[0.06] hover:text-ink"
        onClick={onClose}
      >
        <svg viewBox="0 0 16 16" className="size-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
        </svg>
      </button>
    </div>
  );
}

function clock(s: number) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}
