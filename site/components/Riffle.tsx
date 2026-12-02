"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { MarkPage, wavePath } from "./Mark";

/** Pages in the stack that flip, above the logo at the bottom. */
const PAGES = 12;
/** Each page bends: it's three strips hinged together, the free edge trailing the binding. */
const STRIPS = 3;
const SLICE = 100 / STRIPS;

/** What's drawn on each page: the wave travels one whole cycle, its swing dipping and coming back,
 *  so the page under the last one is the logo again. Page 0 (the top) is the logo too. */
const DRAWN = Array.from({ length: PAGES }, (_, i) => {
  if (i === 0) return wavePath();
  const u = i / PAGES;
  return wavePath(-u * Math.PI * 2, 1 - 0.34 * Math.sin(Math.PI * u));
});

const CAST =
  "linear-gradient(90deg, rgba(0,0,0,0.42), rgba(0,0,0,0.14) 55%, rgba(0,0,0,0))";

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp(x);
  return c * c * (3 - 2 * c);
};

/** The mark, riffled like a flipbook under a thumb: the pages let go fast, several in the air at
 *  once, each one bending as it lifts off the binding, then they slow down and the last one stays
 *  down on the logo. It plays once each time `play` turns on, and always finishes. */
export function RiffleMark({
  size = 28,
  play = false,
  speed = 1,
  delay = 0,
  onDone,
}: {
  size?: number;
  play?: boolean;
  speed?: number;
  delay?: number;
  onDone?: () => void;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const running = useRef(false);
  const raf = useRef(0);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      running.current = false;
    },
    [],
  );

  useEffect(() => {
    const root = box.current;
    if (!play || running.current || !root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      done.current?.();
      return;
    }
    running.current = true;

    const pick = (attr: string) => {
      const out: HTMLElement[] = [];
      root.querySelectorAll<HTMLElement>(`[data-${attr}]`).forEach((el) => {
        out[Number(el.dataset[attr])] = el;
      });
      return out;
    };
    const page = pick("page");
    const strip = pick("strip");
    const shade = pick("shade");
    const cast = pick("cast");
    const stack = root.firstElementChild as HTMLElement;

    // when each page lets go, and how long it takes to go over: quick together at first, slower
    // and further apart towards the end
    const last = PAGES - 1;
    const start = Array.from({ length: PAGES }, (_, j) => (0.6 * Math.pow(j / last, 1.7)) / speed);
    const dur = Array.from({ length: PAGES }, (_, j) => (0.16 + 0.27 * Math.pow(j / last, 2)) / speed);
    const end = start[last] + dur[last];
    const settle = 0.42 / speed;
    const prog = new Float32Array(PAGES);

    for (const el of page) el.style.visibility = "visible";

    const t0 = performance.now();
    const tick = (now: number) => {
      const t = (now - t0) / 1000 - delay;

      for (let j = 0; j < PAGES; j++) {
        const p = clamp((t - start[j]) / dur[j]);
        if (p === prog[j] && p !== 0) continue;
        prog[j] = p;
        // the binding side swings over (slow off the stack, fast through the middle) while the
        // rest of the page lags behind it and catches up
        const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        const lift = -118 * e;
        const bend = 21 * Math.sin(Math.PI * p) * (1 - 0.35 * p);
        const angles = [lift, bend * 0.7, bend];
        let abs = 0;
        for (let k = 0; k < STRIPS; k++) {
          abs += angles[k];
          strip[j * STRIPS + k].style.transform = `rotateY(${angles[k].toFixed(2)}deg)`;
          const s = Math.sin((Math.min(90, Math.abs(abs)) * Math.PI) / 180);
          shade[j * STRIPS + k].style.opacity = (0.32 * s * s).toFixed(3);
        }
        page[j].style.opacity = (1 - smooth((-lift - 72) / 40)).toFixed(3);
        if (p >= 1) page[j].style.visibility = "hidden";
        // its shadow, on the page underneath
        cast[j].style.opacity = (0.55 * Math.sin(Math.PI * p) * (1 - (prog[j + 1] ?? 0))).toFixed(3);
      }

      // the stack bends a little under the thumb, and gives a small thump when the last page is down
      const press = smooth(t / 0.12) * (1 - smooth((t - end + 0.3 / speed) / (0.3 / speed)));
      const after = t - end;
      const thump = after > 0 ? 0.055 * Math.exp(-7 * after * speed) * Math.sin(18 * after * speed) : 0;
      stack.style.transform = `rotate(${(-2 * press).toFixed(3)}deg) scale(${(1 + 0.025 * press - thump).toFixed(4)})`;

      if (t < end + settle) {
        raf.current = requestAnimationFrame(tick);
        return;
      }
      for (let j = 0; j < PAGES; j++) {
        page[j].style.visibility = "hidden";
        page[j].style.opacity = "1";
        cast[j].style.opacity = "0";
        for (let k = 0; k < STRIPS; k++) {
          strip[j * STRIPS + k].style.transform = "";
          shade[j * STRIPS + k].style.opacity = "0";
        }
      }
      stack.style.transform = "";
      running.current = false;
      done.current?.();
    };
    raf.current = requestAnimationFrame(tick);
  }, [play, speed, delay]);

  const sw = Math.max(6.2, 130 / size);
  const w = size / STRIPS;

  /** strip k of page j, with the rest of the page hinged on its right edge */
  const strips = (j: number, k: number): ReactNode => (
    <span
      data-strip={j * STRIPS + k}
      className="absolute top-0 block"
      style={{ left: k === 0 ? 0 : w, width: w, height: size, transformOrigin: "0 50%", transformStyle: "preserve-3d" }}
    >
      <svg
        width={w + 0.6}
        height={size}
        viewBox={`${k * SLICE} 0 ${SLICE + 60 / size} 100`}
        preserveAspectRatio="none"
        className="absolute top-0 left-0 block"
        style={{ backfaceVisibility: "hidden" }}
        aria-hidden
      >
        <rect width="100" height="100" className="fill-pink" />
        <path d={DRAWN[j]} fill="none" stroke="#fff" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span
        data-shade={j * STRIPS + k}
        className="absolute top-0 left-0 block bg-black"
        style={{ width: w, height: size, opacity: 0, backfaceVisibility: "hidden" }}
      />
      {k + 1 < STRIPS && strips(j, k + 1)}
    </span>
  );

  return (
    <span ref={box} className="relative block" style={{ width: size, height: size }}>
      <span className="absolute inset-0 block will-change-transform">
        <span className="absolute inset-0 block">
          <MarkPage size={size} />
          <span data-cast={PAGES - 1} className="absolute inset-0 block" style={{ background: CAST, opacity: 0 }} />
        </span>
        {/* the top page is the last one drawn, so it's over the rest */}
        {Array.from({ length: PAGES }, (_, n) => PAGES - 1 - n).map((j) => (
          <span key={j} data-page={j} className="absolute inset-0 block" style={{ perspective: size * 3.2, visibility: "hidden" }}>
            {strips(j, 0)}
            {j > 0 && <span data-cast={j - 1} className="absolute inset-0 block" style={{ background: CAST, opacity: 0 }} />}
          </span>
        ))}
      </span>
    </span>
  );
}
