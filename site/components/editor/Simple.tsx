"use client";
/* The first screen after a project opens: the video Flipbook already planned, a preview of it, the
   button that makes it, and the few things people change (the opening line, the scenes, the colour,
   the part of the song). Everything else is behind "More options" (Editor.tsx). */
import { useRef, useState } from "react";
import type { Info } from "@/lib/web-render";
import { estimateSeconds, set, settle, str, type Draft } from "@/lib/plan";
import { hookEdit } from "./IntroEditor";
import { ListenBar, PreviewPane, loadingNote, useListen } from "./Preview";
import { SectionPane } from "./SectionPane";
import { ACCENTS, DEFAULT_ACCENT } from "./SettingsEditor";
import { sectionOf } from "./Editor";
import { stop, useLoading } from "./studio";
import { dark, light, textButton } from "./ui";

const KIND: Record<string, string> = { playlist: "Playlist", pianoroll: "Piano roll", waveform: "Sample" };

export function Simple({
  info,
  draft,
  onDraft,
  planning,
  onReplan,
  onRender,
  onMore,
  onNew,
  restored,
  onStartOver,
}: {
  info: Info;
  draft: Draft;
  onDraft: (d: Draft) => void;
  planning: boolean;
  onReplan: (section: [number, number]) => void;
  onRender: () => void;
  onMore: () => void;
  onNew: () => void;
  /** the plan is the one kept from your last visit */
  restored: boolean;
  onStartOver: () => void;
}) {
  const loading = useLoading();
  // what the preview shows: the opening ("intro") or a scene's id
  const [focus, setFocus] = useState("intro");
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [picking, setPicking] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // the picker covers this screen: bring its top into view
  const pick = (on: boolean) => {
    stop();
    setPicking(on);
    const r = root.current?.getBoundingClientRect();
    if (r && r.top < 0) window.scrollTo({ top: window.scrollY + r.top - 96, behavior: "smooth" });
  };
  const [opened] = useState(() => ({ text: str(draft.intro, "intro_text"), times: draft.intro.intro_word_times }));
  const { listen, mixing, error: listenError, edited, start: listenFrom, close: closeListen } = useListen(draft);

  const included = draft.scenes.filter((s) => !s.d.skip).length;
  const secs = estimateSeconds(draft, info);
  const section = sectionOf(draft, info);
  const accent = str(draft.top, "accent", DEFAULT_ACCENT).toLowerCase();
  const shown = focus === "intro" || draft.scenes.some((s) => s.id === focus && !s.d.skip) ? focus : "intro";

  const setScene = (id: string, d: Draft["scenes"][number]["d"]) =>
    onDraft({ ...draft, scenes: draft.scenes.map((s) => (s.id === id ? { ...s, d: settle(s.d, d, info) } : s)) });

  const make = () => {
    stop();
    closeListen();
    onRender();
  };

  return (
    <div ref={root} className="relative flex flex-1 flex-col">
      {listen && <ListenBar listen={listen} draft={draft} edited={edited} onAgain={() => void listenFrom(shown)} onClose={closeListen} onScene={setFocus} />}

      <div className="grid flex-1 gap-10 p-5 sm:p-9 lg:grid-cols-[300px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14 lg:p-10">
        {/* the project, and the one button that matters */}
        <div className="min-w-0 lg:col-start-2 lg:row-start-1">
          <h2 className="text-[30px] leading-[1.1] font-semibold tracking-[-0.02em] text-ink sm:text-[36px]">{info.name}</h2>
          <p className="mt-2 text-[15px] text-muted tabular-nums">
            About {clock(secs)} · {included} {included === 1 ? "scene" : "scenes"}
            {restored && (
              <>
                {" · "}your last edits are back.{" "}
                <button type="button" className="font-medium text-pink hover:text-pink-deep" onClick={onStartOver}>
                  Start fresh
                </button>
              </>
            )}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            <button type="button" className={`${dark} h-14 px-8 text-[17px]`} onClick={make} disabled={planning || included === 0}>
              {planning ? "Planning…" : "Make my video"}
              {!planning && (
                <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 8h10M9 4l4 4-4 4" />
                </svg>
              )}
            </button>
            <span className="text-[14px] text-muted">{included === 0 ? "Tick at least one scene." : "Or change something below."}</span>
          </div>
        </div>

        {/* the preview */}
        <div className="mx-auto flex w-full max-w-[300px] flex-col gap-3 lg:sticky lg:top-24 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start">
          <PreviewPane draft={draft} pane={shown} chosen={chosen} onChosen={setChosen} />
          <button
            type="button"
            className={`${light} justify-center`}
            onClick={() => (listen ? closeListen() : void listenFrom(shown))}
            disabled={mixing || planning || included === 0}
          >
            {mixing ? (
              loading ? loadingNote(loading) : "Getting the sound ready…"
            ) : listen ? (
              "Stop listening"
            ) : (
              <>
                <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor">
                  <path d="M4 2.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 4 2.5Z" />
                </svg>
                Hear it
              </>
            )}
          </button>
          {listenError && <p className="text-[13px] text-pink-deep">{listenError}</p>}
        </div>

        {/* what you can change */}
        <div className="flex min-w-0 flex-col gap-10 lg:col-start-2 lg:row-start-2">
          <Block title="Opening line" note="On screen and spoken before the beat drops.">
            <input
              className="h-14 w-full rounded-[16px] bg-field px-5 text-[20px] font-semibold tracking-[-0.01em] text-ink outline-none placeholder:font-normal placeholder:text-faint focus:shadow-[inset_0_0_0_2px_var(--color-pink)]"
              value={str(draft.intro, "intro_text")}
              placeholder="how to make beats like…"
              spellCheck={false}
              onFocus={() => setFocus("intro")}
              onChange={(e) => onDraft({ ...draft, intro: hookEdit(draft.intro, e.target.value, info, opened) })}
            />
          </Block>

          <Block title="Scenes" note="Click one to see it. Untick it to leave it out.">
            <ol className={`flex flex-col gap-1.5 ${planning ? "pointer-events-none opacity-50" : ""}`}>
              {draft.scenes.map((s, i) => {
                const on = !s.d.skip;
                const n = draft.scenes.slice(0, i + 1).filter((x) => !x.d.skip).length;
                const active = on && shown === s.id;
                return (
                  <li
                    key={s.id}
                    className={`flex h-14 cursor-pointer items-center gap-4 rounded-[16px] px-4 transition-colors ${
                      active ? "bg-field shadow-[inset_0_0_0_2px_var(--color-ink)]" : "bg-field/60 hover:bg-field"
                    }`}
                    onClick={() => on && setFocus(s.id)}
                  >
                    <Tick
                      on={on}
                      label={on ? "Leave this scene out" : "Put this scene back"}
                      onChange={(v) => {
                        setScene(s.id, set(s.d, "skip", v ? undefined : true));
                        if (v) setFocus(s.id);
                      }}
                    />
                    <span className={`w-5 shrink-0 text-[13px] font-semibold tabular-nums ${on ? "text-pink" : "text-faint"}`}>{on ? n : ""}</span>
                    <input
                      className={`min-w-0 flex-1 bg-transparent text-[16px] font-medium outline-none ${on ? "text-ink" : "text-faint line-through"}`}
                      value={str(s.d, "title").replace(/\s*\n\s*/g, " ")}
                      placeholder="untitled"
                      aria-label="Scene title"
                      spellCheck={false}
                      disabled={!on}
                      onFocus={() => setFocus(s.id)}
                      onChange={(e) => setScene(s.id, set(s.d, "title", e.target.value))}
                    />
                    <span className="hidden shrink-0 text-[13px] text-muted sm:inline">{KIND[str(s.d, "kind")] ?? ""}</span>
                  </li>
                );
              })}
            </ol>
          </Block>

          <Block title="Colour">
            <div className="flex flex-wrap items-center gap-3">
              {ACCENTS.map(([hex, name]) => (
                <button
                  key={hex}
                  type="button"
                  title={name}
                  aria-label={name}
                  aria-pressed={accent === hex}
                  onClick={() => onDraft({ ...draft, top: set(draft.top, "accent", hex === DEFAULT_ACCENT ? undefined : hex) })}
                  className={`size-10 rounded-full transition-shadow ${accent === hex ? "shadow-[0_0_0_3px_white,0_0_0_5px_var(--color-ink)]" : ""}`}
                  style={{ background: hex }}
                />
              ))}
            </div>
          </Block>

          <Block
            title="Part of the song"
            note={`The scenes come from these bars.${section[0] === info.suggested_section[0] && section[1] === info.suggested_section[1] ? " Flipbook picked the drop." : ""}`}
          >
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <span className="text-[16px] font-semibold text-ink tabular-nums">
                Bars {section[0] + 1}–{section[1]}
              </span>
              <span className="text-[14px] text-muted tabular-nums">{((section[1] - section[0]) * info.sec_per_bar).toFixed(0)} s</span>
              <button type="button" className={light} onClick={() => pick(true)} disabled={planning}>
                Change
              </button>
            </div>
          </Block>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-hair pt-6">
            <button type="button" className={textButton} onClick={onMore}>
              More options
            </button>
            <button type="button" className="text-[13px] font-medium text-muted hover:text-ink" onClick={onNew}>
              Open a different project
            </button>
          </div>
        </div>
      </div>

      {picking && (
        <div className="absolute inset-0 z-30 overflow-auto rounded-[inherit] bg-white p-5 sm:p-9">
          <button
            type="button"
            className={`${light} mb-6`}
            onClick={() => pick(false)}
          >
            <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 3 5 8l5 5" />
            </svg>
            Back
          </button>
          <SectionPane
            info={info}
            section={section}
            planning={planning}
            onReplan={(w) => {
              onReplan(w);
              setFocus("intro");
              pick(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

function Block({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
        {note && <p className="mt-0.5 text-[14px] text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** a big round tick: in the video, or left out */
function Tick({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!on);
      }}
      className={`grid size-7 shrink-0 place-items-center rounded-full border-2 transition-colors ${on ? "border-pink bg-pink text-white" : "border-black/20 bg-white text-transparent hover:border-black/40"}`}
    >
      <svg viewBox="0 0 12 12" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.5 6.3l2.3 2.2 4.7-5" />
      </svg>
    </button>
  );
}

function clock(s: number) {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}
