"use client";

import { useLenis } from "lenis/react";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { MacBook } from "./MacBook";

const EASE = [0.22, 1, 0.36, 1] as const;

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

/** How it works, as you scroll: the section stays put while the steps go by on the left, and the
 *  MacBook on the right plays each one, recorded in the real app. The lid opens on the way in. */
export function Story() {
  const still = useReducedMotion();
  const lenis = useLenis();
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const segs = useRef<(HTMLSpanElement | null)[]>([]);
  const bar = useRef<HTMLSpanElement | null>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const file = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const stepRef = useRef(0);
  const open = useRef(false);
  const inView = useRef(false);
  const held = useRef(false);
  const again = useRef(0);

  /** play the step's recording if the lid is up and it's on screen, and only that one */
  const sync = useCallback(() => {
    const on = open.current && inView.current && !held.current && !still;
    videos.current.forEach((v, j) => {
      if (!v) return;
      if (j === stepRef.current && on) v.play().catch(() => {});
      else v.pause();
    });
  }, [still]);

  const show = useCallback(
    (i: number) => {
      if (i === stepRef.current) return;
      window.clearTimeout(again.current);
      stepRef.current = i;
      held.current = false;
      setStep(i);
      const v = videos.current[i];
      if (v) v.currentTime = 0;
      segs.current.forEach((b, j) => b && (b.style.transform = `scaleX(${j < i ? 1 : 0})`));
      sync();
    },
    [sync],
  );

  // where you are in the section is the step
  const { scrollYProgress } = useScroll({ target: root, offset: ["start start", "end end"] });
  const line = useSpring(scrollYProgress, { stiffness: 200, damping: 40 });
  useMotionValueEvent(scrollYProgress, "change", (v) => show(Math.min(2, Math.max(0, Math.floor(v * 3 * 0.999)))));

  // the lid comes up and the screen wakes as the section arrives; the first step starts once it's open
  const { scrollYProgress: arrive } = useScroll({ target: root, offset: ["start end", "start start"] });
  const p = useSpring(arrive, { stiffness: 120, damping: 26, mass: 0.6 });
  const lidX = useTransform(p, [0.25, 0.92], still ? [0, 0] : [-84, 0]);
  const dark = useTransform(p, [0.6, 0.97], still ? [0, 0] : [1, 0]);
  useMotionValueEvent(arrive, "change", (v) => {
    const o = v > 0.9;
    if (o !== open.current) {
      open.current = o;
      sync();
    }
  });

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    open.current = arrive.get() > 0.9;
    const io = new IntersectionObserver(
      ([e]) => {
        inView.current = e.isIntersecting;
        sync();
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      window.clearTimeout(again.current);
    };
  }, [arrive, sync]);

  // the pointer, the dragged file and how far the recording is follow its clock
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const i = stepRef.current;
      const v = videos.current[i];
      const c = CLIPS[i];
      if (v && inView.current && cursor.current && ring.current && file.current) {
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
        const k = v.duration ? `scaleX(${Math.min(1, t / v.duration)})` : "scaleX(0)";
        if (bar.current) bar.current.style.transform = k;
        if (segs.current[i]) segs.current[i]!.style.transform = k;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  /** a step's own stretch of the scroll */
  const jump = (i: number) => {
    const el = root.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const y = top + ((i + 0.5) / 3) * (el.offsetHeight - window.innerHeight);
    if (lenis) lenis.scrollTo(y, { duration: 1.1 });
    else window.scrollTo({ top: y, behavior: still ? "auto" : "smooth" });
  };

  /** the screen: pause and play, or with reduced motion, start it */
  const toggle = () => {
    const v = videos.current[stepRef.current];
    if (!v) return;
    if (v.paused) {
      held.current = false;
      v.play().catch(() => {});
    } else {
      held.current = true;
      v.pause();
    }
  };

  return (
    <section id="how" className="relative">
      <div ref={root} className="relative h-[340vh]">
        <div ref={stage} className="sticky top-0 flex h-svh items-center overflow-hidden">
          <div className="mx-auto flex w-full max-w-[1320px] flex-col px-5 pt-10 sm:px-8 lg:grid lg:grid-cols-[minmax(0,290px)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:pt-0">
            {/* the steps */}
            <div className="order-2 mt-8 lg:order-1 lg:mt-0">
              <div className="hidden text-[15px] font-semibold text-ink lg:block">How it works</div>

              {/* desktop: down the side, the line filling as you go */}
              <div className="relative mt-10 hidden pl-8 lg:block">
                <div className="absolute top-1 bottom-1 left-0 w-px bg-hair" />
                <motion.div style={{ scaleY: line }} className="absolute top-1 bottom-1 left-0 w-px origin-top bg-pink" />
                {CLIPS.map((c, i) => (
                  <button key={c.title} onClick={() => jump(i)} className="relative block w-full cursor-pointer py-5 text-left">
                    <motion.span
                      animate={{ scale: i === step ? 1 : 0.6, opacity: i <= step ? 1 : 0.4 }}
                      className={`absolute top-[31px] -left-[37px] block size-[11px] rounded-full ${i <= step ? "bg-pink" : "bg-[#d0d0d0]"}`}
                    />
                    <motion.span
                      animate={{ color: i === step ? "#171717" : "#bdbdbd" }}
                      transition={{ duration: 0.4 }}
                      className="block text-[36px] leading-[1.08] font-semibold tracking-[-0.02em]"
                    >
                      {c.title}
                    </motion.span>
                    <AnimatePresence initial={false}>
                      {i === step && (
                        <motion.span
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.45, ease: EASE }}
                          className="block overflow-hidden"
                        >
                          <span className="block pt-3 text-[16px] leading-[1.55] text-muted">{c.body}</span>
                          <span className="mt-4 block h-[3px] w-[200px] overflow-hidden rounded-full bg-black/[0.08]">
                            <span
                              ref={(el) => {
                                bar.current = el;
                              }}
                              className="block h-full origin-left bg-pink"
                              style={{ transform: "scaleX(0)" }}
                            />
                          </span>
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </button>
                ))}
              </div>

              {/* phones: one at a time under the laptop */}
              <div className="lg:hidden">
                <div className="flex gap-2">
                  {CLIPS.map((c, i) => (
                    <span key={c.title} className="relative h-[3px] flex-1 overflow-hidden rounded-full bg-black/[0.08]">
                      <span
                        ref={(el) => {
                          segs.current[i] = el;
                        }}
                        className="absolute inset-0 origin-left bg-pink"
                        style={{ transform: `scaleX(${i < step ? 1 : 0})` }}
                      />
                    </span>
                  ))}
                </div>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={step}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.28, ease: EASE }}
                    className="mt-5"
                  >
                    <div className="text-[14px] text-muted tabular-nums">Step {step + 1} of {CLIPS.length}</div>
                    <h3 className="mt-1 text-[28px] leading-[1.1] font-semibold tracking-[-0.02em] text-ink">{CLIPS[step].title}</h3>
                    <p className="mt-2 text-[15px] leading-[1.5] text-muted">{CLIPS[step].body}</p>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* the laptop */}
            <div className="order-1 lg:order-2">
              <div className="mb-5 text-[15px] font-semibold text-ink lg:hidden">How it works</div>
              <div className="rounded-[24px] bg-field px-[3.5%] pt-[4.5%] pb-[4%] sm:rounded-[36px]">
                <div className="mx-auto w-full" style={{ maxWidth: "calc((100svh - 230px) * 1.65)" }}>
                  <MacBook lid={{ rotateX: lidX }} glow={{ opacity: dark }}>
                    <button
                      onClick={toggle}
                      className="absolute inset-0 block cursor-pointer overflow-hidden rounded-[0.6cqw] bg-white shadow-[0_0_0_0.06cqw_rgba(0,0,0,0.16)]"
                      aria-label="Pause or play the recording"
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
                            // hold the last frame a moment, then go again while you stay on this step
                            window.clearTimeout(again.current);
                            again.current = window.setTimeout(() => {
                              const v = videos.current[i];
                              if (!v || stepRef.current !== i) return;
                              v.currentTime = 0;
                              sync();
                            }, 1400);
                          }}
                          className="absolute inset-0 size-full object-cover transition-opacity duration-300"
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
                      <div ref={cursor} className="pointer-events-none absolute" style={{ left: "80%", top: "78%", transformOrigin: "0 0" }}>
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
                </div>
              </div>
            </div>
          </div>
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
