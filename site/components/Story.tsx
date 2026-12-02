"use client";

import { motion, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { MacBook } from "./MacBook";
import { Reveal } from "./Reveal";

/** Where the pointer is at a moment of the recording, in % of the app window. `down` holds from
 *  that key to the next one. */
type Key = { t: number; x: number; y: number; down?: boolean };

/** The three steps, each a screen recording of the app doing it (glacier.flp, start to finish).
 *  The recordings have no pointer, so it's drawn over them on the same timeline. */
const CLIPS: {
  title: string;
  body: string;
  src: string;
  poster: string;
  track: Key[];
  /** the seconds the .flp is being dragged in */
  carry?: [number, number];
}[] = [
  {
    title: "Open the .flp",
    body: "Drag your project onto the window.",
    src: "/media/how/open.mp4",
    poster: "/media/how/open.jpg",
    track: [
      { t: 0, x: 80, y: 78 },
      { t: 0.4, x: 80, y: 78, down: true },
      { t: 1.85, x: 26.4, y: 33, down: true },
      { t: 2.0, x: 26.4, y: 33 },
      { t: 3.4, x: 31, y: 44 },
    ],
    carry: [0.4, 2.0],
  },
  {
    title: "Pick the drop",
    body: "Slide the window over the bars you want to show.",
    src: "/media/how/pick.mp4",
    poster: "/media/how/pick.jpg",
    track: [
      { t: 0, x: 58, y: 70 },
      { t: 1.0, x: 84.5, y: 52 },
      { t: 1.52, x: 84.5, y: 52, down: true },
      { t: 1.64, x: 84.5, y: 52, down: true },
      { t: 2.06, x: 48.4, y: 52, down: true },
      { t: 2.16, x: 48.4, y: 52 },
      { t: 2.95, x: 48.4, y: 52, down: true },
      { t: 3.07, x: 48.4, y: 52, down: true },
      { t: 3.4, x: 84.5, y: 52, down: true },
      { t: 3.5, x: 84.5, y: 52 },
      { t: 4.4, x: 92.5, y: 94.7 },
      { t: 4.5, x: 92.5, y: 94.7, down: true },
      { t: 4.6, x: 92.5, y: 94.7 },
      { t: 7.9, x: 92.5, y: 94.7 },
      { t: 9.1, x: 62, y: 62 },
    ],
  },
  {
    title: "Hit render",
    body: "Change any scene if you want to. Then render.",
    src: "/media/how/render.mp4",
    poster: "/media/how/render.jpg",
    track: [
      { t: 0, x: 40, y: 60 },
      { t: 1.6, x: 9.3, y: 23.3 },
      { t: 2.12, x: 9.3, y: 23.3, down: true },
      { t: 2.24, x: 9.3, y: 23.3 },
      { t: 5.1, x: 9.3, y: 23.3 },
      { t: 5.7, x: 9.3, y: 35.1 },
      { t: 5.82, x: 9.3, y: 35.1, down: true },
      { t: 5.94, x: 9.3, y: 35.1 },
      { t: 8.0, x: 9.3, y: 35.1 },
      { t: 9.45, x: 95.3, y: 2.1 },
      { t: 9.62, x: 95.3, y: 2.1, down: true },
      { t: 9.74, x: 95.3, y: 2.1 },
      { t: 10.8, x: 78, y: 44 },
      { t: 13.7, x: 78, y: 44 },
      { t: 14.6, x: 64.6, y: 97.2 },
    ],
  },
];

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

function pointer(track: Key[], t: number) {
  let press = -1;
  for (let i = 0; i < track.length; i++) {
    const k = track[i];
    if (k.t > t) break;
    if (k.down && !track[i - 1]?.down) press = k.t;
  }
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (t < b.t) {
      const u = t <= a.t ? 0 : ease((t - a.t) / (b.t - a.t));
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, down: t >= a.t && !!a.down, press };
    }
  }
  const z = track[track.length - 1];
  return { x: z.x, y: z.y, down: !!z.down, press };
}

/** How it works: the real app on a MacBook, doing the three steps one after another. The lid opens
 *  as it scrolls up; click a step to watch it again. */
export function Story() {
  const still = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const cursor = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const file = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [seen, setSeen] = useState(false);
  const [paused, setPaused] = useState(false);
  const stepRef = useRef(0);
  const seenRef = useRef(false);
  const pausedRef = useRef(false);

  // the lid comes up and the screen wakes
  const { scrollYProgress } = useScroll({ target: box, offset: ["start 0.98", "start 0.3"] });
  const p = useSpring(scrollYProgress, { stiffness: 120, damping: 26, mass: 0.6 });
  const lidX = useTransform(p, [0, 1], still ? [0, 0] : [-84, 0]);
  const dark = useTransform(p, [0.55, 0.92], still ? [0, 0] : [1, 0]);

  const play = useCallback((i: number) => {
    videos.current.forEach((v, j) => {
      if (!v) return;
      if (j !== i) {
        v.pause();
        return;
      }
      if (seenRef.current && !pausedRef.current && !(still && !v.dataset.asked)) v.play().catch(() => {});
    });
  }, [still]);

  const go = (i: number, asked = true) => {
    const v = videos.current[i];
    if (v) {
      v.currentTime = 0;
      if (asked) v.dataset.asked = "1";
    }
    stepRef.current = i;
    pausedRef.current = false;
    setPaused(false);
    setStep(i);
    bars.current.forEach((b, j) => b && (b.style.transform = `scaleX(${j < i ? 1 : 0})`));
    play(i);
  };

  // play while it's on screen
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        seenRef.current = e.isIntersecting;
        if (e.isIntersecting) {
          setSeen(true);
          play(stepRef.current);
        } else videos.current.forEach((v) => v?.pause());
      },
      { threshold: 0.55 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [play]);

  // the pointer, the dragged file and the step's progress follow the recording
  useEffect(() => {
    if (!seen) return;
    let raf = 0;
    const tick = () => {
      const i = stepRef.current;
      const v = videos.current[i];
      const c = CLIPS[i];
      if (v && cursor.current && ring.current && file.current) {
        const t = v.currentTime;
        const at = pointer(c.track, t);
        cursor.current.style.left = `${at.x}%`;
        cursor.current.style.top = `${at.y}%`;
        cursor.current.style.transform = `scale(${at.down ? 0.88 : 1})`;
        const since = at.press < 0 ? 9 : t - at.press;
        ring.current.style.opacity = since < 0.45 ? String(0.55 * (1 - since / 0.45)) : "0";
        ring.current.style.transform = `translate(-50%, -50%) scale(${0.4 + Math.min(1, since / 0.45) * 1.1})`;
        let f = 0;
        if (c.carry) {
          const [a, b] = c.carry;
          f = Math.min(1, Math.max(0, (t - a) / 0.15)) * Math.min(1, Math.max(0, (b - t) / 0.15));
        }
        file.current.style.opacity = String(f * 0.92);
        file.current.style.left = `${at.x}%`;
        file.current.style.top = `${at.y}%`;
        file.current.style.transform = `translate(-50%, -62%) scale(${0.55 + 0.45 * f})`;
        const bar = bars.current[i];
        if (bar && v.duration) bar.style.transform = `scaleX(${Math.min(1, t / v.duration)})`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [seen]);

  const toggle = () => {
    const v = videos.current[stepRef.current];
    if (!v) return;
    v.dataset.asked = "1";
    if (v.paused) {
      pausedRef.current = false;
      setPaused(false);
      v.play().catch(() => {});
    } else {
      pausedRef.current = true;
      setPaused(true);
      v.pause();
    }
  };

  return (
    <section id="how" className="border-t border-hair px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1240px]">
        <Reveal>
          <h2 className="text-[40px] leading-[1.02] font-semibold tracking-[-0.045em] text-ink sm:text-[60px]">How it works</h2>
        </Reveal>

        <div ref={box} className="mx-auto mt-16 max-w-[1060px] sm:mt-20">
          <MacBook lid={{ rotateX: lidX }} glow={{ opacity: dark }}>
            <button
              onClick={toggle}
              className="absolute inset-0 block cursor-pointer overflow-hidden rounded-[0.6cqw] bg-white shadow-[0_0_0_0.06cqw_rgba(0,0,0,0.16)]"
              aria-label={paused ? "Play the recording" : "Pause the recording"}
            >
              {CLIPS.map((c, i) => (
                <video
                  key={c.src}
                  ref={(el) => {
                    videos.current[i] = el;
                  }}
                  src={c.src}
                  poster={c.poster}
                  muted
                  playsInline
                  preload="auto"
                  onEnded={() => {
                    if (stepRef.current === i) go((i + 1) % CLIPS.length, false);
                  }}
                  className="absolute inset-0 size-full object-cover"
                  style={{ opacity: i === step ? 1 : 0 }}
                  aria-label={`${c.title}, recorded in Flipbook`}
                />
              ))}

              {/* the window's controls, lit: the recording was made with it in the background */}
              {["#ff5f57", "#febc2e", "#28c840"].map((col, i) => (
                <span
                  key={col}
                  className="absolute block rounded-full"
                  style={{
                    left: `${[1.127, 2.746, 4.366][i]}%`,
                    top: "1.875%",
                    width: "0.775cqw",
                    height: "0.775cqw",
                    transform: "translate(-50%, -50%)",
                    background: col,
                    boxShadow: "inset 0 0 0 0.04cqw rgba(0,0,0,0.12)",
                  }}
                />
              ))}

              {/* the .flp, while it's dragged in */}
              <div ref={file} className="pointer-events-none absolute flex flex-col items-center" style={{ opacity: 0, width: "7cqw" }}>
                <FileIcon />
                <span className="mt-[0.3cqw] rounded-[0.3cqw] bg-[#2f6fe4] px-[0.45cqw] py-[0.08cqw] text-[0.9cqw] font-medium text-white">
                  glacier.flp
                </span>
              </div>

              {/* the pointer */}
              <div ref={cursor} className="pointer-events-none absolute" style={{ left: "60%", top: "70%", transformOrigin: "0 0" }}>
                <span ref={ring} className="absolute top-0 left-0 block size-[3cqw] rounded-full bg-black/40" style={{ opacity: 0 }} />
                <svg viewBox="0 0 16 22" className="relative block h-[1.75cqw] -translate-x-[8%] -translate-y-[4%]" aria-hidden>
                  <path
                    d="M1.5 1.2v16.4l4.1-3.9 2.7 6.2 2.9-1.2-2.6-6.1h5.7z"
                    fill="#0d0d0d"
                    stroke="#fff"
                    strokeWidth="1.3"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </button>
          </MacBook>

          {/* the steps: the one playing fills its line */}
          <div className="mt-14 grid grid-cols-3 gap-4 sm:mt-16 sm:gap-10">
            {CLIPS.map((c, i) => (
              <button key={c.title} onClick={() => go(i)} className="group relative flex cursor-pointer flex-col items-start pt-5 text-left">
                <span className="absolute inset-x-0 top-0 h-px bg-hair" />
                <span
                  ref={(el) => {
                    bars.current[i] = el;
                  }}
                  className="absolute inset-x-0 -top-px block h-[2px] origin-left bg-pink"
                  style={{ transform: "scaleX(0)" }}
                />
                <span className="block text-[13px] font-medium text-pink tabular-nums">0{i + 1}</span>
                <span
                  className={`mt-2 block text-[17px] leading-[1.1] font-semibold tracking-[-0.03em] transition-colors duration-300 sm:text-[26px] ${
                    i === step ? "text-ink" : "text-faint group-hover:text-muted"
                  }`}
                >
                  {c.title}
                </span>
                <span
                  className={`mt-2.5 hidden text-[15px] leading-[1.5] transition-colors duration-300 sm:block ${
                    i === step ? "text-muted" : "text-faint"
                  }`}
                >
                  {c.body}
                </span>
              </button>
            ))}
          </div>
          <motion.p
            key={step}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-4 text-[15px] leading-[1.5] text-muted sm:hidden"
          >
            {CLIPS[step].body}
          </motion.p>
        </div>
      </div>
    </section>
  );
}

/** a project file's icon, as Finder draws it while you drag it */
function FileIcon() {
  return (
    <svg viewBox="0 0 48 60" className="block w-[4.2cqw] drop-shadow-[0_0.3cqw_0.6cqw_rgba(0,0,0,0.25)]" aria-hidden>
      <path d="M4 2h28l12 12v42a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#fff" stroke="#cfcfcf" strokeWidth="1" />
      <path d="M32 2v10a2 2 0 0 0 2 2h10" fill="#ececec" stroke="#cfcfcf" strokeWidth="1" />
      <g fill="#d2d2d2">
        <rect x="10" y="20" width="9" height="3" />
        <rect x="21" y="20" width="9" height="3" />
        <rect x="10" y="25" width="5" height="3" />
        <rect x="17" y="25" width="13" height="3" />
        <rect x="10" y="30" width="14" height="3" />
        <rect x="26" y="30" width="6" height="3" />
      </g>
      <text x="24" y="50" textAnchor="middle" fontSize="10" fontWeight="700" fill="#171717" fontFamily="inherit">
        FLP
      </text>
    </svg>
  );
}
