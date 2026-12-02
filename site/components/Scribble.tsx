"use client";

import { motion, useInView } from "motion/react";
import { useRef } from "react";

/** Pen marks that draw themselves on when they come into view, boiling like the videos' own
 *  "Circle it", "Underline" and "Arrow" overlays. */
const SHAPES = {
  circle: {
    viewBox: "0 0 320 130",
    paths: [
      "M58 92C30 76 34 42 86 26c58-18 150-18 196 2 38 17 30 52-4 70-46 24-150 28-208 10C30 96 18 70 40 50c18-16 52-26 92-30",
    ],
  },
  underline: {
    viewBox: "0 0 300 28",
    paths: ["M4 18C52 8 104 22 156 14S258 6 296 15"],
  },
  arrow: {
    viewBox: "0 0 170 120",
    paths: ["M8 96c34 18 98 14 140-58", "M118 44l31-10 6 32"],
  },
  arrowDown: {
    viewBox: "0 0 90 140",
    paths: ["M30 6c-26 36-18 84 26 118", "M30 112l28 14 6-30"],
  },
} as const;

export function Scribble({
  shape,
  className = "",
  delay = 0,
  width = 3,
  play,
}: {
  shape: keyof typeof SHAPES;
  className?: string;
  delay?: number;
  width?: number;
  /** draw when this turns true instead of when scrolled into view */
  play?: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -15% 0px" });
  const on = play ?? seen;
  const s = SHAPES[shape];
  return (
    <svg ref={ref} viewBox={s.viewBox} fill="none" className={`boil-soft overflow-visible ${className}`} aria-hidden>
      {s.paths.map((d, i) => (
        <motion.path
          key={i}
          d={d}
          className="stroke-pink"
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={on ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0 }}
          transition={{
            pathLength: { duration: i === 0 ? 0.7 : 0.25, delay: delay + (i === 0 ? 0 : 0.6), ease: [0.6, 0, 0.3, 1] },
            opacity: { duration: 0.01, delay: delay + (i === 0 ? 0 : 0.6) },
          }}
        />
      ))}
    </svg>
  );
}
