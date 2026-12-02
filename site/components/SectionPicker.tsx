"use client";

import { animate } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { SONG, SONG_LENGTH, playsIn } from "@/lib/song";
import { PlaylistArt } from "./Playlist";

const SUGGESTED: [number, number] = [17, 33]; // bars 17-32: the drop
const MIN = 2;

/** The section picker, on the page: the whole playlist with a pink window over the bars the scenes
 *  come from. Drag it, or its edges; what's in those bars is what the video plans from. */
export function SectionPicker({ autoplay = false }: { autoplay?: boolean }) {
  const [win, setWin] = useState<[number, number]>(autoplay ? [1, 17] : SUGGESTED);

  // shown off: it starts on the intro and glides to the drop, the way the app suggests it
  useEffect(() => {
    if (!autoplay) return;
    const c = animate(1, SUGGESTED[0], {
      duration: 1.3,
      delay: 0.5,
      ease: [0.65, 0, 0.35, 1],
      onUpdate: (v) => {
        const a = Math.round(v);
        setWin((w) => (w[0] === a ? w : [a, a + 16]));
      },
    });
    return () => c.stop();
  }, [autoplay]);
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: "move" | "a" | "b"; x0: number; w0: [number, number] } | null>(null);

  const barsPerPx = () => SONG_LENGTH / (area.current?.getBoundingClientRect().width || 1);

  const start = (e: React.PointerEvent, mode: "move" | "a" | "b") => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, x0: e.clientX, w0: win };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const db = Math.round((e.clientX - d.x0) * barsPerPx());
    let [a, b] = d.w0;
    if (d.mode === "move") {
      const len = b - a;
      a = Math.min(Math.max(1, a + db), SONG_LENGTH + 1 - len);
      b = a + len;
    } else if (d.mode === "a") {
      a = Math.min(Math.max(1, a + db), b - MIN);
    } else {
      b = Math.max(Math.min(SONG_LENGTH + 1, b + db), a + MIN);
    }
    if (a !== win[0] || b !== win[1]) setWin([a, b]);
  };
  const up = () => {
    drag.current = null;
  };

  const [a, b] = win;
  const melodies = SONG.filter((t) => t.group === "melody" && playsIn(t, a, b));
  const drums = SONG.filter((t) => t.group !== "melody" && playsIn(t, a, b));
  const inVideo = melodies.slice(0, 4);
  const extra = melodies.slice(4);
  const bars = b - a;
  const left = ((a - 1) / SONG_LENGTH) * 100;
  const width = (bars / SONG_LENGTH) * 100;

  return (
    <div className="grid border border-hair bg-white lg:grid-cols-[1fr_300px]">
      <div className="min-w-0 border-b border-hair lg:border-r lg:border-b-0">
        <div className="flex h-11 items-center justify-between border-b border-hair px-4">
          <span className="text-[13px] font-semibold text-ink">Which part of the song?</span>
          <span className="text-[12px] tabular-nums text-muted">
            Bars {a}–{b - 1} <span className="text-faint">· {bars} bars</span>
          </span>
        </div>
        <div className="flex">
          {/* track names */}
          <div className="w-[92px] shrink-0 border-r border-hair bg-rail pt-6 sm:w-[124px]">
            {SONG.map((t) => (
              <div
                key={t.name}
                className={`flex h-[26px] items-center truncate px-3 text-[11px] transition-colors sm:text-[11.5px] ${
                  playsIn(t, a, b) ? "text-ink" : "text-faint"
                }`}
              >
                {t.name}
              </div>
            ))}
          </div>
          {/* the playlist */}
          <div className="relative min-w-0 flex-1 select-none" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <div className="relative h-6 border-b border-hair">
              {Array.from({ length: SONG_LENGTH / 4 }, (_, i) => (
                <span
                  key={i}
                  className="absolute top-1.5 text-[10px] tabular-nums text-faint"
                  style={{ left: `calc(${((i * 4) / SONG_LENGTH) * 100}% + 3px)` }}
                >
                  {i * 4 + 1}
                </span>
              ))}
            </div>
            <div ref={area} className="relative" style={{ height: SONG.length * 26 }}>
              <PlaylistArt tracks={SONG} length={SONG_LENGTH} from={a} to={b} rowGap={6} className="absolute inset-0 size-full" />
              {/* the window */}
              <div
                className="absolute -top-6 bottom-0 cursor-grab touch-none bg-pink/[0.06] active:cursor-grabbing"
                style={{ left: `${left}%`, width: `${width}%` }}
                onPointerDown={(e) => start(e, "move")}
                role="group"
                aria-label={`Bars ${a} to ${b - 1}`}
              >
                <div className="absolute inset-x-0 top-0 h-6 bg-pink/90" />
                <div className="absolute top-0 left-0 grid h-6 w-full place-items-center overflow-hidden text-[10.5px] font-medium whitespace-nowrap text-white tabular-nums">
                  {bars >= 4 ? `${a}–${b - 1}` : ""}
                </div>
                <Handle side="left" onPointerDown={(e) => start(e, "a")} />
                <Handle side="right" onPointerDown={(e) => start(e, "b")} />
                <div
                  className="pointer-events-none absolute top-6 bottom-0 w-px bg-pink-deep"
                  style={{ animation: `sweep ${bars * 0.39}s linear infinite` }}
                />
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-hair px-4 py-2.5">
          <span className="text-[11.5px] text-muted">
            Drag the window, or its edges. <span className="hidden sm:inline">In the app, space plays just these bars.</span>
          </span>
          <button
            onClick={() => setWin(SUGGESTED)}
            className={`h-7 shrink-0 px-3 text-[12px] font-medium whitespace-nowrap transition-colors ${
              a === SUGGESTED[0] && b === SUGGESTED[1] ? "text-faint" : "bg-field text-ink hover:bg-[#ececec]"
            }`}
          >
            Back to the drop
          </button>
        </div>
      </div>

      {/* what it plans */}
      <div className="flex flex-col p-5">
        <div className="text-[10.5px] font-semibold tracking-[0.12em] text-muted">THE VIDEO IT PLANS</div>
        <ol className="mt-3 flex-1 text-[13px]">
          <Scene n="" title="Hook + beat preview" note="full mix" />
          {inVideo.map((t, i) => (
            <Scene key={t.name} n={String(i + 1)} title={t.name} note="piano roll" />
          ))}
          {extra.map((t) => (
            <Scene key={t.name} n="" title={t.name} note="left out" dim />
          ))}
          {drums.length > 0 && (
            <Scene n={String(inVideo.length + 1)} title="hard hitting drums" note={`${drums.length} sounds`} />
          )}
          <Scene n={String(inVideo.length + (drums.length ? 2 : 1))} title="final beat!" note="full mix" />
        </ol>
        {melodies.length === 0 && (
          <p className="mt-3 text-[12px] text-muted">No instruments play in these bars. Try the drop.</p>
        )}
      </div>
    </div>
  );
}

function Scene({ n, title, note, dim = false }: { n: string; title: string; note: string; dim?: boolean }) {
  return (
    <li className={`flex items-baseline gap-3 border-b border-hair py-[7px] last:border-0 ${dim ? "opacity-40" : ""}`}>
      <span className="w-3 text-[11px] text-pink tabular-nums">{n}</span>
      <span className="flex-1 truncate text-ink">{title}</span>
      <span className="text-[11px] text-muted">{note}</span>
    </li>
  );
}

function Handle({ side, onPointerDown }: { side: "left" | "right"; onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <div
      onPointerDown={onPointerDown}
      className={`absolute top-0 bottom-0 z-10 w-3 cursor-ew-resize touch-none ${side === "left" ? "-left-1.5" : "-right-1.5"}`}
    >
      <div className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-pink" />
      <div className="absolute top-1/2 left-1/2 h-6 w-[6px] -translate-x-1/2 -translate-y-1/2 bg-pink" />
    </div>
  );
}
