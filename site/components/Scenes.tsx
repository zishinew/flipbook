"use client";

import Image from "next/image";
import { useRef } from "react";
import { Chevron } from "./Icons";
import { Reveal } from "./Reveal";

const FRAMES = [
  "Hook",
  "Beat preview",
  "serum 2 chords",
  "serum 2 main mel",
  "serum 2 arp",
  "serum 2 keys",
  "Drums",
  "Final beat",
];

/** Every scene of the glacier tutorial, as a row you scroll sideways. */
export function Scenes() {
  const row = useRef<HTMLDivElement>(null);
  const nudge = (dir: number) => row.current?.scrollBy({ left: dir * 560, behavior: "smooth" });

  return (
    <section id="scenes" aria-label="Every scene of the glacier tutorial" className="py-28 sm:py-36">
      <div className="mx-auto flex max-w-[1240px] items-end justify-between gap-10 px-5 sm:px-8">
        <Reveal>
          <h2 className="max-w-[780px] text-[28px] leading-[1.12] font-semibold tracking-[-0.02em] text-ink sm:text-[44px] sm:leading-[1.1]">
            Every part gets a scene.{" "}
            <span className="text-soft sm:block">Straight from your .flp.</span>
          </h2>
        </Reveal>
        <div className="hidden shrink-0 gap-2 md:flex">
          {[-1, 1].map((d) => (
            <button
              key={d}
              onClick={() => nudge(d)}
              aria-label={d < 0 ? "Earlier scenes" : "Later scenes"}
              className="grid size-11 place-items-center rounded-full bg-black/[0.06] text-ink transition-colors hover:bg-black/[0.1]"
            >
              <Chevron className={`size-4 ${d < 0 ? "rotate-180" : ""}`} />
            </button>
          ))}
        </div>
      </div>

      <div
        ref={row}
        className="no-scrollbar mt-12 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2"
        style={{
          paddingInline: "max(20px, calc((100vw - 1240px) / 2 + 32px))",
          scrollPaddingInline: "max(20px, calc((100vw - 1240px) / 2 + 32px))",
        }}
      >
        {FRAMES.map((title, i) => (
          <figure key={title} className="w-[220px] shrink-0 snap-start rounded-[24px] bg-field p-2.5 sm:w-[250px]">
            <div className="relative aspect-[9/16] overflow-hidden rounded-[16px] bg-white">
              <Image
                src={`/media/frames/${i}.jpg`}
                alt={`${title}: a frame from the glacier tutorial`}
                fill
                sizes="250px"
                className="object-cover"
              />
            </div>
            <figcaption className="px-2 pt-3 pb-1.5">
              <div className="text-[15px] font-semibold text-ink">{title}</div>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
