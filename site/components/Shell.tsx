"use client";

import { ReactLenis } from "lenis/react";
import { AnimatePresence, LayoutGroup, motion, useMotionValueEvent, useScroll } from "motion/react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { GET, REPO } from "@/lib/site";
import { GitHub } from "./Icons";
import { RiffleMark } from "./Riffle";

/** Whether the opening riffle is over (the page's own entrances wait for it). */
const Ready = createContext(true);
export const useReady = () => useContext(Ready);

/** The page around everything: smooth scrolling, the opening (the mark riffles in the middle, then
 *  settles into the corner, as the app does on launch) and the bar on top. */
export function Shell({ children, base = "" }: { children: ReactNode; base?: string }) {
  const [intro, setIntro] = useState(true);
  const [smooth, setSmooth] = useState(false);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const skip = still || !!sessionStorage.getItem("fb-intro");
    const id = window.setTimeout(() => {
      setSmooth(!still && !window.matchMedia("(pointer: coarse)").matches);
      sessionStorage.setItem("fb-intro", "1");
      if (skip) setIntro(false);
    }, 0);
    // the riffle ends the intro when its last page is down; this is in case it never does
    const late = window.setTimeout(() => setIntro(false), skip ? 0 : 2600);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(late);
    };
  }, []);

  return (
    <LayoutGroup>
      {smooth && <ReactLenis root options={{ lerp: 0.11, anchors: { offset: -64 } }} />}
      <AnimatePresence>
        {intro && (
          <motion.div
            key="intro"
            className="intro fixed inset-0 z-[100] grid place-items-center bg-white"
            exit={{ opacity: 0, transition: { duration: 0.45 } }}
          >
            <motion.div layoutId="flipbook-mark" transition={{ type: "spring", stiffness: 170, damping: 24 }}>
              <RiffleMark size={84} play delay={0.12} onDone={() => setIntro(false)} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <Nav ready={!intro} base={base} />
      <Ready.Provider value={!intro}>{children}</Ready.Provider>
    </LayoutGroup>
  );
}

const LINKS = [
  ["How it works", "#how"],
  ["Scenes", "#scenes"],
  ["Looks", "#looks"],
  ["Web app", "/app"],
];

/** base: where the page's own anchors live ("/" when on another page) */
function Nav({ ready, base }: { ready: boolean; base: string }) {
  const { scrollY } = useScroll();
  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [hover, setHover] = useState(false);
  useMotionValueEvent(scrollY, "change", (y) => {
    const prev = scrollY.getPrevious() ?? 0;
    setHidden(y > 240 && y > prev + 2);
    if (y < prev - 2) setHidden(false);
    setScrolled(y > 8);
  });

  return (
    <motion.header
      animate={{ y: hidden ? -72 : 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,border-color] duration-300 ${
        scrolled ? "border-b border-hair bg-white/75 backdrop-blur-xl backdrop-saturate-150" : "border-b border-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between px-5 sm:px-8">
        <div className="flex items-center gap-10">
          <a
            href={`${base}#top`}
            aria-label="Flipbook"
            className="flex items-center gap-2.5"
            onPointerEnter={() => setHover(true)}
            onPointerLeave={() => setHover(false)}
          >
            <span className="block size-[22px]">
              {ready && (
                <motion.span layoutId="flipbook-mark" className="block" transition={{ type: "spring", stiffness: 170, damping: 24 }}>
                  <RiffleMark size={22} play={hover} speed={1.15} />
                </motion.span>
              )}
            </span>
            <motion.span
              initial={false}
              animate={{ opacity: ready ? 1 : 0, x: ready ? 0 : -6 }}
              transition={{ delay: 0.35, duration: 0.5 }}
              className="text-[19px] font-semibold tracking-[-0.02em] text-ink"
            >
              flipbook
            </motion.span>
          </a>
          <nav className="hidden items-center gap-7 md:flex">
            {LINKS.map(([name, href]) => (
              <a key={href} href={href.startsWith("#") ? base + href : href} className="text-[15px] font-medium text-ink/70 transition-colors hover:text-ink">
                {name}
              </a>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-4">
          <a href={REPO} className="hidden text-ink/70 transition-colors hover:text-ink sm:block" aria-label="Flipbook on GitHub">
            <GitHub className="size-[19px]" />
          </a>
          <span className="hidden h-5 w-px bg-hair sm:block" />
          <a
            href={GET}
            className="inline-flex h-9 items-center rounded-full bg-ink px-4 text-[15px] font-semibold tracking-[0.01em] text-white transition-colors hover:bg-[#333]"
          >
            Get Flipbook
          </a>
        </div>
      </div>
    </motion.header>
  );
}
