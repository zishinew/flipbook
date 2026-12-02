"use client";

import { motion } from "motion/react";
import { GET } from "@/lib/site";
import { Arrow } from "./Icons";
import { Magnetic } from "./Magnetic";
import { Scribble } from "./Scribble";
import { useReady } from "./Shell";
import { Stage } from "./Stage";

const EASE = [0.22, 1, 0.36, 1] as const;

/** one line of the headline: its letters come up out of the line, one after another */
function Line({ text, from = 0, className = "" }: { text: string; from?: number; className?: string }) {
  const ready = useReady();
  return (
    <span className={`block overflow-hidden pb-[0.08em] ${className}`}>
      {text.split("").map((c, i) => (
        <motion.span
          key={i}
          className="inline-block whitespace-pre"
          initial={{ y: "105%", rotate: 8 }}
          animate={ready ? { y: "0%", rotate: 0 } : undefined}
          transition={{ duration: 0.9, ease: EASE, delay: 0.05 + (from + i) * 0.028 }}
        >
          {c}
        </motion.span>
      ))}
    </span>
  );
}

function FadeUp({ children, delay, className = "" }: { children: React.ReactNode; delay: number; className?: string }) {
  const ready = useReady();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 16 }}
      animate={ready ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.8, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

export function Hero() {
  const ready = useReady();
  return (
    <section id="top" className="relative px-5 pt-28 sm:px-8 sm:pt-32 lg:pt-36">
      <div className="mx-auto max-w-[1240px]">
        <FadeUp delay={0} className="flex items-center gap-3 text-[13px] text-muted">
          <span className="h-px w-8 bg-ink" />
          Flipbook for Mac. FL Studio projects in, beat videos out.
        </FadeUp>

        <div className="mt-8 grid items-end gap-10 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
          <h1 className="boil text-[18vw] leading-[0.86] font-semibold tracking-[-0.06em] text-ink sm:text-[112px] lg:text-[136px]">
            <Line text="Your beat," />
            <span className="relative inline-block">
              <Line text="as a " from={10} className="inline-block align-top" />
              <span className="relative inline-block">
                <Line text="video." from={15} className="inline-block align-top text-pink" />
                <Scribble
                  shape="circle"
                  play={ready}
                  delay={0.85}
                  width={2.6}
                  className="pointer-events-none absolute -inset-x-[14%] -top-[18%] -bottom-[6%] h-[124%] w-[128%]"
                />
              </span>
            </span>
          </h1>

          <div className="max-w-[440px] lg:pb-5">
            <FadeUp delay={0.45}>
              <p className="text-[18px] leading-[1.5] text-muted sm:text-[19px]">
                Open your <span className="text-ink">.flp</span> and Flipbook cuts the &ldquo;how I made this beat&rdquo; video for
                you: the hook, every instrument soloed, the drums, the drop. Rendered at 1080 × 1920, ready to post.
              </p>
            </FadeUp>
            <FadeUp delay={0.55} className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
              <Magnetic>
                <a
                  href={GET}
                  className="group inline-flex h-12 items-center gap-2.5 bg-pink px-6 text-[16px] font-medium text-white transition-colors hover:bg-pink-deep"
                >
                  Get Flipbook
                  <Arrow className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
                </a>
              </Magnetic>
              <span className="text-[13px] leading-snug text-faint">
                For macOS 14 and later.
                <br />
                Source on GitHub.
              </span>
            </FadeUp>
          </div>
        </div>
      </div>

      <FadeUp delay={0.7} className="mt-14 sm:mt-20 lg:mt-12">
        <Stage />
      </FadeUp>
    </section>
  );
}
