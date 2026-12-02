"use client";

import { ReactLenis } from "lenis/react";
import { AnimatePresence, LayoutGroup, motion, useMotionValueEvent, useScroll } from "motion/react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { GET, REPO } from "@/lib/site";
import { GitHub } from "./Icons";
import { Magnetic } from "./Magnetic";
import { RiffleMark } from "./Riffle";

/** Whether the opening riffle is over (the page's own entrances wait for it). */
const Ready = createContext(true);
export const useReady = () => useContext(Ready);

/** The page around everything: smooth scrolling, the opening (the mark riffles in the middle, then
 *  settles into the corner, as the app does on launch) and the bar on top. */
export function Shell({ children }: { children: ReactNode }) {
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
      <Nav ready={!intro} />
      <Ready.Provider value={!intro}>{children}</Ready.Provider>
    </LayoutGroup>
  );
}

const LINKS = [
  ["Demo", "#top"],
  ["How it works", "#how"],
  ["Looks", "#looks"],
];

function Nav({ ready }: { ready: boolean }) {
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
        <a
          href="#top"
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
            className="text-[19px] font-semibold tracking-[-0.03em] text-ink"
          >
            flipbook
          </motion.span>
        </a>
        <nav className="hidden items-center gap-9 md:flex">
          {LINKS.map(([name, href]) => (
            <a key={href} href={href} className="group relative text-[14px] text-muted transition-colors hover:text-ink">
              {name}
              <span className="absolute -bottom-1 left-0 h-px w-full origin-left scale-x-0 bg-pink transition-transform duration-300 ease-out-soft group-hover:scale-x-100" />
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-5">
          <a href={REPO} className="hidden text-muted transition-colors hover:text-ink sm:block" aria-label="Flipbook on GitHub">
            <GitHub className="size-[19px]" />
          </a>
          <Magnetic>
            <a
              href={GET}
              className="inline-flex h-9 items-center bg-ink px-4 text-[14px] font-medium text-white transition-colors hover:bg-pink"
            >
              Get Flipbook
            </a>
          </Magnetic>
        </div>
      </div>
    </motion.header>
  );
}
