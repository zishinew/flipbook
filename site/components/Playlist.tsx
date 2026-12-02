"use client";

import { useId } from "react";
import { notes, type Track } from "@/lib/song";

/** An FL-style playlist drawn flat: grey pattern clips with their notes cut out in white, and the
 *  ones inside the window [from, to) in pink. Bars count from 1. Stretches to its box. */
export function PlaylistArt({
  tracks,
  length,
  from,
  to,
  rowGap = 3,
  className = "",
}: {
  tracks: Track[];
  length: number;
  from: number;
  to: number;
  rowGap?: number;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const W = length * 20;
  const RH = 20;
  const H = tracks.length * RH;
  const clips = (fill: string) =>
    tracks.map((t, r) =>
      t.clips.map(([a, b]) => {
        const x = (a - 1) * 20 + 0.6;
        const w = (b - a) * 20 - 1.2;
        const y = r * RH + rowGap / 2;
        const h = RH - rowGap;
        return (
          <g key={`${r}-${a}`}>
            <rect x={x} y={y} width={w} height={h} fill={fill} />
            {notes(r, a, b).map((n, i) => (
              <rect
                key={i}
                x={x + n.x * w}
                y={y + n.y * h}
                width={Math.max(1.6, n.w * w)}
                height={1.6}
                fill="#fff"
                opacity={0.9}
              />
            ))}
          </g>
        );
      }),
    );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={className} aria-hidden>
      <defs>
        <clipPath id={`w${id}`}>
          <rect x={(from - 1) * 20} y={0} width={(to - from) * 20} height={H} />
        </clipPath>
      </defs>
      {Array.from({ length: length / 4 + 1 }, (_, i) => (
        <rect key={i} x={i * 80 - 0.3} y={0} width={0.6} height={H} fill="#e6e6e6" />
      ))}
      {clips("#cccccc")}
      <g clipPath={`url(#w${id})`}>{clips("#ff2d6f")}</g>
    </svg>
  );
}
