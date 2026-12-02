"use client";
/* Look & settings: what the whole video looks like, how it sounds between scenes, the file it makes
   (as SettingsEditor.swift). */
import { friendly } from "@/lib/friendly";
import { useEffect, useRef, useState } from "react";
import type { Dict, Info } from "@/lib/web-render";
import { flag, num, set, str } from "@/lib/plan";
import { Check, Field, Folded, Section, Segments, Slider, light, useStored } from "./ui";
import { useStudio } from "./studio";

export const DEFAULT_ACCENT = "#ff2d6f";
export const ACCENTS: [string, string][] = [
  ["#ff2d6f", "Pink"],
  ["#e8262b", "Red"],
  ["#ff6a13", "Orange"],
  ["#13a05a", "Green"],
  ["#2a62ff", "Blue"],
  ["#7b3cf0", "Violet"],
];
const LOOKS: [string, string][] = [
  ["filled", "Filled"],
  ["outline", "Outline"],
  ["tint", "Tint"],
  ["mono", "Mono"],
];
const LOOK_HELP: Record<string, string> = {
  filled: "Solid blocks of the colour, with what's in them cut out in white.",
  outline: "Clips, notes and the visualizer as outlines. The hook is outlined too.",
  tint: "Pale blocks of the colour, with what's in them drawn in the colour itself.",
  mono: "Black ink, with the colour only on what's playing.",
};

export function SettingsEditor({ top, info, onChange }: { top: Dict; info: Info; onChange: (t: Dict) => void }) {
  const accent = str(top, "accent", DEFAULT_ACCENT).toLowerCase();
  const look = LOOKS.some(([l]) => l === top.look) ? str(top, "look") : "filled";
  const peek = flag(top, "peek_eye", true);
  const [showFades, setShowFades] = useStored("showFades", false);
  return (
    <div className="flex flex-col gap-10">
      <div>
        <span className="text-[11px] font-semibold tracking-[0.12em] text-pink uppercase">Look &amp; settings</span>
        <h3 className="mt-3 text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink">{info.name}</h3>
        <p className="mt-2 text-[15px] text-muted">
          {Math.round(info.tempo)} BPM · {Math.ceil(info.song_bars)} bars · {info.channels.length} sounds · {info.tracks.length} tracks
        </p>
        {info.missing_samples.length > 0 && (
          <p className="mt-2 text-[14px] text-pink-deep">
            Missing samples, silent in the video: {info.missing_samples.join(", ")}. Add them to the project folder and open it again.
          </p>
        )}
      </div>

      <Section title="Look">
        <Field label="Colour" help="The one colour the video is drawn in.">
          <div className="flex flex-wrap items-center gap-2">
            {ACCENTS.map(([hex, name]) => (
              <button
                key={hex}
                type="button"
                title={name}
                onClick={() => onChange(set(top, "accent", hex === DEFAULT_ACCENT ? undefined : hex))}
                className={`size-8 rounded-full transition-shadow ${accent === hex ? "shadow-[0_0_0_2px_white,0_0_0_4px_var(--color-ink)]" : ""}`}
                style={{ background: hex }}
              />
            ))}
            <label
              title="Your own"
              className={`relative size-8 cursor-pointer overflow-hidden rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] ${
                ACCENTS.some(([h]) => h === accent) ? "" : "shadow-[0_0_0_2px_white,0_0_0_4px_var(--color-ink)]"
              }`}
            >
              <input
                type="color"
                className="absolute inset-0 cursor-pointer opacity-0"
                value={accent}
                onChange={(e) => onChange(set(top, "accent", e.target.value.toLowerCase() === DEFAULT_ACCENT ? undefined : e.target.value))}
              />
            </label>
          </div>
        </Field>
        <Field label="Style" help={LOOK_HELP[look]}>
          <Segments value={look} options={LOOKS} onChange={(v) => onChange(set(top, "look", v === "filled" ? undefined : v))} />
        </Field>
        <Field label="Hand-drawn wobble" help="Every line wobbles a little, redrawn ten times a second.">
          <div className="flex h-10 items-center">
            <Check checked={flag(top, "boil", true)} onChange={(v) => onChange(set(top, "boil", v ? undefined : false))}>
              On
            </Check>
          </div>
        </Field>
        <Mascot peek={peek} top={top} onChange={onChange} />
      </Section>

      <Section title="Sound">
        <Field label="Master chain" help="Scenes that play only some sounds (the drums, one synth) get your master's clipping too, so they sound finished.">
          <div className="flex h-10 items-center">
            <Check checked={flag(top, "master", true)} onChange={(v) => onChange(set(top, "master", v ? undefined : false))}>
              Run everything through my master chain
            </Check>
          </div>
        </Field>
        <Field label="Between scenes" help="Silence between one scene and the next. A scene's own In & out tab can change it.">
          <Slider value={num(top, "gap", 0.4)} min={0} max={2} step={0.05} def={0.4} unit="s" onChange={(v) => onChange(set(top, "gap", v ?? 0.4))} />
        </Field>
        <Folded
          title="Fades"
          open={showFades}
          onOpen={setShowFades}
          changed={num(top, "fade", 0.3) !== 0.3 || num(top, "fade_in", 0.05) !== 0.05}
        >
          <Field label="Fade out">
            <Slider value={num(top, "fade", 0.3)} min={0} max={2} step={0.05} def={0.3} unit="s" onChange={(v) => onChange(set(top, "fade", v ?? 0.3))} />
          </Field>
          <Field label="Fade in">
            <Slider value={num(top, "fade_in", 0.05)} min={0} max={1} step={0.01} def={0.05} unit="s" onChange={(v) => onChange(set(top, "fade_in", v ?? 0.05))} />
          </Field>
        </Folded>
      </Section>

      <Section title="The video file">
        <Field label="Frame rate">
          <Segments value={num(top, "fps", 60)} options={[[30, "30 fps"], [60, "60 fps"]]} onChange={(v) => onChange(set(top, "fps", v))} />
        </Field>
      </Section>
    </div>
  );
}

/** who peeks in, in every project: Ziova (the eye, the only one whose pupil follows what's playing)
 *  or your own picture or GIF (kept in this browser) */
function Mascot({ peek, top, onChange }: { peek: boolean; top: Dict; onChange: (t: Dict) => void }) {
  const studio = useStudio();
  const [own, setOwn] = useState<{ name: string; url: string } | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let gone = false;
    studio
      .mascot()
      .then((m) => !gone && setOwn(m))
      .catch(() => !gone && setOwn(null));
    return () => {
      gone = true;
    };
  }, [studio]);
  const choose = async (f: File | null) => {
    setError(null);
    try {
      await studio.setMascot(f);
      if (own) URL.revokeObjectURL(own.url);
      setOwn(f ? { name: f.name, url: URL.createObjectURL(f) } : null);
    } catch (e) {
      setError(friendly(e, "Couldn't use that picture. Try a PNG or GIF."));
    }
  };
  return (
    <>
      <Field
        label="Mascot"
        help={
          own
            ? "Your mascot peeks in from an edge now and then, only where nothing is drawn."
            : "Ziova, the eye, peeks in from an edge now and then and watches what's playing. Only where nothing is drawn."
        }
      >
        <div className="flex h-10 items-center">
          <Check checked={peek} onChange={(v) => onChange(set(top, "peek_eye", v ? undefined : false))}>
            On
          </Check>
        </div>
        {peek && own !== undefined && (
          <div className="flex flex-col gap-3">
            <Segments
              value={own ? "own" : "ziova"}
              options={[
                ["ziova", "Ziova"],
                ["own", "Your own"],
              ]}
              onChange={(v) => (v === "ziova" ? void choose(null) : !own && input.current?.click())}
            />
            {own && (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={own.url} alt="" className="size-10 rounded-[10px] bg-field object-contain" />
                <span className="max-w-[220px] truncate text-[14px] text-ink">{own.name}</span>
                <button type="button" className={light} onClick={() => input.current?.click()}>
                  Choose…
                </button>
              </div>
            )}
            {error && <span className="text-[13px] text-pink-deep">{error}</span>}
            <span className="text-[12px] text-faint">The same in all your projects, in this browser.</span>
            <input
              ref={input}
              type="file"
              accept="image/png,image/gif,image/webp,image/apng,image/jpeg"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void choose(f);
              }}
            />
          </div>
        )}
      </Field>
      {peek && (
        <Field label="Mascot size">
          <Slider value={num(top, "peek_size", 300)} min={160} max={520} step={10} def={300} unit="px" onChange={(v) => onChange(set(top, "peek_size", v))} />
        </Field>
      )}
    </>
  );
}
