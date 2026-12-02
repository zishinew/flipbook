"use client";
/* Picking from the project: its sounds (FL channels), playlist tracks, and a stretch of the song. */
import { useRef, useState } from "react";
import type { Channel, Info } from "@/lib/web-render";
import { playsIn, trackLabel } from "@/lib/plan";
import { Check } from "./ui";
import { usePlayButton, useStudio } from "./studio";

export const ROLES: [string, string][] = [
  ["drums", "Drums"],
  ["melodic", "Melodies & synths"],
  ["loop", "Loops & audio"],
  ["fx", "FX & transitions"],
  ["tag", "Tags"],
  ["other", "Other"],
];

/** tick the project's sounds, grouped; with `window` (the scene's bars) the ones that don't play there are grey */
export function ChannelPicker({
  value,
  onChange,
  channels,
  roles = ROLES.map(([r]) => r),
  window,
}: {
  value: number[];
  onChange: (v: number[]) => void;
  channels: Channel[];
  roles?: string[];
  /** the scene's bars [start, length]: sounds that don't play there are grey, and play from there */
  window?: [number, number];
}) {
  return (
    <div className="flex flex-col gap-5">
      {ROLES.filter(([r]) => roles.includes(r)).map(([role, title]) => {
        const chs = channels.filter((c) => c.role === role);
        if (!chs.length) return null;
        return (
          <div key={role}>
            <div className="mb-1.5 flex items-center gap-3 px-1">
              <span className="text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">{title}</span>
              <button
                type="button"
                className="text-[12px] text-faint hover:text-ink"
                onClick={() => onChange([...new Set([...value, ...chs.filter((c) => c.available).map((c) => c.index)])])}
              >
                All
              </button>
              <button type="button" className="text-[12px] text-faint hover:text-ink" onClick={() => onChange(value.filter((i) => !chs.some((c) => c.index === i)))}>
                None
              </button>
            </div>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {chs.map((c) => {
                const nowhere = !(c.plays ?? []).length;
                const here = window ? playsIn(c, window[0], window[1]) : true;
                return (
                  <div key={c.index} className="flex h-8 min-w-0 items-center justify-between gap-2 rounded-[10px] px-1.5 hover:bg-field">
                    <Check
                      checked={value.includes(c.index)}
                      disabled={!c.available}
                      dim={!here || nowhere}
                      onChange={(on) => onChange(on ? [...value, c.index] : value.filter((i) => i !== c.index))}
                    >
                      {c.name}
                    </Check>
                    <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-faint">
                      {!c.available ? "no audio" : nowhere ? "not in the song" : !here ? `bar ${Math.floor(c.plays![0][0]) + 1}` : ""}
                      {c.available && !nowhere && <PlaySound channel={c.index} bar={window?.[0] ?? c.plays![0][0]} />}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** a sound on its own, from the scene's bars (or where it plays nearest them) */
function PlaySound({ channel, bar }: { channel: number; bar: number }) {
  const studio = useStudio();
  const b = usePlayButton(`sound:${channel}`, () => studio.sound(channel, bar));
  return (
    <button
      type="button"
      title={b.error ?? (b.playing ? "Stop" : "Hear it on its own")}
      aria-label={b.playing ? "Stop" : "Play"}
      onClick={b.toggle}
      className={`grid size-6 place-items-center rounded-full transition-colors ${
        b.error ? "text-pink-deep" : b.playing || b.making ? "bg-pink text-white" : "text-faint hover:bg-black/[0.06] hover:text-ink"
      }`}
    >
      {b.making ? (
        <span className="size-2.5 animate-spin rounded-full border-[1.5px] border-white border-t-transparent" />
      ) : b.playing ? (
        <svg viewBox="0 0 16 16" className="size-2.5" fill="currentColor">
          <rect x="3" y="3" width="10" height="10" rx="1.5" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" className="ml-px size-2.5" fill="currentColor">
          <path d="M4 2.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 4 2.5Z" />
        </svg>
      )}
    </button>
  );
}

/** tick playlist tracks to show */
export function TrackPicker({ value, onChange, info }: { value: number[]; onChange: (v: number[]) => void; info: Info }) {
  return (
    <div className="grid gap-x-4 sm:grid-cols-2">
      {info.tracks.map((t) => (
        <div key={t.index} className="flex h-8 min-w-0 items-center gap-2 rounded-[10px] px-1.5 hover:bg-field">
          <span className="w-5 shrink-0 text-right text-[11px] text-faint tabular-nums">{t.index + 1}</span>
          <Check checked={value.includes(t.index)} onChange={(on) => onChange(on ? [...value, t.index] : value.filter((i) => i !== t.index))}>
            {trackLabel(info, t)}
          </Check>
        </div>
      ))}
    </div>
  );
}

/** The whole song as FL's playlist in miniature, the scene's stretch marked in pink: drag it to move,
 *  its right edge to change the length, or click somewhere to move it there. */
export function SongMap({
  info,
  start,
  bars,
  lit,
  marker,
  onChange,
}: {
  info: Info;
  start: number;
  bars: number;
  lit: Set<number>;
  marker?: number;
  onChange: (start: number, bars: number) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<[number, number] | null>(null);
  const drag = useRef<{ mode: "move" | "resize"; grab: number } | null>(null);
  const song = Math.ceil(info.song_bars);
  const total = Math.max(song, start + bars, 8);
  const [s0, n0] = live ?? [start, bars];
  const x = (b: number) => `${(b / total) * 100}%`;
  const rowH = 5;
  const height = 16 + 3 + info.tracks.length * (rowH + 1) + 4;
  const every = total > 128 ? 16 : total > 48 ? 8 : 4;

  const barAt = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * total;
  };
  const down = (e: React.PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    const endPx = ((start + bars) / total) * r.width;
    let s = start;
    if (Math.abs(px - endPx) < 9) drag.current = { mode: "resize", grab: 0 };
    else {
      const b = barAt(e.clientX);
      if (b < start || b > start + bars) s = Math.max(0, Math.min(song - bars, Math.floor(b)));
      drag.current = { mode: "move", grab: b - s };
    }
    setLive([s, bars]);
    area.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const r = area.current?.getBoundingClientRect();
    if (!r) return;
    if (!d) {
      const endPx = ((start + bars) / total) * r.width;
      area.current!.style.cursor = Math.abs(e.clientX - r.left - endPx) < 9 ? "ew-resize" : "grab";
      return;
    }
    const b = barAt(e.clientX);
    const [s, n] = live ?? [start, bars];
    if (d.mode === "resize") setLive([s, Math.max(1, Math.min(total - s, Math.round(b - s)))]);
    else setLive([Math.max(0, Math.min(song - n, Math.round(b - d.grab))), n]);
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    if (live && (live[0] !== start || live[1] !== bars)) onChange(live[0], live[1]);
    setLive(null);
  };

  return (
    <div
      ref={area}
      className="relative touch-none overflow-hidden rounded-[14px] bg-rail select-none"
      style={{ height }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {/* ruler */}
      {Array.from({ length: Math.ceil(total / every) }, (_, i) => (
        <span key={i} className="absolute top-0.5 text-[9.5px] text-muted tabular-nums" style={{ left: `calc(${x(i * every)} + 3px)` }}>
          {i * every + 1}
        </span>
      ))}
      {/* clips */}
      {info.tracks.map((t, r) =>
        t.clips.map(([a, b], k) => (
          <span
            key={`${t.index}-${k}`}
            className={`absolute rounded-[1px] ${lit.has(t.index) ? "bg-pink/85" : "bg-clip"}`}
            style={{ left: x(a), width: `max(1px, calc(${x(b - a)} - 1px))`, top: 19 + r * (rowH + 1), height: rowH }}
          />
        )),
      )}
      {marker !== undefined && (
        <span className="absolute top-[11px] size-0 -translate-x-1/2 border-x-[5px] border-t-[7px] border-x-transparent border-t-ink" style={{ left: x(marker) }} />
      )}
      {/* outside the scene's stretch, faded back */}
      <span className="pointer-events-none absolute top-4 bottom-0 left-0 bg-white/60" style={{ width: x(s0) }} />
      <span className="pointer-events-none absolute top-4 right-0 bottom-0 bg-white/60" style={{ left: x(s0 + n0) }} />
      <span
        className="pointer-events-none absolute top-4 bottom-0 border-x-2 border-pink-deep bg-pink-wash/40"
        style={{ left: x(s0), width: x(n0) }}
      >
        <span className="absolute top-1/2 -right-[4px] h-[18px] w-[6px] -translate-y-1/2 rounded-full bg-pink-deep" />
      </span>
    </div>
  );
}
