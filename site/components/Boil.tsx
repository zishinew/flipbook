"use client";

import { useEffect, useRef } from "react";

/** The videos' hand-drawn boil, for the page: a turbulence displacement whose seed cycles through
 *  three values at 10 fps, like the renderer (every frame drawn 3 ways, cycled at 10 fps).
 *  `.boil` / `.boil-soft` in globals.css use these filters. */
export function BoilFilters() {
  const hard = useRef<SVGFETurbulenceElement>(null);
  const soft = useRef<SVGFETurbulenceElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let i = 0;
    const seeds = [3, 17, 41];
    const id = window.setInterval(() => {
      i = (i + 1) % seeds.length;
      hard.current?.setAttribute("seed", String(seeds[i]));
      soft.current?.setAttribute("seed", String(seeds[(i + 1) % seeds.length]));
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  return (
    <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
      <defs>
        <filter id="boil" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence ref={hard} type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" />
          <feDisplacementMap in="SourceGraphic" scale="2.6" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id="boil-soft" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence ref={soft} type="fractalNoise" baseFrequency="0.05" numOctaves="1" seed="17" />
          <feDisplacementMap in="SourceGraphic" scale="1.8" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}
