"use client";

import { AnimatePresence, motion, useMotionValue, useScroll, useSpring, useTransform } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEMO_SCENES, VIDEO_LENGTH } from "@/lib/site";
import { AppWindow } from "./AppWindow";
import { Speaker } from "./Icons";
import { IPhone } from "./IPhone";
import { Mark } from "./Mark";
import { Scribble } from "./Scribble";
import { useAnalyser, Visualizer } from "./Visualizer";

/** The hero's product shot, working: Flipbook's editor with the glacier tutorial open, and an iPhone
 *  playing the video it rendered. The sidebar follows the phone; click a scene and the phone jumps
 *  there. Tap the phone for sound, and the spectrum behind it starts moving with the beat. */
export function Stage() {
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const [muted, setMuted] = useState(true);
  const [selected, setSelected] = useState(0);
  const userPaused = useRef(false);
  const lastActive = useRef(0);
  const { analyser, enable } = useAnalyser(video);

  const activeAt = useCallback((s: number) => {
    let k = 0;
    DEMO_SCENES.forEach((sc, i) => {
      if (sc.start !== null && s >= sc.start - 0.05) k = i;
    });
    return k;
  }, []);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !userPaused.current) v.play().catch(() => {});
        else if (!e.isIntersecting) v.pause();
      },
      { threshold: 0.25 },
    );
    io.observe(v);
    return () => io.disconnect();
  }, []);

  const onTime = () => {
    const v = video.current;
    if (!v) return;
    setT(v.currentTime);
    const k = activeAt(v.currentTime);
    if (k !== lastActive.current) {
      lastActive.current = k;
      setSelected(k);
    }
  };

  const go = (i: number) => {
    setSelected(i);
    const sc = DEMO_SCENES[i];
    const v = video.current;
    if (sc.start === null || !v) return;
    v.currentTime = sc.start + 0.02;
    lastActive.current = i;
    userPaused.current = false;
    v.play().catch(() => {});
  };

  const sound = () => {
    const v = video.current;
    if (!v) return;
    if (v.muted) enable();
    v.muted = !v.muted;
    setMuted(v.muted);
    if (!v.muted && v.paused) {
      userPaused.current = false;
      v.play().catch(() => {});
    }
  };

  // it settles in as it scrolls up into place: the window tips back from lying flat, the phone rises
  const { scrollYProgress } = useScroll({ target: root, offset: ["start end", "start 0.3"] });
  const p = useSpring(scrollYProgress, { stiffness: 140, damping: 28, mass: 0.5 });
  const winRotX = useTransform(p, [0, 1], [24, 0]);
  const winScale = useTransform(p, [0, 1], [0.86, 1]);
  const winY = useTransform(p, [0, 1], [70, 0]);
  const phoneY = useTransform(p, [0, 1], [260, 0]);
  const phoneRot = useTransform(p, [0, 1], [9, 0]);

  // and the phone leans toward the pointer
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const tiltY = useSpring(useTransform(mx, [-1, 1], [-9, 9]), { stiffness: 120, damping: 18 });
  const tiltX = useSpring(useTransform(my, [-1, 1], [7, -7]), { stiffness: 120, damping: 18 });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      mx.set((e.clientX / window.innerWidth) * 2 - 1);
      my.set((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [mx, my]);

  const active = activeAt(t);
  const scene = DEMO_SCENES[active];

  const phone = (
    <motion.div style={{ rotateY: tiltY, rotateX: tiltX, transformPerspective: 1400 }} className="relative">
      <IPhone className="w-full">
        <button
          onClick={sound}
          className="absolute inset-0 block cursor-pointer"
          aria-label={muted ? "Turn the sound on" : "Turn the sound off"}
        >
          <video
            ref={video}
            className="absolute top-1/2 left-0 aspect-[9/16] w-full -translate-y-1/2 object-cover"
            src="/media/glacier.mp4"
            poster="/media/glacier-poster.jpg"
            muted
            loop
            playsInline
            preload="metadata"
            onTimeUpdate={onTime}
            aria-label="The glacier tutorial, rendered by Flipbook"
          />
          {/* a post's worth of chrome under the video */}
          <span className="absolute inset-x-0 bottom-[8.5cqw] flex items-center px-[6cqw]" style={{ gap: "2.4cqw" }}>
            <Mark size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left font-medium text-ink" style={{ fontSize: "3.3cqw" }}>
              yearofziova
            </span>
            <span className="flex items-center text-ink" style={{ gap: "1.2cqw", fontSize: "3.1cqw" }}>
              <Speaker className="size-[4.2cqw]" muted={muted} />
            </span>
          </span>
          <span className="absolute inset-x-[6cqw] bottom-[6.2cqw] h-[0.6cqw] bg-black/10">
            <span className="absolute inset-y-0 left-0 bg-pink" style={{ width: `${(t / VIDEO_LENGTH) * 100}%` }} />
          </span>
          <AnimatePresence>
            {muted && (
              <motion.span
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0, transition: { delay: 1.2 } }}
                exit={{ opacity: 0, y: -4, transition: { duration: 0.2 } }}
                className="absolute top-[16cqw] left-1/2 flex -translate-x-1/2 items-center bg-ink/85 font-medium whitespace-nowrap text-white backdrop-blur"
                style={{ gap: "1.6cqw", padding: "1.6cqw 3.2cqw", fontSize: "3.3cqw" }}
              >
                <Speaker className="size-[4cqw]" muted /> Tap for sound
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      </IPhone>
    </motion.div>
  );

  return (
    <div ref={root} className="relative mx-auto w-full max-w-[1240px]">
      {/* the beat, behind everything */}
      <Visualizer
        analyser={analyser}
        live={!muted}
        opacity={muted ? 0.16 : 0.3}
        className="pointer-events-none absolute top-[-6%] left-1/2 h-[64%] w-screen -translate-x-1/2"
      />

      {/* desktop: the editor, with the phone in front of its right edge; phones: just the phone */}
      <div className="relative flex flex-col items-center lg:block lg:h-[720px]" style={{ perspective: 2200 }}>
        <motion.div
          style={{ rotateX: winRotX, scale: winScale, y: winY, transformOrigin: "50% 100%" }}
          className="absolute top-[56px] left-0 hidden h-[580px] w-[80%] lg:block"
        >
          <AppWindow selected={selected} active={active} muted={muted} onPick={go} onListen={sound} onRender={() => go(0)} />
        </motion.div>
        <motion.div
          style={{ y: phoneY, rotate: phoneRot }}
          className="relative w-[min(74vw,330px)] lg:absolute lg:top-0 lg:right-[3%] lg:w-[316px]"
        >
          {phone}
        </motion.div>
        <div className="pointer-events-none absolute right-[calc(3%+330px)] bottom-[6px] hidden items-end gap-1 lg:flex">
          <span className="boil-soft pb-1 text-right text-[15px] leading-tight font-medium text-pink">
            the actual render.
            <br />
            not a mock-up.
          </span>
          <Scribble shape="arrow" className="h-[58px] w-[86px]" delay={0.9} />
        </div>

        {/* phones: the scene it's on, under it */}
        <div className="mt-8 flex h-12 w-full max-w-[340px] items-center justify-between border-y border-hair lg:hidden">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={scene.title}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="min-w-0"
            >
              <div className="truncate text-[14px] font-semibold text-ink">
                <span className="mr-2 text-pink tabular-nums">{scene.n ?? "·"}</span>
                {scene.title}
              </div>
            </motion.div>
          </AnimatePresence>
          <span className="shrink-0 text-[12px] text-muted">{scene.kind}</span>
        </div>
      </div>
    </div>
  );
}
