"use client";

import { useEffect, useRef, type RefObject } from "react";

/** The video's own audio, through an analyser, once someone turns the sound on (a click: browsers
 *  only start audio from a gesture). Until then nothing is routed and the video plays as usual. */
export function useAnalyser(video: RefObject<HTMLVideoElement | null>) {
  const ctx = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const enable = () => {
    const v = video.current;
    if (!v) return;
    if (!ctx.current) {
      try {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const c = new AC();
        const src = c.createMediaElementSource(v);
        const a = c.createAnalyser();
        a.fftSize = 512;
        a.smoothingTimeConstant = 0.72;
        src.connect(a);
        a.connect(c.destination);
        ctx.current = c;
        analyser.current = a;
      } catch {
        return;
      }
    }
    ctx.current?.resume();
  };
  return { analyser, enable };
}

/** A mirrored spectrum in the accent, like the renderer's visualizer: lows in the middle, highs out
 *  to the sides, each bar reaching up and down. Idles on a slow swell while the sound is off. */
export function Visualizer({
  analyser,
  live,
  className = "",
  bar = 7,
  gap = 5,
  opacity = 0.2,
}: {
  analyser: RefObject<AnalyserNode | null>;
  live: boolean;
  className?: string;
  bar?: number;
  gap?: number;
  opacity?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef(live);
  useEffect(() => {
    liveRef.current = live;
  }, [live]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const g = cv.getContext("2d");
    if (!g) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let visible = false;
    let color = "#ff2d6f";
    let frame = 0;
    let levels: Float32Array = new Float32Array(0);
    let bins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));

    const size = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(cv);

    const draw = () => {
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      const n = Math.max(8, Math.floor(w / (bar + gap)));
      const half = Math.ceil(n / 2);
      if (levels.length !== half) levels = new Float32Array(half);
      if (frame++ % 30 === 0) color = getComputedStyle(document.documentElement).getPropertyValue("--color-pink").trim() || color;

      const a = analyser.current;
      const on = liveRef.current && a;
      if (on) {
        if (bins.length !== a.frequencyBinCount) bins = new Uint8Array(new ArrayBuffer(a.frequencyBinCount));
        a.getByteFrequencyData(bins);
      }
      for (let i = 0; i < half; i++) {
        const u = i / half;
        let target: number;
        if (on) {
          // log-spaced bins, lows in the middle
          const lo = Math.floor(Math.pow(bins.length * 0.72, u * 0.98) );
          const hi = Math.max(lo + 1, Math.floor(Math.pow(bins.length * 0.72, Math.min(1, u + 1 / half))));
          let s = 0;
          for (let k = lo; k < hi; k++) s += bins[k];
          target = Math.pow(s / (hi - lo) / 255, 1.6) * (1 - u * 0.25);
        } else {
          target = 0; // silent: it sinks away, nothing drawn
        }
        levels[i] += (target - levels[i]) * (on ? 0.5 : 0.08);
      }

      g.clearRect(0, 0, w, h);
      g.fillStyle = color;
      g.globalAlpha = opacity;
      const mid = h / 2;
      const x0 = (w - n * (bar + gap) + gap) / 2;
      for (let j = 0; j < n; j++) {
        const i = Math.abs(j - (n - 1) / 2) / ((n - 1) / 2);
        const lv = levels[Math.min(half - 1, Math.floor(i * half))];
        const bh = lv * h * 0.92;
        if (bh < 1) continue;
        g.fillRect(x0 + j * (bar + gap), mid - bh / 2, bar, bh);
      }
      if (visible && !still) raf = requestAnimationFrame(draw);
    };

    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible) raf = requestAnimationFrame(draw);
    });
    io.observe(cv);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
    };
  }, [analyser, bar, gap, opacity]);

  return <canvas ref={canvas} className={className} aria-hidden />;
}
