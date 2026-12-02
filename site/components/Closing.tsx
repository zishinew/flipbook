"use client";

import { motion, useInView } from "motion/react";
import { useRef } from "react";
import { GET, REPO } from "@/lib/site";
import { GitHub } from "./Icons";
import { MarkPage } from "./Mark";
import { RiffleMark } from "./Riffle";

const EASE = [0.22, 1, 0.36, 1] as const;

const LINKS = [
  ["How it works", "#how"],
  ["Scenes", "#scenes"],
  ["Looks", "#looks"],
  ["GitHub", REPO],
];

export function Closing() {
  const ref = useRef<HTMLDivElement>(null);
  const on = useInView(ref, { once: true, margin: "0px 0px -20% 0px" });
  const rise = (delay: number) => ({
    initial: { opacity: 0, y: 14 },
    animate: on ? { opacity: 1, y: 0 } : undefined,
    transition: { duration: 0.8, ease: EASE, delay },
  });

  return (
    <>
      {/* the page ends on a rounded edge, over the footer */}
      <section className="relative z-10 rounded-b-[36px] bg-white px-5 pt-20 pb-32 sm:rounded-b-[48px] sm:px-8 sm:pt-28 sm:pb-44">
        <div ref={ref} className="mx-auto flex max-w-[1240px] flex-col items-center text-center">
          <RiffleMark size={64} play={on} />
          <motion.h2
            {...rise(0.1)}
            className="boil mt-10 max-w-[820px] text-[40px] leading-[1.04] font-semibold tracking-[-0.025em] text-balance text-ink sm:text-[60px]"
          >
            Spend the time on the next beat.
          </motion.h2>
          <motion.p {...rise(0.2)} className="mt-6 max-w-[540px] text-[18px] leading-[1.45] text-muted sm:text-[20px]">
            Open the project, pick the part you want to show and hit render. Flipbook does the editing. The
            code is on GitHub if you want to see how it works.
          </motion.p>
          <motion.div {...rise(0.3)} className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <a
              href={GET}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[16px] font-semibold tracking-[0.01em] text-white transition-colors hover:bg-[#333]"
            >
              Get Flipbook
              <span className="font-normal text-white/55">for Mac</span>
            </a>
            <a
              href={REPO}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-black/[0.06] px-6 text-[16px] font-semibold tracking-[0.01em] text-ink transition-colors hover:bg-black/[0.1]"
            >
              <GitHub className="size-[17px]" />
              Source on GitHub
            </a>
          </motion.div>
        </div>
      </section>

      <footer className="-mt-12 bg-ink px-5 pt-12 text-white sm:px-8">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-10 py-16 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-2.5">
              <MarkPage size={22} />
              <span className="text-[19px] font-semibold tracking-[-0.02em]">flipbook</span>
            </span>
            <p className="mt-3 max-w-[260px] text-[14px] leading-[1.5] text-white/50">
              The videos, made from your FL Studio project, so you can stay on the music. For Mac.
            </p>
          </div>
          <nav className="flex flex-col gap-2.5 text-[14px] sm:items-end">
            {LINKS.map(([name, href]) => (
              <a key={name} href={href} className="text-white/70 transition-colors hover:text-white">
                {name}
              </a>
            ))}
          </nav>
        </div>
        <div className="mx-auto flex max-w-[1240px] items-center justify-between border-t border-white/10 py-6 text-[13px] text-white/40">
          <span>Made by @yearofziova</span>
          <span>© 2026</span>
        </div>
      </footer>
    </>
  );
}
