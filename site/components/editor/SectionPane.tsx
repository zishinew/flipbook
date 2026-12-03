"use client";
/* Which part of the song the scenes come from (as SectionPicker.swift): FL's playlist, the whole song,
   tracks named down the side and their clips over numbered bars, with a pink window over the section
   to drag (or by its edges) and play. Planning from it replaces the scenes, as starting a project does. */
import { friendly } from "@/lib/friendly";
import { useEffect, useRef, useState } from "react";
import type { Info } from "@/lib/web-render";
import { VIDEO_TYPES, sectionHelp, trackLabel, videoTypeBlurb } from "@/lib/plan";
import { dark, textButton } from "./ui";
import { play as playSound, playingTime, stop, usePlaying, useStudio } from "./studio";

const MIN_BARS = 4;
const RULER = 24;
const MIN_BAR_PX = 6;
const KEY = "section";

/** setting up a new project: the kind of video is picked here too, and Start plans it */
export type Setup = { name: string; kind: string; onKind: (k: string) => void; onCancel: () => void };

export function SectionPane({
  info,
  section,
  planning,
  onReplan,
  setup,
}: {
  info: Info;
  section: [number, number];
  planning: boolean;
  onReplan: (s: [number, number]) => void;
  setup?: Setup;
}) {
  const studio = useStudio();
  const [win, setWin] = useState(section);
  const [given, setGiven] = useState(section);
  if (given[0] !== section[0] || given[1] !== section[1]) {
    setGiven(section);
    setWin(section);
  }
  const changed = win[0] !== section[0] || win[1] !== section[1];
  const drop = info.suggested_section;
  const spb = info.sec_per_bar;

  // play just these bars (space), from the master export, or as the worker mixes them
  const playing = usePlaying() === KEY;
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [played, setPlayed] = useState<[number, number] | null>(null);
  const asked = useRef(0);
  const start = async (w: [number, number]) => {
    const n = ++asked.current;
    setError(null);
    setMaking(true);
    try {
      const url = await studio.section(w[0], w[1]);
      if (n !== asked.current) return URL.revokeObjectURL(url);
      setPlayed(w);
      playSound(KEY, url);
    } catch (e) {
      if (n === asked.current) setError(friendly(e, "Couldn't plan these bars. Try again."));
    } finally {
      if (n === asked.current) setMaking(false);
    }
  };
  const halt = () => {
    asked.current++;
    setMaking(false);
    if (playingTime(KEY) !== null) stop();
  };
  const toggle = () => (playing || making ? halt() : void start(win));
  const toggleNow = useRef(toggle);
  useEffect(() => {
    toggleNow.current = toggle;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, button, [contenteditable='true']")) return;
      e.preventDefault();
      toggleNow.current();
    };
    window.addEventListener("keydown", key);
    const mine = asked;
    return () => {
      window.removeEventListener("keydown", key);
      mine.current++;
      if (playingTime(KEY) !== null) stop();
    };
  }, []);
  // moved while it plays: again from where it's moved to
  const moved = (w: [number, number]) => {
    if (playing) void start(w);
  };

  const [a, b] = win;
  const atDrop = a === drop[0] && b === drop[1];
  return (
    <div className="flex flex-col gap-7">
      {setup ? (
        <div>
          <span className="block truncate text-[11px] font-semibold tracking-[0.12em] text-pink uppercase">New project · {setup.name}</span>
          <h3 className="mt-3 text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink">What kind of video?</h3>
          <div className="mt-5 grid max-w-[760px] gap-2.5 sm:grid-cols-3">
            {VIDEO_TYPES.map(([k, name]) => (
              <button
                key={k}
                type="button"
                onClick={() => setup.onKind(k)}
                aria-pressed={setup.kind === k}
                className={`flex min-h-[92px] flex-col items-start gap-1.5 rounded-[16px] px-4 py-3.5 text-left transition-colors ${
                  setup.kind === k ? "bg-ink text-white" : "bg-field text-ink hover:bg-[#ececec]"
                }`}
              >
                <span className="text-[15px] font-semibold">{name}</span>
                <span className={`text-[13px] leading-snug ${setup.kind === k ? "text-white/75" : "text-muted"}`}>{videoTypeBlurb(k)}</span>
              </button>
            ))}
          </div>
          <h4 className="mt-9 text-[20px] font-medium text-ink">Which part of the song?</h4>
          <p className="mt-2 max-w-[640px] text-[15px] text-muted">{sectionHelp(setup.kind)} Drag the window or its edges. Space plays it.</p>
        </div>
      ) : (
        <div>
          <span className="text-[11px] font-semibold tracking-[0.12em] text-pink uppercase">Part of the song</span>
          <h3 className="mt-3 text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink">Which part has everything playing?</h3>
          <p className="mt-2 text-[16px] text-muted">The scenes come from these bars, usually the drop. Drag the window or its edges. Space plays it.</p>
        </div>
      )}
      <SongPlaylist
        info={info}
        value={win}
        onChange={setWin}
        onSettled={moved}
        playhead={playing && played ? <Playhead from={played[0]} spb={spb} total={Math.max(1, Math.ceil(info.song_bars))} /> : null}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-4">
        <button
          type="button"
          onClick={toggle}
          title={playing ? "Stop (space)" : "Play these bars (space)"}
          aria-label={playing ? "Stop" : "Play these bars"}
          className={`grid size-11 shrink-0 place-items-center rounded-full text-white transition-colors ${playing ? "bg-pink" : "bg-ink hover:bg-[#333]"}`}
        >
          {making ? (
            <span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          ) : playing ? (
            <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor">
              <rect x="3" y="3" width="10" height="10" rx="1.5" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" className="ml-0.5 size-3.5" fill="currentColor">
              <path d="M4 2.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 4 2.5Z" />
            </svg>
          )}
        </button>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-ink tabular-nums">
            Bars {a + 1}–{b}
          </div>
          <div className={`text-[12px] tabular-nums ${error ? "text-pink-deep" : "text-muted"}`}>
            {error ?? `${b - a} bars · ${((b - a) * spb).toFixed(1)} s${making ? " · getting them ready…" : ""}`}
          </div>
        </div>
        {!atDrop && (
          <button
            type="button"
            className={textButton}
            onClick={() => {
              setWin(drop);
              moved(drop);
            }}
          >
            Back to the drop
          </button>
        )}
        {setup ? (
          <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="button" className={textButton} disabled={planning} onClick={setup.onCancel}>
              Cancel
            </button>
            <button
              className={dark}
              disabled={planning}
              onClick={() => {
                halt();
                onReplan(win);
              }}
            >
              {planning ? "Planning…" : "Start"}
            </button>
          </div>
        ) : (
          <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
            {changed && !planning && <span className="text-[13px] text-muted">New scenes from these bars. Your opening line and colour stay.</span>}
            <button className={dark} disabled={!changed || planning} onClick={() => onReplan(win)}>
              {planning ? "Planning…" : "Use these bars"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** where it's playing: a line down the playlist, moving with the sound */
function Playhead({ from, spb, total }: { from: number; spb: number; total: number }) {
  const [t, setT] = useState<number | null>(null);
  useEffect(() => {
    let id = 0;
    const tick = () => {
      setT(playingTime(KEY));
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);
  if (t === null) return null;
  const left = `${((from + t / Math.max(spb, 0.001)) / total) * 100}%`;
  return (
    <div className="pointer-events-none absolute inset-y-0 z-20" style={{ left }}>
      <span className="absolute top-[17px] size-0 -translate-x-1/2 border-x-[5px] border-t-[7px] border-x-transparent border-t-ink" />
      <span className="absolute bottom-0 w-[1.5px] -translate-x-1/2 bg-ink" style={{ top: RULER }} />
    </div>
  );
}

/** a track's name without the sample pack tags and credits FL's browser leaves on it
 *  ("PERC - BLICKBEEP [MUSGO]" is "PERC - BLICKBEEP", "KICK - CRUSHED @shadx2" is "KICK - CRUSHED") */
function tidy(s: string): string {
  const t = s
    .replace(/\s*\[[^\]]*\]?/g, "")
    .replace(/\s*@\S*/g, "")
    .replace(/[\s\-+,.…]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return t || s;
}

/** the same small hash every time, so a pattern's clips are drawn alike */
function hash(a: number, b: number): number {
  let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995) >>> 0;
  h ^= h >>> 15;
  return h & 0x7fffffff;
}

/** what's drawn inside a clip, the way FL previews it: a pattern's notes as dashes, audio as a waveform */
export function marks(start: number, pattern: number, row: number, x: number, y: number, w: number, h: number, barW: number): Path2D {
  const p = new Path2D();
  const top = y + 3;
  const ih = h - 6;
  if (ih < 4 || w < 4) return p;
  if (pattern < 0) {
    for (let px = x + 2, i = Math.floor(start * 8); px < x + w - 2; px += 2, i++) {
      const bh = Math.max(1, ih * (0.25 + (0.75 * (hash(row * 31 + 7, i) % 100)) / 100));
      p.rect(px, y + h / 2 - bh / 2, 1, bh);
    }
  } else {
    const lanes = Math.max(2, Math.min(5, Math.floor(ih / 3)));
    const laneH = ih / lanes;
    const step = barW / 4;
    if (step < 2) return p;
    for (let px = x + 1, j = 0; px < x + w - 1; px += step, j++) {
      const k = hash(pattern + 1, j % 16);
      if (k % 5 === 0) continue;
      const lane = Math.floor(k / 5) % lanes;
      const len = step * (1 + (Math.floor(k / 7) % 3 === 0 ? 1 : 0)) - 1.5;
      p.rect(px, top + lane * laneH + (laneH - 1.6) / 2, Math.max(1, Math.min(len, x + w - 1 - px)), 1.6);
    }
  }
  return p;
}

/** FL's playlist, the whole song: tracks named down the side, clips over a bar ruler, the chosen bars
 *  in a pink window with the clips in it pink. Drag the window or its edges (it snaps to bars), or
 *  click somewhere else to move it there. */
function SongPlaylist({
  info,
  value,
  onChange,
  onSettled,
  playhead,
}: {
  info: Info;
  value: [number, number];
  onChange: (v: [number, number]) => void;
  /** let go after moving it */
  onSettled: (v: [number, number]) => void;
  playhead: React.ReactNode;
}) {
  const total = Math.max(1, Math.ceil(info.song_bars));
  const n = Math.max(1, info.tracks.length);
  const rowH = Math.max(12, Math.min(22, Math.floor(420 / n) - 1));
  const height = RULER + 3 + n * (rowH + 1) + 2;
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const mode = useRef<{ kind: "move"; grab: number } | { kind: "a" | "b" } | null>(null);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [a, b] = value;
  useEffect(() => {
    const c = canvas.current;
    if (!c || !width) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    const css = getComputedStyle(c);
    const pink = css.getPropertyValue("--color-pink").trim() || "#ff2d6f";
    const x = (bar: number) => (bar / total) * width;
    const barW = x(1);
    // lanes, a faint stripe on every other one
    g.fillStyle = "#fafafa";
    for (let r = 1; r < n; r += 2) g.fillRect(0, RULER + 3 + r * (rowH + 1) - 0.5, width, rowH + 1);
    // the chosen bars, washed pink under the clips
    g.globalAlpha = 0.07;
    g.fillStyle = pink;
    g.fillRect(x(a), RULER, x(b) - x(a), height - RULER);
    g.globalAlpha = 1;
    // a line on every bar (when there's room), darker every 4: FL's grid
    for (let k = 1; k < total; k++) {
      if (k % 4 && barW < 5) continue;
      g.fillStyle = k % 4 ? "#f3f3f3" : "#e4e4e4";
      g.fillRect(Math.round(x(k)), RULER + 1, 1, height - RULER);
    }
    // the ruler: FL's bar numbers, a tick on every bar
    const every = x(4) > 30 ? 4 : x(8) > 30 ? 8 : 16;
    g.font = `10px ${css.fontFamily}`;
    g.textBaseline = "top";
    for (let k = 0; k < total; k++) {
      const big = k % every === 0;
      if (!big && barW < 4) continue;
      g.fillStyle = big ? "#c4c4c4" : "#dedede";
      g.fillRect(Math.round(x(k)), RULER - (big ? 8 : 4), 1, big ? 8 : 4);
      if (big) {
        g.fillStyle = "#8c8c8c";
        g.fillText(String(k + 1), x(k) + 4, 4);
      }
    }
    g.fillStyle = "#e6e6e6";
    g.fillRect(0, RULER, width, 1);
    // the clips: grey with what's in them, pink where they're in the chosen bars
    info.tracks.forEach((t, r) => {
      const y = RULER + 3 + r * (rowH + 1) + 1;
      for (const [c0, c1, , pattern] of t.clips) {
        const cx = x(c0) + 0.5;
        const cw = Math.max(1, x(c1) - x(c0) - 1.5);
        const ch = rowH - 2;
        const shape = new Path2D();
        shape.roundRect(cx, y, cw, ch, Math.min(2, ch / 4));
        const m = marks(c0, pattern, r, cx, y, cw, ch, barW);
        g.fillStyle = "#dbdbdb";
        g.fill(shape);
        g.fillStyle = "#a6a6a6";
        g.fill(m);
        const lo = Math.max(c0, a);
        const hi = Math.min(c1, b);
        if (hi > lo) {
          g.save();
          g.beginPath();
          g.rect(x(lo), y, Math.max(1, x(hi) - x(lo)), ch);
          g.clip();
          g.fillStyle = pink;
          g.fill(shape);
          g.fillStyle = "rgba(255,255,255,0.9)";
          g.fill(m);
          g.restore();
        }
      }
    });
  }, [width, height, a, b, total, n, rowH, info]);

  const barAt = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * total;
  };
  const near = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    const px = clientX - r.left;
    const [s, e] = latest.current;
    const xa = (s / total) * r.width;
    const xb = (e / total) * r.width;
    return Math.abs(px - xa) < 8 ? "a" : Math.abs(px - xb) < 8 ? "b" : px > xa && px < xb ? "in" : "out";
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const at = barAt(e.clientX);
    const where = near(e.clientX);
    let [s, t] = latest.current;
    if (where === "a" || where === "b") mode.current = { kind: where };
    else {
      if (where === "out") {
        // somewhere else: the window jumps there
        const len = t - s;
        s = Math.max(0, Math.min(total - len, Math.floor(at)));
        t = s + len;
        latest.current = [s, t];
        onChange([s, t]);
      }
      mode.current = { kind: "move", grab: at - s };
    }
    setHover(null);
    area.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const m = mode.current;
    const at = barAt(e.clientX);
    if (!m) {
      const where = near(e.clientX);
      area.current!.style.cursor = where === "a" || where === "b" ? "ew-resize" : where === "in" ? "grab" : "pointer";
      setHover(Math.max(0, Math.min(total - 1, Math.floor(at))));
      return;
    }
    const [s, t] = latest.current;
    let next: [number, number];
    if (m.kind === "move") {
      const len = t - s;
      const ns = Math.max(0, Math.min(total - len, Math.round(at - m.grab)));
      next = [ns, ns + len];
    } else if (m.kind === "a") next = [Math.max(0, Math.min(t - MIN_BARS, Math.round(at))), t];
    else next = [s, Math.max(s + MIN_BARS, Math.min(total, Math.round(at)))];
    if (next[0] !== s || next[1] !== t) {
      latest.current = next;
      onChange(next);
    }
  };
  const up = () => {
    if (!mode.current) return;
    mode.current = null;
    onSettled(latest.current);
  };

  const pct = (bar: number) => `${(bar / total) * 100}%`;
  const wide = ((b - a) / total) * width > 44;
  const mid = RULER + (height - RULER) / 2;
  return (
    <div className="flex overflow-hidden rounded-[16px] border border-hair bg-white">
      <div className="w-[112px] shrink-0 border-r border-hair bg-rail sm:w-[156px]" style={{ paddingTop: RULER + 3 }}>
        {info.tracks.map((t) => {
          const label = trackLabel(info, t);
          const on = t.clips.some(([c0, c1]) => c1 > a && c0 < b);
          return (
            <div
              key={t.index}
              title={label}
              className={`truncate px-3 text-[11.5px] transition-colors ${on ? "font-medium text-ink" : "text-faint"}`}
              style={{ height: rowH + 1, lineHeight: `${rowH + 1}px` }}
            >
              {tidy(label)}
            </div>
          );
        })}
      </div>
      <div className="min-w-0 flex-1 overflow-x-auto">
        <div
          ref={area}
          className="relative touch-none select-none"
          style={{ height, minWidth: total * MIN_BAR_PX }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={() => setHover(null)}
          role="group"
          aria-label={`Bars ${a + 1} to ${b}`}
        >
          <canvas ref={canvas} className="absolute inset-0 size-full" />
          {/* the chosen bars: the rest faded back, pink edges with grips, and the bars on the ruler */}
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute left-0 bg-white/50" style={{ top: RULER, bottom: 0, width: pct(a) }} />
            <div className="absolute right-0 bg-white/50" style={{ top: RULER, bottom: 0, left: pct(b) }} />
            <div className="absolute -ml-px w-[2px] bg-pink-deep" style={{ left: pct(a), top: RULER, bottom: 0 }} />
            <div className="absolute -ml-px w-[2px] bg-pink-deep" style={{ left: pct(b), top: RULER, bottom: 0 }} />
            <Grip left={pct(a)} top={mid - 16} />
            <Grip left={pct(b)} top={mid - 16} />
            <div
              className="absolute top-0 -ml-px grid place-items-center overflow-hidden bg-pink-deep text-[10.5px] font-semibold whitespace-nowrap text-white tabular-nums"
              style={{ left: pct(a), width: `calc(${pct(b - a)} + 2px)`, height: RULER - 4 }}
            >
              {wide ? `${a + 1}–${b}` : ""}
            </div>
            {hover !== null && (hover < a || hover >= b) && (
              <>
                <div className="absolute w-px bg-ink/15" style={{ left: pct(hover + 0.5), top: RULER, bottom: 0 }} />
                <div
                  className="absolute top-[3px] -translate-x-1/2 rounded-full bg-ink px-1.5 text-[10px] leading-[15px] font-medium text-white tabular-nums"
                  style={{ left: pct(hover + 0.5) }}
                >
                  {hover + 1}
                </div>
              </>
            )}
            {playhead}
          </div>
        </div>
      </div>
    </div>
  );
}

/** a handle on an edge of the window: a pink tab with two grip lines */
function Grip({ left, top }: { left: string; top: number }) {
  return (
    <div
      className="absolute flex h-8 w-2.5 -translate-x-1/2 items-center justify-center gap-[2px] rounded-[2px] bg-pink-deep shadow-[0_1px_2px_rgba(0,0,0,0.15)]"
      style={{ left, top }}
    >
      <span className="h-3 w-px bg-white/85" />
      <span className="h-3 w-px bg-white/85" />
    </div>
  );
}
