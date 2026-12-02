"use client";

import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Scribble } from "./Scribble";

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

/** The same piano roll, drawn by the renderer in each colour and style. Picking a colour repaints
 *  the whole page in it too (the accent is one CSS variable, registered so it animates). */
export function Looks() {
  const [colour, setColour] = useState<string>("ff2d6f");
  const [style, setStyle] = useState<string>("filled");
  const desc = STYLES.find((s) => s[0] === style)![2];

  useEffect(() => {
    document.documentElement.style.setProperty("--color-pink", `#${colour}`);
  }, [colour]);

  return (
    <div className="grid border border-hair bg-white lg:grid-cols-[1fr_380px]">
      <div className="relative aspect-[880/640] overflow-hidden border-b border-hair lg:border-r lg:border-b-0">
        {COLOURS.flatMap(([c]) =>
          STYLES.map(([s]) => {
            const on = c === colour && s === style;
            return (
              <Image
                key={`${s}-${c}`}
                src={`/media/looks/${s}-${c}.jpg`}
                alt={on ? `A piano roll scene in ${s}, colour #${c}` : ""}
                fill
                sizes="(min-width: 1024px) 820px, 100vw"
                className={`object-cover transition-[opacity,transform] duration-500 ease-out-soft ${on ? "scale-100 opacity-100" : "scale-[1.015] opacity-0"}`}
                priority={c === "ff2d6f" && s === "filled"}
              />
            );
          }),
        )}
        <span className="absolute right-5 bottom-4 hidden text-[12px] text-faint sm:block">real frames from the renderer</span>
      </div>
      <div className="flex flex-col gap-10 p-6 sm:p-8">
        <div>
          <div className="flex items-baseline justify-between">
            <div className="text-[13px] font-medium text-ink">Colour</div>
            <span className="text-[12px] text-muted tabular-nums">#{colour}</span>
          </div>
          <div className="mt-4 grid grid-cols-6 gap-2">
            {COLOURS.map(([c, name]) => (
              <motion.button
                key={c}
                onClick={() => setColour(c)}
                aria-label={name}
                aria-pressed={c === colour}
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.92 }}
                className="relative aspect-square"
                style={{ background: `#${c}` }}
              >
                {c === colour && (
                  <motion.span
                    layoutId="colour-ring"
                    className="absolute -inset-[4px] border-2 border-ink"
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  />
                )}
              </motion.button>
            ))}
          </div>
          <div className="relative mt-4 h-10">
            <AnimatePresence mode="wait">
              {colour !== "ff2d6f" ? (
                <motion.div
                  key="repaint"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-2 text-[13px] text-pink"
                >
                  <span className="boil-soft font-medium">we repainted the page too.</span>
                  <button onClick={() => setColour("ff2d6f")} className="text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">
                    back to pink
                  </button>
                </motion.div>
              ) : (
                <motion.p key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-[13px] text-muted">
                  Six to pick from, or any colour you like.
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div>
          <div className="text-[13px] font-medium text-ink">Style</div>
          <div className="mt-4 grid grid-cols-4 bg-field p-[3px]">
            {STYLES.map(([s, name]) => (
              <button
                key={s}
                onClick={() => setStyle(s)}
                aria-pressed={s === style}
                className={`relative py-2.5 text-[13px] transition-colors ${s === style ? "font-medium text-ink" : "text-muted hover:text-ink"}`}
              >
                {s === style && (
                  <motion.span
                    layoutId="style-pill"
                    className="absolute inset-0 bg-white shadow-[0_0_0_1px_#e6e6e6,0_2px_6px_-2px_rgba(0,0,0,0.12)]"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="relative">{name}</span>
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.p
              key={style}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="mt-3 min-h-[2.8em] text-[13px] leading-[1.5] text-muted"
            >
              {desc}
            </motion.p>
          </AnimatePresence>
        </div>

        <div className={`mt-auto hidden items-end gap-2 transition-opacity duration-500 lg:flex ${colour === "ff2d6f" && style === "filled" ? "" : "opacity-0"}`}>
          <Scribble shape="arrowDown" className="h-[60px] w-[40px] -scale-y-100" delay={0.4} width={2.4} />
          <span className="boil-soft pb-1 text-[13px] text-pink">go on, pick one</span>
        </div>
      </div>
    </div>
  );
}
