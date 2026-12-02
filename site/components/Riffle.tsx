"use client";

import { useEffect, useRef, useState } from "react";
import { MarkPage } from "./Mark";

/** The mark, riffling: its pages turn over one after another like a flipbook under your thumb,
 *  and the wave moves from page to page (the app's FlipbookMark). */
export function RiffleMark({
  size = 28,
  riffling = false,
  pace = 0.15,
}: {
  size?: number;
  riffling?: boolean;
  pace?: number;
}) {
  const [f, setF] = useState(0);
  const raf = useRef(0);

  useEffect(() => {
    if (!riffling) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t0 = performance.now();
    const tick = (t: number) => {
      setF((t - t0) / 1000 / pace);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [riffling, pace]);

  const k = Math.floor(f);
  const p = f - k;
  const e = p * p * (3 - 2 * p);
  if (!riffling || f === 0) return <MarkPage size={size} />;
  return (
    <span className="relative block" style={{ width: size, height: size, perspective: size * 3 }}>
      <span className="absolute inset-0">
        <MarkPage frame={k + 1} size={size} />
        <span className="absolute inset-0 bg-black" style={{ opacity: 0.1 * (1 - e) }} />
      </span>
      <span
        className="absolute inset-0 origin-left"
        style={{ transform: `rotateY(${-88 * e}deg)`, backfaceVisibility: "hidden" }}
      >
        <MarkPage frame={k} size={size} />
        <span className="absolute inset-0 bg-black" style={{ opacity: 0.22 * e }} />
      </span>
    </span>
  );
}
