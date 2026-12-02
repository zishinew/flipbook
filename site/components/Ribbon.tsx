"use client";

import Image from "next/image";
import { motion, useAnimationFrame, useMotionValue, useScroll, useSpring, useTransform, useVelocity } from "motion/react";
import { useRef, type ReactNode } from "react";

const wrap = (min: number, max: number, v: number) => {
  const r = max - min;
  return ((((v - min) % r) + r) % r) + min;
};

/** A row that drifts on its own, runs faster while you scroll and turns around when you scroll back. */
function Drift({ children, speed = 2, className = "" }: { children: ReactNode; speed?: number; className?: string }) {
  const base = useMotionValue(0);
  const { scrollY } = useScroll();
  const v = useSpring(useVelocity(scrollY), { damping: 50, stiffness: 380 });
  const boost = useTransform(v, [0, 1000], [0, 4], { clamp: false });
  const x = useTransform(base, (b) => `${wrap(-50, 0, b)}%`);
  const dir = useRef(1);
  useAnimationFrame((_, delta) => {
    let move = dir.current * speed * (delta / 1000);
    const k = boost.get();
    if (k < -0.05) dir.current = -1;
    else if (k > 0.05) dir.current = 1;
    move += dir.current * Math.abs(move) * Math.abs(k);
    base.set(base.get() - move);
  });
  return (
    <div className={`flex overflow-hidden ${className}`}>
      <motion.div style={{ x }} className="flex shrink-0 flex-nowrap">
        {children}
        {children}
      </motion.div>
    </div>
  );
}

const FRAMES = [
  ["Hook", "your line, voiced"],
  ["Beat preview", "the drop, filmed"],
  ["serum 2 chords", "soloed"],
  ["serum 2 main mel", "notes light up"],
  ["serum 2 arp", "from the pattern"],
  ["serum 2 keys", "up to four"],
  ["Drums", "building to the drop"],
  ["Final beat", "everything"],
];

export function Ribbon() {
  return (
    <section aria-label="Every scene of the glacier tutorial" className="relative overflow-hidden py-24 sm:py-32">
      <div className="mx-auto mb-14 flex max-w-[1240px] items-end justify-between gap-8 px-5 sm:px-8">
        <h2 className="max-w-[680px] text-[34px] leading-[1.02] font-semibold tracking-[-0.04em] text-ink sm:text-[52px]">
          Built from the project.
          <span className="text-faint"> Not a screen recording.</span>
        </h2>
        <p className="hidden max-w-[330px] pb-1.5 text-[15px] leading-[1.55] text-muted md:block">
          It reads the tempo, channels, patterns, notes, the arrangement and the mixer straight from the .flp, then draws every
          scene fresh at 60 frames a second.
        </p>
      </div>

      <div className="relative left-1/2 w-[112vw] -translate-x-1/2 -rotate-[2.5deg]">
        <Drift speed={2.2}>
          {FRAMES.map(([title, note], i) => (
            <figure key={title} className="mr-4 w-[180px] shrink-0 sm:mr-5 sm:w-[220px]">
              <div className="relative aspect-[9/16] overflow-hidden bg-white outline outline-hair">
                <Image
                  src={`/media/frames/${i}.jpg`}
                  alt={`${title}: a frame from the glacier tutorial`}
                  fill
                  sizes="220px"
                  className="object-cover"
                />
              </div>
              <figcaption className="mt-3 flex items-baseline gap-2 text-[13px]">
                <span className="text-pink tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                <span className="font-medium text-ink">{title}</span>
                <span className="truncate text-muted">{note}</span>
              </figcaption>
            </figure>
          ))}
        </Drift>
        <Drift speed={-1.4} className="mt-10">
          {["playlist", "piano roll", "the drop", "drums", "your colour", "60 fps", "1080 × 1920", "the hook"].map((w) => (
            <span
              key={w}
              className="boil mr-10 flex shrink-0 items-center gap-10 text-[64px] leading-none font-semibold tracking-[-0.05em] whitespace-nowrap text-ink sm:text-[104px]"
            >
              {w}
              <span className="inline-block size-4 bg-pink sm:size-6" />
            </span>
          ))}
        </Drift>
      </div>
    </section>
  );
}
