"use client";

import { useEffect, useRef } from "react";
import { DEMO_SCENES, VIDEO_LENGTH, clock, type DemoScene } from "@/lib/site";
import { SONG } from "@/lib/song";
import { Mark } from "./Mark";
import { PlaylistArt } from "./Playlist";
import { Eye, EyeOff, Headphones, Play, PlayRect } from "./Icons";

/** Flipbook's editor, recreated: the scenes on the left, the selected one's settings, the actions on
 *  top. The preview lives on the phone next to it (Stage.tsx), which drives what's selected. */
export function AppWindow({
  selected,
  active,
  muted,
  onPick,
  onListen,
  onRender,
}: {
  selected: number;
  active: number;
  muted: boolean;
  onPick: (i: number) => void;
  onListen: () => void;
  onRender: () => void;
}) {
  return (
    <div className="mac-window flex h-full overflow-hidden bg-white text-left">
      <aside className="flex w-[236px] shrink-0 flex-col border-r border-hair bg-rail">
        <div className="flex h-10 items-center gap-2 px-4">
          <span className="size-3 rounded-full bg-[#ff5f57]" />
          <span className="size-3 rounded-full bg-[#febc2e]" />
          <span className="size-3 rounded-full bg-[#28c840]" />
        </div>
        <SceneList selected={selected} active={active} onPick={onPick} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar muted={muted} onListen={onListen} onRender={onRender} onPreviewScene={() => onPick(selected)} />
        <div className="min-h-0 flex-1 overflow-hidden">
          <Editor scene={DEMO_SCENES[selected]} />
        </div>
      </div>
    </div>
  );
}

function TopBar(props: {
  muted: boolean;
  onListen: () => void;
  onRender: () => void;
  onPreviewScene: () => void;
}) {
  const bar = "flex h-7 items-center gap-1.5 px-2 text-[12.5px] text-ink hover:bg-field";
  return (
    <div className="flex h-10 shrink-0 items-center border-b border-hair px-3">
      <span className="flex items-center gap-1.5 px-1 text-[12.5px] text-ink">
        <Mark size={13} />
        <span className="hidden sm:inline">Projects</span>
      </span>
      <span className="px-1.5 text-[13px] text-[#ccc]">/</span>
      <span className="truncate text-[12.5px] font-semibold text-ink">glacier</span>
      <span className="flex-1" />
      <button onClick={props.onListen} className={`${bar} ${props.muted ? "" : "bg-pink-wash text-pink-deep"}`}>
        <Headphones className="size-3.5" />
        <span className="hidden sm:inline">{props.muted ? "Listen" : "Listening"}</span>
      </button>
      <button onClick={props.onPreviewScene} className={`${bar} hidden md:flex`}>
        <PlayRect className="size-3.5" /> Preview video
      </button>
      <button
        onClick={props.onRender}
        className="ml-2 h-7 bg-pink px-3 text-[12.5px] font-medium text-white transition-colors hover:bg-pink-deep"
      >
        Render video
      </button>
    </div>
  );
}

function SceneList({
  selected,
  active,
  onPick,
  compact = false,
}: {
  selected: number;
  active: number;
  onPick: (i: number) => void;
  compact?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  // the strip under the video on phones keeps the scene that's on in view
  useEffect(() => {
    const el = list.current;
    if (!compact || !el) return;
    const item = el.children[selected] as HTMLElement | undefined;
    if (item) el.scrollTo({ left: item.offsetLeft - 16, behavior: "smooth" });
  }, [compact, selected]);
  return (
    <div ref={list} className={compact ? "no-scrollbar flex overflow-x-auto" : "no-scrollbar flex-1 overflow-y-auto pb-4"}>
      {!compact && (
        <>
          <div className="flex items-center gap-3 px-4 py-2.5">
            <div className="relative size-9 shrink-0 overflow-hidden bg-white outline outline-hair">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/media/frames/0.jpg" alt="" className="size-full object-cover object-top" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold text-ink">glacier</div>
              <div className="truncate text-[11px] text-muted">glacier.flp · settings</div>
            </div>
          </div>
          <div className="flex items-baseline justify-between px-4 pt-4 pb-1.5 text-[10.5px] font-semibold tracking-[0.12em] text-faint">
            <span>VIDEO</span>
            <span className="tabular-nums tracking-normal">{clock(VIDEO_LENGTH)}</span>
          </div>
        </>
      )}
      {DEMO_SCENES.map((s, i) => {
        const on = i === selected;
        const out = s.start === null;
        return (
          <button
            key={s.title}
            onClick={() => onPick(i)}
            className={`group relative flex shrink-0 items-start gap-2.5 text-left transition-colors ${
              compact ? "w-[200px] border-r border-hair px-4 py-3" : "w-full px-4 py-[7px]"
            } ${on ? "bg-white" : "hover:bg-[#f0f0f0]"}`}
          >
            <span
              className={`absolute bg-pink transition-opacity ${compact ? "inset-x-0 top-0 h-[2px]" : "inset-y-0 left-0 w-[2px]"} ${
                on ? "opacity-100" : "opacity-0"
              }`}
            />
            <span className={`w-4 shrink-0 pt-px text-[11px] tabular-nums ${on ? "text-pink" : "text-faint"}`}>
              {s.n ?? ""}
            </span>
            <span className={`min-w-0 flex-1 ${out ? "opacity-40" : ""}`}>
              <span className={`block truncate text-[13px] ${on ? "font-semibold text-ink" : "text-ink"}`}>
                {s.title}
                {i === active && !out && (
                  <span className="ml-1.5 inline-block size-1.5 -translate-y-px bg-pink align-middle" />
                )}
              </span>
              <span className="block truncate text-[11px] text-muted">{s.caption}</span>
            </span>
            {out ? (
              <EyeOff className="mt-0.5 size-3.5 shrink-0 text-muted" />
            ) : (
              <Eye className="mt-0.5 size-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- the editor column ---------- */

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[10.5px] font-semibold tracking-[0.12em] text-muted">{children}</div>;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 py-[7px]">
      <div className="w-[112px] shrink-0 text-[12.5px] text-muted">{label}</div>
      <div className="min-w-0 flex-1 text-[12.5px] text-ink">{children}</div>
    </div>
  );
}

function Segments({ items, on }: { items: string[]; on: string }) {
  return (
    <div className="inline-flex bg-field p-[2px]">
      {items.map((x) => (
        <span
          key={x}
          className={`px-2.5 py-[3px] text-[12px] transition-colors ${
            x === on ? "bg-white text-ink shadow-[0_0_0_1px_#e6e6e6]" : "text-muted"
          }`}
        >
          {x}
        </span>
      ))}
    </div>
  );
}

function Slider({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="relative h-4 w-[180px]">
        <div className="absolute inset-x-0 top-1/2 h-px bg-[#d9d9d9]" />
        <div className="absolute top-1/2 left-0 h-[2px] -translate-y-1/2 bg-pink" style={{ width: `${value * 100}%` }} />
        <div className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 bg-pink" style={{ left: `${value * 100}%` }} />
      </div>
      <span className="text-[12px] tabular-nums text-muted">{label}</span>
    </div>
  );
}

function Editor({ scene }: { scene: DemoScene }) {
  const isIntro = scene.kind === "Hook";
  const out = scene.start === null;
  return (
    <div key={scene.title} className="h-full overflow-hidden px-9 pt-7 animate-[rise_0.45s_var(--ease-out-soft)_both]">
      <div className="flex items-baseline justify-between">
        <Label>{isIntro ? "INTRO" : `SCENE ${scene.n}`}</Label>
        <span className="text-[11px] text-faint">{scene.kind}</span>
      </div>
      <div className="mt-2 text-[26px] font-semibold tracking-[-0.02em] text-ink">{scene.title}</div>
      {out && (
        <div className="mt-3 flex items-center gap-2 bg-field px-3 py-2 text-[12px] text-muted">
          <EyeOff className="size-3.5" /> Left out of the video. Click its eye to put it back in.
        </div>
      )}

      {isIntro ? (
        <>
          <div className="mt-6">
            <Label>HOOK</Label>
            <div className="mt-2.5 bg-field px-3 py-2.5 text-[15px] text-ink">
              here&apos;s how to make crazy beats for <span className="font-semibold text-pink">slayr</span>
            </div>
          </div>
          <Tabs items={["Words", "Voice", "Key word & picture", "Into the drop", "Overlays"]} on="Voice" />
          <Row label="Voice line">
            <span className="inline-flex items-center gap-2">
              <span className="grid size-5 place-items-center bg-pink text-white">
                <Play className="size-2.5" />
              </span>
              voice line.mp3
            </span>
          </Row>
          <Row label="Volume">
            <Slider value={0.62} label="−6.0 dB" />
          </Row>
          <Row label="Pitch">
            <Slider value={0.53} label="+0.90 st" />
          </Row>
          <Row label="Bitcrush">
            <Slider value={0.23} label="0.23" />
          </Row>
          <Row label="Stutter">
            <Segments items={["Off", "16th", "Dotted 16th", "8th"]} on="Dotted 16th" />
          </Row>
          <Row label="EQ">
            <EqCurve />
          </Row>
        </>
      ) : (
        <>
          <div className="mt-6">
            <div className="flex items-baseline justify-between">
              <Label>PART OF THE SONG</Label>
              <span className="text-[11.5px] tabular-nums text-muted">
                Bars {scene.bars[0]}–{scene.bars[1]}
              </span>
            </div>
            <div className="relative mt-2.5 h-[96px] bg-white outline outline-hair">
              <PlaylistArt tracks={SONG.slice(0, 8)} length={32} from={scene.bars[0]} to={scene.bars[1] + 1} className="size-full" />
              <div
                className="absolute inset-y-0 border-x-2 border-pink bg-pink/5 transition-all duration-500 ease-out-soft"
                style={{
                  left: `${((scene.bars[0] - 1) / 32) * 100}%`,
                  width: `${((scene.bars[1] - scene.bars[0] + 1) / 32) * 100}%`,
                }}
              />
            </div>
          </div>
          <Tabs items={["Sound", "Picture", "Transition", "Reactions", "Overlays"]} on="Sound" />
          <Row label="Volume">
            <Slider value={0.5} label="0.0 dB" />
          </Row>
          <Row label="Plays">{scene.sounds}</Row>
          <Row label="Picture">
            <Segments items={["Playlist", "Piano roll", "Waveform"]} on={scene.kind} />
          </Row>
          <Row label="Look">
            <Segments items={["Flat", "Camera"]} on={scene.look ?? "Flat"} />
          </Row>
          <Row label="Master chain">
            <span className="inline-flex items-center gap-2">
              <span className="relative h-4 w-7 bg-pink">
                <span className="absolute top-[2px] right-[2px] size-3 bg-white" />
              </span>
              On
            </span>
          </Row>
        </>
      )}
    </div>
  );
}

function Tabs({ items, on }: { items: string[]; on: string }) {
  return (
    <div className="mt-6 mb-2 flex gap-5 border-b border-hair">
      {items.map((x) => (
        <span
          key={x}
          className={`-mb-px border-b-2 pb-2 text-[12.5px] ${x === on ? "border-pink font-medium text-ink" : "border-transparent text-muted"}`}
        >
          {x}
        </span>
      ))}
    </div>
  );
}

/** the voice EQ's curve: low cut, two dips, a little air */
function EqCurve() {
  const pts: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const x = i / 120;
    const f = 20 * Math.pow(1000, x);
    const lowcut = -24 * Math.max(0, Math.log2(69 / f));
    const shelf = -14.5 / (1 + Math.pow(f / 160, 2));
    const notch = -14.2 * Math.exp(-Math.pow(Math.log2(f / 205) * 9, 2));
    const bell = -14.2 * Math.exp(-Math.pow(Math.log2(f / 725) * 1.2, 2));
    const db = Math.max(-30, lowcut + shelf + notch + bell);
    pts.push(`${(x * 220).toFixed(1)},${(26 - db * 1.4).toFixed(1)}`);
  }
  return (
    <svg viewBox="0 0 220 72" className="h-[72px] w-[220px] bg-field" aria-hidden>
      <path d="M0 26H220" stroke="#d9d9d9" strokeWidth="1" />
      <polyline points={pts.join(" ")} fill="none" stroke="#ff2d6f" strokeWidth="1.6" />
    </svg>
  );
}
