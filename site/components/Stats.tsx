"use client";

import { animate, useInView } from "motion/react";
import { useEffect, useRef, useState } from "react";

function Count({ to, pad = 0 }: { to: number; pad?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -20% 0px" });
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const c = animate(0, to, { duration: 1.6, ease: [0.16, 1, 0.3, 1], onUpdate: (x) => setV(Math.round(x)) });
    return () => c.stop();
  }, [seen, to]);
  return (
    <span ref={ref} className="tabular-nums">
      {String(v).padStart(pad, "0")}
    </span>
  );
}

const STATS: { n: number; unit: string; label: string }[] = [
  { n: 60, unit: "fps", label: "Every frame drawn fresh, not captured off a screen." },
  { n: 1920, unit: "px", label: "Tall, 1080 wide. Vertical, ready for wherever you post." },
  { n: 3, unit: "min", label: "To render a 1:40 tutorial on an M4, two-second parts side by side." },
  { n: 0, unit: "keyframes", label: "It plans the scenes, the cuts and the camera itself." },
];

/** A band in the accent (it follows the colour you pick in Looks, like the rest of the page). */
export function Stats() {
  return (
    <section className="bg-pink px-5 py-20 text-white sm:px-8 sm:py-24">
      <div className="mx-auto grid max-w-[1240px] gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
        {STATS.map((s, i) => (
          <div key={s.unit} className={`lg:px-8 ${i > 0 ? "lg:border-l lg:border-white/25" : "lg:pl-0"}`}>
            <div className="flex items-baseline gap-2">
              <span className="text-[72px] leading-none font-semibold tracking-[-0.055em] sm:text-[88px]">
                <Count to={s.n} />
              </span>
              <span className="text-[17px] font-medium text-white/80">{s.unit}</span>
            </div>
            <p className="mt-4 max-w-[260px] text-[15px] leading-[1.5] text-white/80">{s.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
