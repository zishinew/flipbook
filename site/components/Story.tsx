"use client";

import { AnimatePresence, motion, useInView, useMotionValueEvent, useScroll, useSpring } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IPhone } from "./IPhone";
import { Mark } from "./Mark";
import { SectionPicker } from "./SectionPicker";

const EASE = [0.22, 1, 0.36, 1] as const;

const STEPS = [
  {
    title: "Open the .flp",
    body: "Drop the project on the window. For the real synth sounds, export split mixer tracks from FL first; Flipbook finds them next to the project on its own.",
  },
  {
    title: "Pick the drop",
    body: "It suggests the part where everything plays. Drag the window over the bars you want and hear just those bars. The plan follows: four instruments, the drums, the final beat.",
  },
  {
    title: "Hit render",
    body: "Tweak any scene or don't. The video is cut into two-second parts that render side by side on your Mac's cores, then joined. A 1:40 video takes about three minutes on an M4.",
  },
];

/** How it works, as you scroll: the steps on the left, and on the right the step itself, happening. */
export function Story() {
  const root = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const { scrollYProgress } = useScroll({ target: root, offset: ["start start", "end end"] });
  const bar = useSpring(scrollYProgress, { stiffness: 200, damping: 40 });
  useMotionValueEvent(scrollYProgress, "change", (v) => setStep(Math.min(2, Math.max(0, Math.floor(v * 3 * 0.999)))));

  return (
    <section id="how" className="relative bg-rail">
      {/* desktop: pinned while the three steps play */}
      <div ref={root} className="relative hidden h-[330vh] lg:block">
        <div className="sticky top-0 flex h-screen items-center overflow-hidden">
          <div className="mx-auto grid w-full max-w-[1240px] grid-cols-[400px_1fr] items-center gap-16 px-8">
            <div>
              <div className="text-[13px] font-medium text-muted">How it works</div>
              <div className="relative mt-10 pl-8">
                <div className="absolute top-1 bottom-1 left-0 w-px bg-hair" />
                <motion.div style={{ scaleY: bar }} className="absolute top-1 bottom-1 left-0 w-px origin-top bg-pink" />
                {STEPS.map((s, i) => (
                  <div key={s.title} className="relative py-5">
                    <motion.div
                      animate={{ scale: i === step ? 1 : 0.6, opacity: i <= step ? 1 : 0.4 }}
                      className={`absolute top-[30px] -left-[36px] size-[9px] ${i <= step ? "bg-pink" : "bg-[#d0d0d0]"}`}
                    />
                    <motion.h3
                      animate={{ color: i === step ? "#171717" : "#bdbdbd" }}
                      transition={{ duration: 0.4 }}
                      className="text-[40px] leading-[1.05] font-semibold tracking-[-0.04em]"
                    >
                      {s.title}
                    </motion.h3>
                    <AnimatePresence initial={false}>
                      {i === step && (
                        <motion.p
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.45, ease: EASE }}
                          className="overflow-hidden"
                        >
                          <span className="block pt-3 text-[16px] leading-[1.55] text-muted">{s.body}</span>
                        </motion.p>
                      )}
                    </AnimatePresence>
                  </div>
                ))}
              </div>
            </div>
            <div className="relative h-[560px]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={step}
                  initial={{ opacity: 0, y: 30, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -20, scale: 0.99 }}
                  transition={{ duration: 0.5, ease: EASE }}
                  className="absolute inset-0 flex items-center"
                >
                  <StepArt step={step} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>

      {/* phones and tablets: one after another */}
      <div className="px-5 py-24 sm:px-8 lg:hidden">
        <div className="text-[13px] font-medium text-muted">How it works</div>
        {STEPS.map((s, i) => (
          <MobileStep key={s.title} n={i}>
            <h3 className="text-[34px] leading-[1.05] font-semibold tracking-[-0.04em] text-ink">
              <span className="mr-3 text-pink tabular-nums">0{i + 1}</span>
              {s.title}
            </h3>
            <p className="mt-3 text-[16px] leading-[1.55] text-muted">{s.body}</p>
          </MobileStep>
        ))}
      </div>
    </section>
  );
}

function MobileStep({ n, children }: { n: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -25% 0px" });
  return (
    <div ref={ref} className="mt-14">
      {children}
      <div className="mt-8">{seen && <StepArt step={n} />}</div>
    </div>
  );
}

function StepArt({ step }: { step: number }) {
  if (step === 0) return <OpenArt />;
  if (step === 1)
    return (
      <div className="w-full">
        <SectionPicker autoplay />
      </div>
    );
  return <RenderArt />;
}

/* ---------- 01: the project drops in, and what's read from it ticks off ---------- */

const READ = ["Tempo", "Channels and their sounds", "Patterns and notes", "The playlist arrangement", "Mixer routing", "Stems, next to the .flp"];

function OpenArt() {
  const [landed, setLanded] = useState(false);
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    if (!landed) return;
    const id = window.setInterval(() => setTicks((t) => (t >= READ.length ? t : t + 1)), 170);
    return () => window.clearInterval(id);
  }, [landed]);

  return (
    <div className="grid w-full gap-6 sm:grid-cols-[1.1fr_1fr]">
      <div
        className={`relative grid h-[300px] place-items-center border transition-colors duration-500 sm:h-[420px] ${
          landed ? "border-pink bg-pink-wash" : "border-hair bg-white"
        }`}
      >
        <div className="text-center">
          <motion.div animate={{ opacity: landed ? 0 : 1 }} className="text-[14px] text-muted">
            Drop an .flp anywhere
            <div className="mt-1 text-[12px] text-faint">or New Project, ⌘N</div>
          </motion.div>
        </div>
        <motion.div
          initial={{ x: 160, y: -220, rotate: 14, opacity: 0 }}
          animate={{ x: 0, y: 0, rotate: -3, opacity: 1 }}
          transition={{ type: "spring", stiffness: 120, damping: 13, delay: 0.25 }}
          onAnimationComplete={() => setLanded(true)}
          className="absolute"
        >
          <FileTile />
        </motion.div>
      </div>
      <div className="flex flex-col justify-center">
        <div className="text-[12px] font-medium text-muted">Reading glacier.flp</div>
        <ul className="mt-4">
          {READ.map((r, i) => (
            <li key={r} className="flex items-center gap-3 border-b border-hair py-[11px] text-[15px]">
              <span className={`grid size-4 place-items-center transition-colors duration-300 ${i < ticks ? "bg-pink" : "bg-[#e4e4e4]"}`}>
                <motion.svg viewBox="0 0 12 12" className="size-3" initial={false}>
                  <motion.path
                    d="M2.5 6.2 5 8.6l4.6-5"
                    fill="none"
                    stroke="#fff"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: i < ticks ? 1 : 0 }}
                    transition={{ duration: 0.25 }}
                  />
                </motion.svg>
              </span>
              <span className={`transition-colors duration-300 ${i < ticks ? "text-ink" : "text-faint"}`}>{r}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function FileTile() {
  return (
    <div className="w-[132px] select-none">
      <div className="relative mx-auto h-[150px] w-[118px] bg-white shadow-[0_18px_40px_-16px_rgba(0,0,0,0.35),0_0_0_1px_rgba(0,0,0,0.08)] [clip-path:polygon(0_0,76%_0,100%_18%,100%_100%,0_100%)]">
        <div className="absolute top-0 right-0 h-[27px] w-[28px] bg-[#e9e9e9]" />
        <div className="absolute inset-x-0 bottom-5 text-center text-[22px] font-semibold tracking-[-0.03em] text-ink">FLP</div>
        <div className="absolute top-8 left-1/2 -translate-x-1/2">
          <svg viewBox="0 0 40 24" className="w-12" aria-hidden>
            {[0, 1, 2, 3, 4].map((r) =>
              [0, 1, 2, 3].map((c) =>
                (r + c * 2) % 3 !== 0 ? <rect key={`${r}${c}`} x={c * 10 + 0.5} y={r * 4.8} width="9" height="3.6" fill="#d0d0d0" /> : null,
              ),
            )}
          </svg>
        </div>
      </div>
      <div className="mt-2 text-center text-[13px] text-ink">glacier.flp</div>
    </div>
  );
}

/* ---------- 03: the parts render eight at a time, then the video flips through ---------- */

const PARTS = 48; // a 1:36 video in 2-second parts
const WORKERS = 8;
const ORDER = Array.from({ length: PARTS }, (_, i) => ({ i, jitter: ((i * 7919) % 13) / 13 }));

function RenderArt() {
  const [done, setDone] = useState(false);
  const [pct, setPct] = useState(0);
  const total = (PARTS / WORKERS) * 0.32 + 0.4;
  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const s = (t - t0) / 1000;
      setPct(Math.min(1, s / total));
      if (s < total) raf = requestAnimationFrame(tick);
      else setDone(true);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [total]);

  return (
    <div className="grid w-full items-center gap-10 sm:grid-cols-[1fr_auto]">
      <div>
        <div className="flex items-baseline justify-between text-[13px]">
          <span className="font-medium text-ink">{done ? "Rendered" : "Rendering"} glacier.mp4</span>
          <span className="tabular-nums text-muted">{Math.round(pct * 100)}%</span>
        </div>
        <div className="mt-3 h-[3px] bg-[#e4e4e4]">
          <div className="h-full bg-pink" style={{ width: `${pct * 100}%` }} />
        </div>
        <div className="mt-6 grid grid-cols-12 gap-[5px]">
          {ORDER.map(({ i, jitter }) => {
            const start = Math.floor(i / WORKERS) * 0.32 + jitter * 0.12;
            return (
              <span key={i} className="relative aspect-square bg-[#e4e4e4]">
                <span
                  className="absolute inset-0 origin-bottom bg-pink"
                  style={{ animation: `part-fill 0.34s ${start}s cubic-bezier(.2,.8,.2,1) both` }}
                />
              </span>
            );
          })}
        </div>
        <div className="mt-6 flex flex-wrap gap-x-6 gap-y-1 text-[12.5px] text-muted">
          <span>48 parts · 8 at a time</span>
          <span>1080 × 1920 · 60 fps</span>
          <span>joined without re-encoding</span>
        </div>
      </div>
      <motion.div
        initial={{ opacity: 0, y: 40, rotate: 4 }}
        animate={done ? { opacity: 1, y: 0, rotate: 0 } : undefined}
        transition={{ type: "spring", stiffness: 110, damping: 16 }}
        className="mx-auto w-[200px] sm:w-[220px]"
      >
        <IPhone>
          <FlipFrames />
        </IPhone>
      </motion.div>
    </div>
  );
}

/** the video's scenes flicking past, like a flipbook */
function FlipFrames() {
  const [k, setK] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setK((x) => (x + 1) % 8), 420);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="absolute top-1/2 left-0 aspect-[9/16] w-full -translate-y-1/2">
      {Array.from({ length: 8 }, (_, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={i}
          src={`/media/frames/${i}.jpg`}
          alt=""
          className="absolute inset-0 size-full object-cover"
          style={{ opacity: i === k ? 1 : 0 }}
        />
      ))}
      <span className="absolute right-[5cqw] bottom-[-7cqw] flex items-center gap-[1.5cqw] text-[3.2cqw] font-medium text-ink">
        <Mark size={11} /> glacier.mp4
      </span>
    </div>
  );
}
