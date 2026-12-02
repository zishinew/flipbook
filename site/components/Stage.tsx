"use client";

import { AnimatePresence, motion, useMotionValue, useScroll, useSpring, useTransform } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEMO_SCENES, VIDEO_LENGTH } from "@/lib/site";
import { AppWindow } from "./AppWindow";
import { IPhone } from "./IPhone";
import { Reel } from "./Reel";
import { useAnalyser, Visualizer } from "./Visualizer";

/** The hero's product shot, working: Flipbook's editor with the glacier tutorial open, and an iPhone
 *  playing the video it rendered. The sidebar follows the phone; click a scene and the phone jumps
 *  there. Tap the phone for sound, and the spectrum behind it starts moving with the beat. */
export function Stage() {
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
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
      <IPhone className="w-full" dark>
        <Reel
          muted={muted}
          playing={playing}
          progress={t / VIDEO_LENGTH}
          onTap={sound}
          video={
            <video
              ref={video}
              className="absolute inset-0 size-full object-cover"
              src="/media/glacier.mp4"
              poster="/media/glacier-poster.jpg"
              muted
              loop
              playsInline
              preload="metadata"
              onTimeUpdate={onTime}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              aria-label="The glacier tutorial, rendered by Flipbook"
            />
          }
        />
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
