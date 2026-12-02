"use client";

import { motion, useInView } from "motion/react";
import { useRef } from "react";
import { GET, REPO } from "@/lib/site";
import { Arrow, Chevron, GitHub } from "./Icons";
import { Magnetic } from "./Magnetic";
import { RiffleMark } from "./Riffle";
import { Wordmark } from "./Mark";

const EASE = [0.22, 1, 0.36, 1] as const;

function Words({ text, on, from = 0, className = "" }: { text: string; on: boolean; from?: number; className?: string }) {
  return (
    <span className={`block overflow-hidden pb-[0.06em] ${className}`}>
      {text.split(" ").map((w, i) => (
        <motion.span
          key={i}
          className="mr-[0.22em] inline-block"
          initial={{ y: "110%" }}
          animate={on ? { y: "0%" } : undefined}
          transition={{ duration: 0.9, ease: EASE, delay: (from + i) * 0.07 }}
        >
          {w}
        </motion.span>
      ))}
    </span>
  );
}

export function Closing() {
  const ref = useRef<HTMLDivElement>(null);
  const on = useInView(ref, { once: true, margin: "0px 0px -20% 0px" });
  return (
    <>
      <section className="px-5 py-32 sm:px-8 sm:py-48">
        <div ref={ref} className="mx-auto flex max-w-[1240px] flex-col items-center text-center">
          <RiffleMark size={88} riffling={on} pace={0.18} />
          <h2 className="boil mt-12 text-[15vw] leading-[0.92] font-semibold tracking-[-0.06em] text-ink sm:text-[112px] lg:text-[132px]">
            <Words text="Bounce the beat." on={on} />
            <Words text="Get the video." on={on} from={3} className="text-pink" />
          </h2>
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={on ? { opacity: 1, y: 0 } : undefined}
            transition={{ duration: 0.8, ease: EASE, delay: 0.6 }}
            className="mt-14 flex flex-wrap items-center justify-center gap-x-8 gap-y-4"
          >
            <Magnetic>
              <a
                href={GET}
                className="group inline-flex h-14 items-center gap-3 bg-pink px-8 text-[17px] font-medium text-white transition-colors hover:bg-pink-deep"
              >
                Get Flipbook
                <Arrow className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </a>
            </Magnetic>
            <a href={REPO} className="group inline-flex items-center gap-1.5 text-[16px] font-medium text-ink hover:text-pink">
              <GitHub className="size-4" /> Source on GitHub
              <Chevron className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </a>
          </motion.div>
          <p className="mt-6 text-[13px] text-faint">For macOS 14 and later. Needs Python 3.10+ and ffmpeg.</p>
        </div>
      </section>

      <footer className="border-t border-hair px-5 sm:px-8">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-6 py-10 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Wordmark size={15} />
            <span className="text-faint">made by @yearofziova</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#top" className="hover:text-ink">
              Back to the top
            </a>
            <a href={REPO} className="hover:text-ink">
              GitHub
            </a>
            <span className="text-faint">© 2026</span>
          </div>
        </div>
      </footer>
    </>
  );
}
