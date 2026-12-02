"use client";

import { motion } from "motion/react";
import { GET } from "@/lib/site";
import { Arrow } from "./Icons";
import { useReady } from "./Shell";
import { Stage } from "./Stage";

const EASE = [0.22, 1, 0.36, 1] as const;

function FadeUp({ children, delay, className = "" }: { children: React.ReactNode; delay: number; className?: string }) {
  const ready = useReady();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 14 }}
      animate={ready ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.8, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

export function Hero() {
  return (
    <section id="top" className="relative px-5 pt-32 sm:px-8 sm:pt-40">
      <div className="mx-auto flex max-w-[1240px] flex-col items-center text-center">
        <FadeUp delay={0.05}>
          <h1 className="boil max-w-[1080px] text-[44px] leading-[1.02] font-semibold tracking-[-0.025em] text-balance text-ink sm:text-[68px] lg:text-[80px]">
            Just make the music.
            <br />
            <span className="text-soft">Flipbook makes the videos.</span>
          </h1>
        </FadeUp>
        <FadeUp delay={0.18}>
          <p className="mx-auto mt-6 max-w-[560px] text-[18px] leading-[1.45] text-muted sm:text-[20px]">
            You&apos;re a producer, not a content creator. Open your FL Studio project and Flipbook turns it
            into the &ldquo;how I made this beat&rdquo; video, edited and ready to post.
          </p>
        </FadeUp>
        <FadeUp delay={0.28} className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <a
            href={GET}
            className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[16px] font-semibold tracking-[0.01em] text-white transition-colors hover:bg-[#333]"
          >
            Get Flipbook
            <span className="font-normal text-white/55">for Mac</span>
          </a>
          <a
            href="#how"
            className="group inline-flex h-12 items-center gap-2 rounded-full bg-black/[0.06] px-6 text-[16px] font-semibold tracking-[0.01em] text-ink transition-colors hover:bg-black/[0.1]"
          >
            See how it works
            <Arrow className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" />
          </a>
        </FadeUp>
      </div>

      <FadeUp delay={0.4} className="mx-auto mt-16 max-w-[1320px] sm:mt-20">
        <div className="overflow-hidden rounded-[28px] bg-field px-4 pt-10 pb-8 sm:rounded-[36px] sm:px-10 sm:pt-14 sm:pb-12">
          <Stage />
        </div>
      </FadeUp>
    </section>
  );
}
