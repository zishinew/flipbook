"use client";

import { motion, useInView } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Scribble } from "./Scribble";
import { Ziova } from "./Ziova";

/** Ziova peeks in from the edge of the page, the way it peeks into the videos, and watches you.
 *  Get too close and it ducks out of sight for a moment. */
export function ZiovaSection() {
  const section = useRef<HTMLElement>(null);
  const eye = useRef<HTMLDivElement>(null);
  const seen = useInView(section, { once: true, margin: "0px 0px -30% 0px" });
  const [ducked, setDucked] = useState(false);
  const [ducks, setDucks] = useState(0);

  useEffect(() => {
    if (!seen) return;
    let timer = 0;
    const move = (e: PointerEvent) => {
      const r = eye.current?.getBoundingClientRect();
      if (!r || timer) return;
      const d = Math.hypot(e.clientX - (r.left + r.width * 0.45), e.clientY - (r.top + r.height / 2));
      if (d < r.width * 0.32) {
        setDucked(true);
        setDucks((n) => n + 1);
        timer = window.setTimeout(() => {
          setDucked(false);
          timer = 0;
        }, 1500);
      }
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.clearTimeout(timer);
    };
  }, [seen]);

  return (
    <section id="ziova" ref={section} className="relative overflow-hidden bg-rail px-5 pt-32 pb-[66vw] sm:px-8 sm:pt-44 lg:pb-44">
      <div className="relative z-10 mx-auto max-w-[1240px]">
        <div className="max-w-[560px]">
          <div className="text-[13px] font-medium text-muted">Meet Ziova</div>
          <h2 className="mt-5 text-[48px] leading-[0.98] font-semibold tracking-[-0.05em] text-ink sm:text-[76px]">
            It&apos;s watching
            <br />
            the notes.
          </h2>
          <p className="mt-7 max-w-[460px] text-[18px] leading-[1.55] text-muted">
            Ziova peeks in from the edge of the frame, blinks, bobs, and keeps an eye on whatever&apos;s playing. Right now
            that&apos;s you.
          </p>
          <p className="mt-5 max-w-[460px] text-[15px] leading-[1.6] text-muted">
            Rather have your own mascot? Drop in any PNG or GIF. It peeks, bobs and boils the same way. Only Ziova&apos;s
            pupil follows the action, though.
          </p>
          <div className="mt-8 h-6 text-[14px] text-pink">
            {ducks > 0 && (
              <motion.span initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="boil-soft inline-block font-medium">
                {ducks === 1 ? "it's a little shy." : ducks < 4 ? "told you. shy." : "ok it likes you now. probably."}
              </motion.span>
            )}
          </div>
        </div>
      </div>

      {/* the eye, coming in from the right edge */}
      <div className="absolute right-0 bottom-[4vw] w-[70vw] sm:w-[52vw] lg:top-1/2 lg:bottom-auto lg:w-[560px] lg:-translate-y-1/2">
      <motion.div
        ref={eye}
        initial={{ x: "70%", rotate: -14 }}
        animate={seen ? { x: ducked ? "78%" : "14%", rotate: ducked ? -4 : -12 } : undefined}
        transition={ducked ? { duration: 0.28, ease: [0.5, 0, 0.75, 0] } : { type: "spring", stiffness: 90, damping: 13, delay: seen && ducks === 0 ? 0.3 : 0.1 }}
      >
        <motion.div animate={{ y: [0, -10, 0] }} transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}>
          <Ziova />
        </motion.div>
      </motion.div>
      </div>
      <div className="pointer-events-none absolute right-[30%] bottom-[18%] hidden items-end gap-1 lg:flex">
        <span className="boil-soft pb-2 text-[14px] text-pink">try booping it</span>
        <Scribble shape="arrow" className="h-[46px] w-[70px]" delay={1.2} width={2.4} />
      </div>
    </section>
  );
}
