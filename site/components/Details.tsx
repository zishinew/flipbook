"use client";

import { AnimatePresence, motion, useMotionValue, useSpring } from "motion/react";
import { useRef, useState } from "react";

const ROWS = [
  {
    title: "A hook that hits",
    body: "Type the line, add a voice. Pitch, bitcrush, a stutter on the beat, a graph EQ. Each word shows up as it's said.",
    img: 0,
  },
  {
    title: "Lands like a drop",
    body: "The beat rises under the hook and hits full on the preview's first frame, with your song's own risers and crashes on it.",
    img: 1,
  },
  {
    title: "Filmed, not screenshotted",
    body: "Close, angled shots, a new one every two bars. A punch on every kick, a tilt on every clap, timed from the notes.",
    img: 7,
  },
  {
    title: "Your master chain",
    body: "Soloed sounds go through a fit of your master's clipper and ceiling, so the drums sound like the drums in your mix.",
    img: 6,
  },
  {
    title: "Boils like it's hand-drawn",
    body: "Every frame is redrawn three ways and cycled at 10 fps, with dry-brush specks in the ink. Like the headlines here.",
    img: 3,
  },
  {
    title: "Reactions and overlays",
    body: "A meme and its sound, popped in on the beat, in the empty space under the notes. GIFs, petals, sparkles, arrows.",
    img: 2,
  },
];

/** The details as a list you run your pointer down; the frame for each follows it. */
export function Details() {
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 260, damping: 26, mass: 0.6 });
  const sy = useSpring(y, { stiffness: 260, damping: 26, mass: 0.6 });

  return (
    <section className="px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1240px]">
        <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-end">
          <h2 className="text-[40px] leading-[1.02] font-semibold tracking-[-0.045em] text-ink sm:text-[60px]">
            The stuff you&apos;d
            <br />
            spend all night on.
          </h2>
          <p className="max-w-[440px] text-[17px] leading-[1.55] text-muted lg:justify-self-end lg:pb-2">
            None of it needs keyframes. It&apos;s worked out from the project, and you can change any of it.
          </p>
        </div>

        <div
          ref={box}
          className="relative mt-16 border-t border-ink"
          onPointerMove={(e) => {
            const r = box.current!.getBoundingClientRect();
            x.set(e.clientX - r.left);
            y.set(e.clientY - r.top);
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ROWS.map((r, i) => (
            <div
              key={r.title}
              onPointerEnter={(e) => e.pointerType === "mouse" && setHover(i)}
              className="group grid cursor-default gap-2 border-b border-hair py-7 transition-colors md:grid-cols-[80px_1fr_minmax(0,400px)] md:items-baseline md:gap-8"
            >
              <span className="text-[13px] text-faint tabular-nums">{String(i + 1).padStart(2, "0")}</span>
              <h3
                className={`text-[30px] leading-[1.05] font-semibold tracking-[-0.04em] transition-[color,transform] duration-500 ease-out-soft sm:text-[44px] ${
                  hover === null || hover === i ? "text-ink" : "text-[#cfcfcf]"
                } ${hover === i ? "md:translate-x-3" : ""}`}
              >
                {r.title}
              </h3>
              <p className="text-[15px] leading-[1.55] text-muted">{r.body}</p>
            </div>
          ))}

          {/* the frame that follows the pointer */}
          <motion.div
            style={{ x: sx, y: sy }}
            className="pointer-events-none absolute top-0 left-0 z-10 hidden md:block"
          >
            <AnimatePresence>
              {hover !== null && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.6, rotate: -8 }}
                  animate={{ opacity: 1, scale: 1, rotate: -4 }}
                  exit={{ opacity: 0, scale: 0.7, rotate: 4 }}
                  transition={{ type: "spring", stiffness: 300, damping: 24 }}
                  className="relative -mt-[170px] ml-[36px] h-[300px] w-[169px] overflow-hidden bg-white shadow-[0_30px_60px_-20px_rgba(0,0,0,0.35),0_0_0_1px_rgba(0,0,0,0.06)]"
                >
                  {ROWS.map((r, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={i}
                      src={`/media/frames/${r.img}.jpg`}
                      alt=""
                      className="absolute inset-0 size-full object-cover transition-opacity duration-200"
                      style={{ opacity: hover === i ? 1 : 0 }}
                    />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
