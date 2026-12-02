"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { wavePath } from "./Mark";
import { Speaker } from "./Icons";

/** The phone's screen as a short-video feed: the render playing full-bleed with the feed's chrome
 *  over it (tabs, the action rail, who posted it, the sound, the tab bar). Tap the video for
 *  sound; the heart and the bookmark work. Sizes are in cqw, the phone's width. */
export function Reel({
  video,
  progress,
  muted,
  playing,
  onTap,
}: {
  video: ReactNode;
  progress: number;
  muted: boolean;
  playing: boolean;
  onTap: () => void;
}) {
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <div className="absolute inset-0 bg-black text-white select-none">
      {/* the video, above the tab bar */}
      <div className="absolute inset-x-0 top-0 bottom-[19cqw] overflow-hidden">
        <button onClick={onTap} className="absolute inset-0 block cursor-pointer" aria-label={muted ? "Turn the sound on" : "Turn the sound off"}>
          {video}
        </button>

        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-x-0 top-0 h-[34cqw] bg-gradient-to-b from-black/45 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 h-[108cqw] bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
          <div className="absolute inset-y-0 right-0 w-[30cqw] bg-gradient-to-l from-black/25 to-transparent" />

          {/* feed tabs */}
          <div className="absolute inset-x-0 top-[14.5cqw] flex items-start justify-center font-semibold" style={{ gap: "5cqw", fontSize: "4.3cqw" }}>
            <span className="text-white/60 [text-shadow:0_0_2cqw_rgba(0,0,0,0.35)]">Following</span>
            <span className="relative [text-shadow:0_0_2cqw_rgba(0,0,0,0.35)]">
              For you
              <span className="absolute left-1/2 mt-[1.2cqw] block h-[0.8cqw] w-[6.5cqw] -translate-x-1/2 rounded-full bg-white" />
            </span>
          </div>

          <AnimatePresence>
            {muted && (
              <motion.span
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1, transition: { delay: 1.2 } }}
                exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
                className="absolute top-[42%] left-1/2 flex -translate-x-1/2 items-center rounded-full bg-black/55 font-semibold whitespace-nowrap backdrop-blur-md"
                style={{ gap: "1.8cqw", padding: "2.2cqw 4cqw", fontSize: "3.6cqw" }}
              >
                <Speaker className="size-[4.6cqw]" muted /> Tap for sound
              </motion.span>
            )}
          </AnimatePresence>

          {/* who, what, and the sound */}
          <div className="absolute bottom-[5.5cqw] left-[4cqw] right-[21cqw] text-left [text-shadow:0_0.2cqw_1.2cqw_rgba(0,0,0,0.45)]">
            <div className="font-bold" style={{ fontSize: "4.1cqw" }}>
              yearofziova
            </div>
            <p className="mt-[1.4cqw] leading-[1.3]" style={{ fontSize: "3.6cqw" }}>
              how i made glacier, every sound straight from the project <span className="font-semibold">#flstudio #producer</span>
            </p>
            <div className="mt-[2.2cqw] flex items-center overflow-hidden" style={{ gap: "1.6cqw", fontSize: "3.4cqw" }}>
              <Note className="size-[3.6cqw] shrink-0" />
              <span className="relative min-w-0 flex-1 overflow-hidden whitespace-nowrap">
                <span className="reel-marquee inline-flex" style={{ animationPlayState: playing ? "running" : "paused" }}>
                  <span className="pr-[8cqw]">glacier · yearofziova · original sound</span>
                  <span className="pr-[8cqw]">glacier · yearofziova · original sound</span>
                </span>
              </span>
            </div>
          </div>

          {/* the action rail */}
          <div className="absolute right-[2.6cqw] bottom-[5cqw] flex w-[14cqw] flex-col items-center" style={{ gap: "4.4cqw" }}>
            <div className="relative mb-[1.6cqw]">
              <span className="block size-[11.5cqw] overflow-hidden rounded-full border-[0.45cqw] border-white">
                <Avatar />
              </span>
              <span className="absolute -bottom-[2.4cqw] left-1/2 grid size-[5cqw] -translate-x-1/2 place-items-center rounded-full border-[0.4cqw] border-white bg-pink">
                <svg viewBox="0 0 10 10" className="size-[2.6cqw]" aria-hidden>
                  <path d="M5 1.5v7M1.5 5h7" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </span>
            </div>
            <Action label="Like" count={liked ? "48.3K" : "48.2K"} on={liked} onClick={() => setLiked((v) => !v)}>
              <path d="m12 20.7-1.4-1.3C5.4 14.7 2 11.6 2 7.9 2 4.9 4.4 2.5 7.4 2.5c1.7 0 3.4.8 4.6 2.1 1.2-1.3 2.9-2.1 4.6-2.1 3 0 5.4 2.4 5.4 5.4 0 3.7-3.4 6.8-8.6 11.5z" />
            </Action>
            <Action label="Comments" count="612">
              <path d="M12 3C6.5 3 2 6.6 2 11c0 2.4 1.3 4.6 3.4 6.1L4.6 21l4.2-2.3c1 .2 2.1.3 3.2.3 5.5 0 10-3.6 10-8S17.5 3 12 3z" />
              <circle cx="7.6" cy="11" r="1.2" fill="#000" fillOpacity="0.55" />
              <circle cx="12" cy="11" r="1.2" fill="#000" fillOpacity="0.55" />
              <circle cx="16.4" cy="11" r="1.2" fill="#000" fillOpacity="0.55" />
            </Action>
            <Action label="Save" count={saved ? "5,905" : "5,904"} on={saved} tint="#ffc83d" onClick={() => setSaved((v) => !v)}>
              <path d="M6.2 2.8h11.6c.7 0 1.2.5 1.2 1.2v17.2l-7-4.6-7 4.6V4c0-.7.5-1.2 1.2-1.2z" />
            </Action>
            <Action label="Share" count="2,311">
              <path d="M13.2 4.2v4.3C6.9 9 3.4 13.2 2.8 19.6c2.4-3.5 5.6-5.1 10.4-5.1v4.4l8.4-7.4z" />
            </Action>
            <span
              className="reel-spin mt-[1cqw] grid size-[10.5cqw] place-items-center rounded-full bg-[radial-gradient(circle,#3a3a3a_0%,#111_62%,#2a2a2a_100%)]"
              style={{ animationPlayState: playing ? "running" : "paused" }}
            >
              <span className="block size-[5.4cqw] overflow-hidden rounded-full">
                <Avatar />
              </span>
            </span>
          </div>

          {/* how far through */}
          <div className="absolute inset-x-0 bottom-0 h-[0.55cqw] bg-white/20">
            <div className="h-full bg-white/90" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
      </div>

      {/* the tab bar */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[19cqw] items-start justify-around bg-black px-[3cqw] pt-[2.6cqw]">
        <Tab>
          <path d="M3.2 10.4 12 3.3l8.8 7.1V20a1 1 0 0 1-1 1H15v-6.2H9V21H4.2a1 1 0 0 1-1-1z" fill="currentColor" />
        </Tab>
        <Tab dim>
          <circle cx="11" cy="11" r="6.6" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="m16 16 4.4 4.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </Tab>
        <span className="grid h-[7.4cqw] w-[11cqw] place-items-center rounded-[2cqw] bg-white">
          <svg viewBox="0 0 10 10" className="size-[3.6cqw]" aria-hidden>
            <path d="M5 1v8M1 5h8" stroke="#000" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </span>
        <Tab dim>
          <path
            d="M4 5.5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8.5L7 21v-3.5H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
        </Tab>
        <Tab dim>
          <circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M4.5 20.5c.8-3.6 3.8-5.8 7.5-5.8s6.7 2.2 7.5 5.8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </Tab>
      </div>
    </div>
  );
}

function Action({
  label,
  count,
  on = false,
  tint,
  onClick,
  children,
}: {
  label: string;
  count: string;
  on?: boolean;
  tint?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const icon = (
    <motion.svg
      viewBox="0 0 24 24"
      className={`size-[8.6cqw] drop-shadow-[0_0.2cqw_1.2cqw_rgba(0,0,0,0.55)] ${on && !tint ? "fill-pink" : "fill-white"}`}
      style={on && tint ? { fill: tint } : undefined}
      animate={on ? { scale: [1, 1.35, 0.92, 1] } : { scale: 1 }}
      transition={{ duration: 0.45, ease: "easeOut" }}
      aria-hidden
    >
      {children}
    </motion.svg>
  );
  const text = (
    <span className="mt-[0.8cqw] font-semibold tabular-nums [text-shadow:0_0.1cqw_0.8cqw_rgba(0,0,0,0.7)]" style={{ fontSize: "3cqw" }}>
      {count}
    </span>
  );
  if (!onClick)
    return (
      <span className="flex flex-col items-center" aria-label={`${label}: ${count}`}>
        {icon}
        {text}
      </span>
    );
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      className="pointer-events-auto relative flex cursor-pointer flex-col items-center"
    >
      {icon}
      <AnimatePresence>
        {on && (
          <motion.span
            key="ring"
            initial={{ opacity: 0.7, scale: 0.4 }}
            animate={{ opacity: 0, scale: 1.7 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className={`pointer-events-none absolute top-0 size-[8.6cqw] rounded-full border-[0.5cqw] ${tint ? "" : "border-pink"}`}
            style={tint ? { borderColor: tint } : undefined}
          />
        )}
      </AnimatePresence>
      {text}
    </button>
  );
}

function Tab({ children, dim = false }: { children: ReactNode; dim?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`mt-[0.6cqw] size-[6.6cqw] ${dim ? "text-white/75" : "text-white"}`} aria-hidden>
      {children}
    </svg>
  );
}

const AVATAR = wavePath();

/** the account's picture: the mark */
function Avatar() {
  return (
    <svg viewBox="0 0 100 100" className="block size-full" aria-hidden>
      <rect width="100" height="100" className="fill-pink" />
      <path d={AVATAR} fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const Note = ({ className = "" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M9 17.6a3 3 0 1 1-1.8-2.8V4.8L20 2.6v12.6a3 3 0 1 1-1.8-2.8V6.9L9 8.5z" />
  </svg>
);
