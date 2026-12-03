"use client";

/* When an overlay is up, picked the way the song's section is: the scene's bars as a small FL
   playlist (the tracks playing in them), the overlay's stretch in a pink window to drag about or by
   its edges. Snaps to beats. Everything in the song's bars, from 0. (mac: TimeMap in SectionPicker.swift) */

import { useEffect, useRef, useState } from "react";
import type { Info } from "@/lib/web-render";
import { marks } from "./SectionPane";

/** "Bar 105, beat 1": a moment in the song's bars, from 0 */
export function barSpot(b: number): string {
  const bar = Math.floor(b + 1e-9);
  return `Bar ${bar + 1}, beat ${+((b - bar) * 4 + 1).toFixed(2)}`;
}

const RULER = 20;
const HEIGHT = 86;
const STEP = 0.25;

export function TimeMap({
  info,
  from,
  to,
  start,
  end,
  onChange,
  onSettled,
  playhead,
}: {
  /** the song's tracks, or none (a scene that plays a sample on its own) */
  info: Info | null;
  /** the scene's bars: [from, to) */
  from: number;
  to: number;
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  /** let go after moving it */
  onSettled: () => void;
  /** where the preview is in the scene, in seconds */
  playhead?: () => number | null;
}) {
  const span = Math.max(STEP, to - from);
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const mode = useRef<{ kind: "move"; grab: number } | { kind: "a" | "b" } | null>(null);
  const latest = useRef<[number, number]>([start, end]);
  useEffect(() => {
    latest.current = [start, end];
  });

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the tracks with something playing in the scene (the 8 that play most), in the song's order
  const rows = (() => {
    const on = (info?.tracks ?? [])
      .map((t, i) => ({ i, t, n: t.clips.reduce((s, [c0, c1]) => s + Math.max(0, Math.min(c1, to) - Math.max(c0, from)), 0) }))
      .filter((r) => r.n > 0);
    const keep = new Set([...on].sort((a, b) => b.n - a.n).slice(0, 8).map((r) => r.i));
    return on.filter((r) => keep.has(r.i));
  })();

  useEffect(() => {
    const c = canvas.current;
    if (!c || !width) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(HEIGHT * dpr);
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, HEIGHT);
    const css = getComputedStyle(c);
    const pink = css.getPropertyValue("--color-pink").trim() || "#ff2d6f";
    const x = (b: number) => ((b - from) / span) * width;
    const barW = x(from + 1) - x(from);
    const bodyH = HEIGHT - RULER - 3;
    const rowH = Math.max(2, Math.min(12, Math.floor(bodyH / Math.max(1, rows.length)) - 1));
    g.fillStyle = "#fbfbfb";
    g.fillRect(0, RULER, width, HEIGHT - RULER);
    // the overlay's stretch, washed pink under the clips
    g.globalAlpha = 0.08;
    g.fillStyle = pink;
    g.fillRect(x(start), RULER, x(end) - x(start), HEIGHT - RULER);
    g.globalAlpha = 1;
    // the ruler: the song's bar numbers, a tick on every beat when there's room
    const every = barW > 26 ? 1 : barW * 2 > 26 ? 2 : barW * 4 > 26 ? 4 : 8;
    g.font = `10px ${css.fontFamily}`;
    g.textBaseline = "top";
    for (let b = Math.ceil(from); b < to; b++) {
      g.fillStyle = "#cccccc";
      g.fillRect(Math.round(x(b)), RULER - 6, 1, 6);
      if ((b - Math.floor(from)) % every === 0) {
        g.fillStyle = "#8c8c8c";
        g.fillText(String(b + 1), x(b) + 3, 3);
      }
      if (barW / 4 >= 5)
        for (let q = 1; q < 4; q++) {
          const t = b + q / 4;
          if (t < to) {
            g.fillStyle = "#dedede";
            g.fillRect(Math.round(x(t)), RULER - 3, 1, 3);
          }
        }
      g.fillStyle = "#efefef";
      g.fillRect(Math.round(x(b)), RULER + 1, 1, HEIGHT - RULER);
    }
    g.fillStyle = "#e6e6e6";
    g.fillRect(0, RULER, width, 1);
    // the clips: grey with what's in them, pink while the overlay's up
    rows.forEach(({ i: r, t }, k) => {
      const y = RULER + 3 + k * (rowH + 1);
      for (const [c0, c1, , pattern] of t.clips) {
        if (c1 <= from || c0 >= to) continue;
        const cx = x(c0) + 0.5;
        const cw = Math.max(1, x(c1) - x(c0) - 1.5);
        const shape = new Path2D();
        shape.roundRect(cx, y, cw, rowH, Math.min(2, rowH / 4));
        const m = marks(c0, pattern, r, cx, y, cw, rowH, barW);
        g.fillStyle = "#dbdbdb";
        g.fill(shape);
        g.fillStyle = "#a6a6a6";
        g.fill(m);
        const lo = Math.max(c0, start);
        const hi = Math.min(c1, end);
        if (hi > lo) {
          g.save();
          g.beginPath();
          g.rect(x(lo), y, Math.max(1, x(hi) - x(lo)), rowH);
          g.clip();
          g.fillStyle = pink;
          g.fill(shape);
          g.fillStyle = "rgba(255,255,255,0.9)";
          g.fill(m);
          g.restore();
        }
      }
    });
  }, [width, start, end, from, to, span, rows.length, info]); // eslint-disable-line react-hooks/exhaustive-deps

  // the preview's playhead, kept up with on every frame
  useEffect(() => {
    if (!playhead || !info) return;
    const beat = 60 / info.tempo;
    let raf = 0;
    const tick = () => {
      const el = head.current;
      const t = playhead();
      const b = t === null ? null : from + t / beat / 4;
      if (el) {
        el.style.display = b === null || b < from || b > to ? "none" : "block";
        if (b !== null) el.style.left = `${((b - from) / span) * 100}%`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playhead, info, from, to, span]);

  const barAt = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    return from + ((clientX - r.left) / r.width) * span;
  };
  const snap = (b: number) => Math.round(b / STEP) * STEP;
  const near = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    const px = clientX - r.left;
    const [s, e] = latest.current;
    const xa = ((s - from) / span) * r.width;
    const xb = ((e - from) / span) * r.width;
    const da = Math.abs(px - xa);
    const db = Math.abs(px - xb);
    if (da < 7 && da <= db && !(px > xa && db < 7)) return "a";
    if (db < 7) return "b";
    return px > xa && px < xb ? "in" : "out";
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const at = barAt(e.clientX);
    const where = near(e.clientX);
    let [s, t] = latest.current;
    if (where === "a" || where === "b") mode.current = { kind: where };
    else {
      if (where === "out") {
        // somewhere else: it comes in there
        const len = t - s;
        s = Math.max(from, Math.min(to - len, Math.floor(at / STEP) * STEP));
        t = s + len;
        latest.current = [s, t];
        onChange(s, t);
      }
      mode.current = { kind: "move", grab: at - s };
    }
    area.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const m = mode.current;
    if (!m) {
      const where = near(e.clientX);
      area.current!.style.cursor = where === "a" || where === "b" ? "ew-resize" : where === "in" ? "grab" : "pointer";
      return;
    }
    const at = barAt(e.clientX);
    const [s, t] = latest.current;
    let next: [number, number];
    if (m.kind === "move") {
      const len = t - s;
      const ns = Math.max(from, Math.min(to - len, snap(at - m.grab)));
      next = [ns, ns + len];
    } else if (m.kind === "a") next = [Math.max(from, Math.min(t - STEP, snap(at))), t];
    else next = [s, Math.max(s + STEP, Math.min(to, snap(at)))];
    if (next[0] !== s || next[1] !== t) {
      latest.current = next;
      onChange(next[0], next[1]);
    }
  };
  const up = () => {
    if (!mode.current) return;
    mode.current = null;
    onSettled();
  };

  const pct = (b: number) => `${((b - from) / span) * 100}%`;
  const mid = RULER + (HEIGHT - RULER) / 2;
  return (
    <div className="overflow-hidden rounded-[12px] border border-hair bg-white">
      <div
        ref={area}
        className="relative touch-none select-none"
        style={{ height: HEIGHT }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="group"
        aria-label="When it's up"
      >
        <canvas ref={canvas} className="absolute inset-0 size-full" />
        {/* the window: the rest faded back, pink edges with grips, a strip on the ruler */}
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute left-0 bg-white/55" style={{ top: RULER, bottom: 0, width: pct(start) }} />
          <div className="absolute right-0 bg-white/55" style={{ top: RULER, bottom: 0, left: pct(end) }} />
          <div className="absolute -ml-px w-[2px] bg-pink-deep" style={{ left: pct(start), top: RULER, bottom: 0 }} />
          <div className="absolute -ml-px w-[2px] bg-pink-deep" style={{ left: pct(end), top: RULER, bottom: 0 }} />
          <div className="absolute -ml-px h-1 bg-pink-deep" style={{ left: pct(start), width: `calc(${((end - start) / span) * 100}% + 2px)`, top: RULER - 4 }} />
          <Grip left={pct(start)} top={mid - 11} />
          <Grip left={pct(end)} top={mid - 11} />
          <div ref={head} className="absolute top-0 bottom-0 hidden" style={{ left: 0 }}>
            <div className="absolute top-[14px] -left-1 size-0 border-x-4 border-t-[6px] border-x-transparent border-t-ink" />
            <div className="absolute -left-[0.75px] w-[1.5px] bg-ink" style={{ top: RULER, bottom: 0 }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Grip({ left, top }: { left: string; top: number }) {
  return (
    <div
      className="absolute flex h-[22px] w-2 -translate-x-1/2 items-center justify-center gap-[2px] rounded-[2px] bg-pink-deep shadow-[0_1px_2px_rgba(0,0,0,0.15)]"
      style={{ left: `clamp(4px, ${left}, calc(100% - 4px))`, top }}
    >
      <span className="h-2 w-px bg-white/85" />
      <span className="h-2 w-px bg-white/85" />
    </div>
  );
}
