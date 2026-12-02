"use client";

import Image from "next/image";
import { useState } from "react";

const COLOURS = [
  ["ff2d6f", "Pink"],
  ["e8262b", "Red"],
  ["ff6a13", "Orange"],
  ["13a05a", "Green"],
  ["2a62ff", "Blue"],
  ["7b3cf0", "Violet"],
] as const;

const STYLES = [
  ["filled", "Filled", "Solid blocks, with what's in them cut out in white."],
  ["outline", "Outline", "Just the edges, with what's in them drawn in the colour."],
  ["tint", "Tint", "Pale blocks, with what's in them in the colour."],
  ["mono", "Mono", "Black ink. The colour only on what's playing."],
] as const;

/** The same piano roll, drawn by the renderer in each colour and style. */
export function Looks() {
  const [colour, setColour] = useState<string>("ff2d6f");
  const [style, setStyle] = useState<string>("filled");
  const desc = STYLES.find((s) => s[0] === style)![2];

  return (
    <div className="grid border border-hair lg:grid-cols-[1fr_360px]">
      <div className="relative aspect-[880/640] overflow-hidden border-b border-hair bg-white lg:border-r lg:border-b-0">
        {COLOURS.flatMap(([c]) =>
          STYLES.map(([s]) => {
            const on = c === colour && s === style;
            return (
              <Image
                key={`${s}-${c}`}
                src={`/media/looks/${s}-${c}.jpg`}
                alt={on ? `A piano roll scene in ${s}, colour #${c}` : ""}
                fill
                sizes="(min-width: 1024px) 760px, 100vw"
                className={`object-cover transition-opacity duration-300 ${on ? "opacity-100" : "opacity-0"}`}
                priority={c === "ff2d6f" && s === "filled"}
              />
            );
          }),
        )}
      </div>
      <div className="flex flex-col justify-between gap-8 p-6 sm:p-8">
        <div>
          <div className="text-[10.5px] font-semibold tracking-[0.12em] text-muted">COLOUR</div>
          <div className="mt-3 flex flex-wrap gap-2">
            {COLOURS.map(([c, name]) => (
              <button
                key={c}
                onClick={() => setColour(c)}
                aria-label={name}
                aria-pressed={c === colour}
                className={`size-9 outline-offset-2 transition-[outline-color] ${
                  c === colour ? "outline-2 outline-ink" : "outline-2 outline-transparent hover:outline-hair"
                }`}
                style={{ background: `#${c}` }}
              />
            ))}
          </div>
          <p className="mt-2.5 text-[12px] text-muted">Six to pick from, or any colour. The deep shade and the pale tint follow.</p>

          <div className="mt-8 text-[10.5px] font-semibold tracking-[0.12em] text-muted">STYLE</div>
          <div className="mt-3 grid grid-cols-4 bg-field p-[2px]">
            {STYLES.map(([s, name]) => (
              <button
                key={s}
                onClick={() => setStyle(s)}
                aria-pressed={s === style}
                className={`py-2 text-[13px] transition-colors ${
                  s === style ? "bg-white font-medium text-ink shadow-[0_0_0_1px_#e6e6e6]" : "text-muted hover:text-ink"
                }`}
              >
                {name}
              </button>
            ))}
          </div>
          <p className="mt-2.5 min-h-[2.6em] text-[12px] text-muted">{desc}</p>
        </div>
        <p className="text-[12px] leading-relaxed text-faint">
          Real frames from the renderer, not mock-ups. The live preview in the app redraws the scene a moment after each
          change.
        </p>
      </div>
    </div>
  );
}
