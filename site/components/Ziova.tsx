"use client";

import { useEffect, useRef, useState } from "react";

// the eye opening the iris shows through, in % of the eye art (fltut/mascot.py SOCKET)
const SOCKET =
  "25.00% 47.20%, 26.12% 37.77%, 27.25% 34.04%, 28.38% 31.29%, 29.50% 30.25%, 30.63% 29.97%, 31.75% 29.70%, 32.88% 29.45%, 34.00% 29.23%, 35.12% 29.01%, 36.25% 28.82%, 37.38% 28.65%, 38.50% 28.49%, 39.62% 28.36%, 40.75% 28.24%, 41.88% 28.14%, 43.00% 28.05%, 44.12% 27.99%, 45.25% 27.94%, 46.38% 27.92%, 47.50% 27.91%, 48.62% 27.92%, 49.75% 27.94%, 50.88% 27.99%, 52.00% 28.05%, 53.12% 28.14%, 54.25% 28.24%, 55.38% 28.36%, 56.50% 28.49%, 57.62% 28.65%, 58.75% 28.82%, 59.88% 29.01%, 61.00% 29.23%, 62.12% 29.45%, 63.25% 29.70%, 64.38% 29.97%, 65.50% 30.25%, 66.62% 31.29%, 67.75% 34.04%, 68.88% 37.77%, 70.00% 47.20%, 68.88% 56.63%, 67.75% 60.36%, 66.62% 63.11%, 65.50% 65.32%, 64.38% 67.18%, 63.25% 68.77%, 62.12% 70.15%, 61.00% 71.36%, 59.88% 72.42%, 58.75% 73.35%, 57.62% 74.17%, 56.50% 74.88%, 55.38% 75.49%, 54.25% 76.01%, 53.12% 76.44%, 52.00% 76.79%, 50.88% 77.06%, 49.75% 77.25%, 48.62% 77.36%, 47.50% 77.40%, 46.38% 77.36%, 45.25% 77.25%, 44.12% 77.06%, 43.00% 76.79%, 41.88% 76.44%, 40.75% 76.01%, 39.62% 75.49%, 38.50% 74.88%, 37.38% 74.17%, 36.25% 73.35%, 35.12% 72.42%, 34.00% 71.36%, 32.88% 70.15%, 31.75% 68.77%, 30.63% 67.18%, 29.50% 65.32%, 28.38% 63.11%, 27.25% 60.36%, 26.12% 56.63%";

const LOOK_X = 0.3; // how far the iris slides, as a fraction of its size
const LOOK_UP = 0.09;
const LOOK_DOWN = 0.05;

/** Ziova, the eye that peeks into every video: here it watches your pointer. */
export function Ziova({ className = "" }: { className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const k = 1 / Math.max(1, Math.hypot(dx / 520, dy / 380));
      setLook({ x: Math.max(-1, Math.min(1, (dx / 520) * k)), y: Math.max(-1, Math.min(1, (dy / 380) * k)) });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return () => window.removeEventListener("pointermove", onMove);
    let t: number;
    const next = () => {
      t = window.setTimeout(() => {
        setBlink(true);
        window.setTimeout(() => setBlink(false), 140);
        next();
      }, 2600 + Math.random() * 3400);
    };
    next();
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.clearTimeout(t);
    };
  }, []);

  const ty = look.y * (look.y < 0 ? LOOK_UP : LOOK_DOWN) * 100;
  return (
    <div
      ref={box}
      className={`boil-soft relative aspect-[720/430] w-full transition-transform duration-[140ms] ${className}`}
      style={{ transform: blink ? "scaleY(0.12)" : undefined }}
      aria-hidden
    >
      <div className="absolute inset-0" style={{ clipPath: `polygon(${SOCKET})` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/media/eye/iris.png"
          alt=""
          className="absolute transition-transform duration-150 ease-out"
          style={{
            left: "30.42%",
            top: "18.6%",
            width: "34.17%",
            transform: `translate(${look.x * LOOK_X * 100}%, ${ty}%)`,
          }}
        />
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/media/eye/lids.png" alt="" className="absolute inset-0 size-full" />
    </div>
  );
}
