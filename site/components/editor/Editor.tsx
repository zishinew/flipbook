"use client";
/* The editor, laid out as the Mac app: the project and its two big buttons on top; on the left the
   look, the part of the song, and the video itself (the intro, then the scenes in the order they
   play, the ones left out folded away); the one you're on in the middle; the preview on the right,
   with a play button. The plan is kept here as a Draft (lib/plan.ts). */
import { useRef, useState } from "react";
import type { Dict, Info, OverlayBox } from "@/lib/web-render";
import { channelName, duplicate, estimateSeconds, ints, kindName, newScene, num, playingAudio, sceneTitle, settle, str, type Draft } from "@/lib/plan";
import { IntroEditor } from "./IntroEditor";
import { ListenBar, PreviewPane, loadingNote, useListen, type Handles, type PreviewControls } from "./Preview";
import { OverlaysSection, overlayItems, storeOverlays } from "./Overlays";
import { moveReaction, reactionItems, ReactionsSection, resizeReaction } from "./Reactions";
import { stop, useLoading } from "./studio";
import { SceneEditor, type SceneTab } from "./SceneEditor";
import { DEFAULT_ACCENT, SettingsEditor } from "./SettingsEditor";
import { SectionPane } from "./SectionPane";
import { Eye, Section, Spinner, dark, light, useStored } from "./ui";

export type Pane = "song" | "intro" | "settings" | string; // or a scene's id

const SCENE_TABS: SceneTab[] = ["picture", "sound", "transition", "extras"];

export function Editor({
  info,
  draft,
  onDraft,
  pane,
  onPane,
  planning,
  onReplan,
  onRender,
  making = false,
  bar,
  onNew,
  restored,
  onStartOver,
  onSavePlan,
  onOpenPlan,
  undo,
}: {
  info: Info;
  draft: Draft;
  onDraft: (d: Draft) => void;
  pane: Pane;
  onPane: (p: Pane) => void;
  planning: boolean;
  /** plan the scenes again: from other bars, or (null) the same ones as another kind of video */
  onReplan: (section: [number, number] | null, type?: string) => void;
  onRender: () => void;
  /** the video's being made (Make my video waits) */
  making?: boolean;
  /** the video being made, or made: along the bottom */
  bar?: React.ReactNode;
  /** close this project, to open another */
  onNew: () => void;
  /** the plan is the one kept from your last visit */
  restored: boolean;
  onStartOver: () => void;
  onSavePlan: () => void;
  /** an error to show, or null */
  onOpenPlan: (f: File) => Promise<string | null>;
  /** whether there's something to undo and to redo, and the way to (back: undo) */
  undo: { can: [boolean, boolean]; go: (back: boolean) => void };
}) {
  const planFile = useRef<HTMLInputElement>(null);
  const [planNote, setPlanNote] = useState<string | null>(null);
  const loading = useLoading();
  const { listen, mixing, error: listenError, edited, start: listenFrom, close: closeListen } = useListen(draft);
  const preview = useRef<PreviewControls>(null);
  // the preview: where you scrubbed to and the overlay picked, per scene ("intro" or its id)
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState<Record<string, number | null>>({});
  const boxes = useRef<Record<string, OverlayBox[]>>({});
  const [storedTab, setTab] = useStored<string>("sceneTab", "picture");
  const tab = (SCENE_TABS.includes(storedTab as SceneTab) ? storedTab : "picture") as SceneTab;
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [showLeftOut, setShowLeftOut] = useStored("showLeftOut", false);
  const included = draft.scenes.filter((s) => !s.d.skip).length;
  const leftOut = draft.scenes.length - included;
  const secs = estimateSeconds(draft, info);
  const sceneIndex = draft.scenes.findIndex((s) => s.id === pane);
  const scene = sceneIndex >= 0 ? draft.scenes[sceneIndex] : null;
  const firstIn = draft.scenes.findIndex((s) => !s.d.skip);
  // the fold opens by itself when the scene you're on is left out
  const leftOutOpen = showLeftOut || !!scene?.d.skip;
  const videoNumber = (i: number) => (draft.scenes[i].d.skip ? 0 : draft.scenes.slice(0, i + 1).filter((x) => !x.d.skip).length);

  const setScene = (id: string, d: Dict) =>
    onDraft({ ...draft, scenes: draft.scenes.map((s) => (s.id === id ? { ...s, d: settle(s.d, d, info) } : s)) });
  const add = (kind: string) => {
    const item = newScene(kind, info, sectionOf(draft, info)[0]);
    const at = sceneIndex >= 0 ? sceneIndex + 1 : draft.scenes.length;
    onDraft({ ...draft, scenes: [...draft.scenes.slice(0, at), item, ...draft.scenes.slice(at)] });
    onPane(item.id);
    setAdding(false);
  };
  // Listen: the soundtrack, from the scene you're on (the preview's clip stops)
  const listenNow = (from: string = pane) => {
    preview.current?.pause();
    void listenFrom(from);
  };

  // an overlay picked in its list or on the preview: the preview goes to a moment it's up, if it isn't
  const pick = (target: string, items: Dict[]) => (i: number | null) => {
    setPicked((p) => ({ ...p, [target]: i }));
    if (i === null) return;
    const beat = 60 / info.tempo;
    const start = (typeof items[i]?.at === "number" ? (items[i].at as number) : 0) * beat;
    const n = typeof items[i]?.beats === "number" ? (items[i].beats as number) : 0;
    if (target !== "intro" && preview.current?.reveal(target, start, n > 0 ? start + n * beat : Infinity)) return; // (the clip)
    const b = boxes.current[target]?.find((x) => x.i === i);
    if (b && !b.on) setChosen((c) => ({ ...c, [target]: start + 0.4 }));
  };
  const handles = ((): Handles | undefined => {
    if (scene) {
      const items = overlayItems(scene.d, "overlays");
      return {
        items,
        picked: picked[scene.id] ?? null,
        onPick: pick(scene.id, items),
        onMove: (i, o) => setScene(scene.id, storeOverlays(scene.d, "overlays", items.map((x, k) => (k === i ? o : x)))),
        reactions: {
          items: reactionItems(scene.d),
          onMove: (i, x, y, drawn) => setScene(scene.id, moveReaction(scene.d, i, x, y, drawn)),
          onSize: (i, size, x, y) => setScene(scene.id, resizeReaction(scene.d, i, size, x, y)),
          onGrab: () => setTab("extras"),
        },
      };
    }
    if (pane !== "intro") return undefined;
    const items = overlayItems(draft.intro, "intro_overlays");
    return {
      items,
      picked: picked.intro ?? null,
      onPick: pick("intro", items),
      onMove: (i, o) => onDraft({ ...draft, intro: storeOverlays(draft.intro, "intro_overlays", items.map((x, k) => (k === i ? o : x))) }),
    };
  })();

  const move = (from: number, to: number) => {
    if (from === to) return;
    const sc = [...draft.scenes];
    const [it] = sc.splice(from, 1);
    sc.splice(to > from ? to - 1 : to, 0, it);
    onDraft({ ...draft, scenes: sc });
  };

  // a scene's row: dragged to reorder, the eye leaves it out or puts it back
  const row = (i: number, last: boolean) => {
    const s = draft.scenes[i];
    const on = !s.d.skip;
    return (
      <li
        key={s.id}
        draggable
        onDragStart={(e) => {
          setDragging(i);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(e) => {
          if (dragging === null) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          setOver(e.clientY < r.top + r.height / 2 ? i : i + 1);
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragging !== null && over !== null) move(dragging, over);
          setDragging(null);
          setOver(null);
        }}
        onDragEnd={() => {
          setDragging(null);
          setOver(null);
        }}
        className={`relative ${dragging === i ? "opacity-40" : ""}`}
      >
        {over === i && dragging !== null && <span className="absolute -top-px right-2 left-2 h-0.5 rounded-full bg-pink" />}
        {over === i + 1 && dragging !== null && last && <span className="absolute right-2 -bottom-px left-2 h-0.5 rounded-full bg-pink" />}
        <div
          className={`group flex min-h-12 cursor-pointer items-center gap-2.5 rounded-[12px] px-3 py-1.5 transition-colors ${pane === s.id ? "bg-field" : "hover:bg-field/60"}`}
          onClick={() => onPane(s.id)}
        >
          <span className="w-4 shrink-0 text-right text-[11px] font-semibold text-pink tabular-nums">{on ? videoNumber(i) : ""}</span>
          <KindIcon kind={str(s.d, "kind", "playlist")} className={on ? "text-muted" : "text-faint"} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={`truncate text-[14px] ${on ? "font-medium text-ink" : "text-faint"}`}>{sceneTitle(s.d)}</span>
            <span className={`truncate text-[11.5px] tabular-nums ${on ? "text-muted" : "text-faint"}`}>{caption(s.d, info)}</span>
          </span>
          <button
            type="button"
            title={on ? "Leave it out of the video" : "Put it back in the video"}
            aria-pressed={on}
            className={`shrink-0 ${on ? "text-muted opacity-0 group-hover:opacity-100 focus:opacity-100" : "text-faint"} hover:text-ink`}
            onClick={(e) => {
              e.stopPropagation();
              setScene(s.id, { ...s.d, skip: on ? true : undefined });
            }}
          >
            <Eye open={on} className="size-[17px]" />
          </button>
        </div>
      </li>
    );
  };
  const inVideo = draft.scenes.map((s, i) => [s, i] as const).filter(([s]) => !s.d.skip);
  const outOfVideo = draft.scenes.map((s, i) => [s, i] as const).filter(([s]) => s.d.skip);
  const dragEvents = {
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
    },
  };

  return (
    <div className="flex flex-1 flex-col xl:min-h-0">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-hair px-5 py-4 sm:px-7">
        <button
          type="button"
          className="grid size-10 shrink-0 place-items-center rounded-full bg-black/[0.06] text-ink hover:bg-black/[0.1]"
          onClick={onNew}
          title="Close this project and open another"
          aria-label="Open another project"
        >
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 4.5c0-.6.4-1 1-1h3l1.5 1.5H13c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1Z" />
          </svg>
        </button>
        <div className="min-w-0">
          <h2 className="truncate text-[19px] font-semibold tracking-[-0.02em] text-ink">{info.name}</h2>
          <p className="text-[13px] text-muted tabular-nums">
            {included} {included === 1 ? "scene" : "scenes"} · about {clock(secs)}
            {restored && (
              <>
                {" · "}your last edits are back.{" "}
                <button type="button" className="font-medium text-pink hover:text-pink-deep" onClick={onStartOver}>
                  Start fresh
                </button>
              </>
            )}
          </p>
        </div>
        <span className="flex-1" />
        <div className="flex items-center">
          <StepButton back disabled={!undo.can[0]} onClick={() => undo.go(true)} />
          <StepButton disabled={!undo.can[1]} onClick={() => undo.go(false)} />
        </div>
        {listenError && <span className="text-[13px] text-pink-deep">{listenError}</span>}
        <button className={light} onClick={() => listenNow()} disabled={mixing || planning || included === 0} title="The whole soundtrack, from the scene you're on">
          {mixing ? (loading ? loadingNote(loading) : "Mixing…") : "Listen"}
        </button>
        <button
          className={dark}
          onClick={() => {
            stop();
            closeListen();
            onRender();
          }}
          disabled={planning || making || included === 0}
          title={included === 0 ? "Put at least one scene in the video" : making ? "Your video is being made" : undefined}
        >
          {planning ? "Planning…" : making ? "Making…" : "Make my video"}
        </button>
      </header>
      {listen && <ListenBar listen={listen} draft={draft} edited={edited} onAgain={() => listenNow()} onClose={closeListen} onScene={onPane} />}

      <div className={`grid flex-1 lg:grid-cols-[272px_minmax(0,1fr)] xl:min-h-0 ${pane === "song" ? "" : "xl:grid-cols-[272px_minmax(0,1fr)_320px]"}`}>
        <nav
          data-lenis-prevent
          className="flex flex-col gap-0.5 border-b border-hair p-3 lg:col-start-1 lg:row-start-1 lg:border-r lg:border-b-0 xl:overflow-y-auto pane-scroll"
        >
          <ToolRow active={pane === "settings"} onClick={() => onPane("settings")} title="Look & settings" icon={<Swatch color={str(draft.top, "accent", DEFAULT_ACCENT)} />} />
          <ToolRow
            active={pane === "song"}
            onClick={() => onPane("song")}
            title="Part of the song"
            detail={planning ? undefined : sectionNote(draft)}
            icon={
              planning ? (
                <Spinner className="size-4 border-2" />
              ) : (
                <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 12.5V3.5l7-1.5v9" />
                  <circle cx="4.3" cy="12.5" r="1.8" />
                  <circle cx="11.3" cy="11" r="1.8" />
                </svg>
              )
            }
          />

          <div className="mt-5 mb-1 flex items-center gap-2 px-3">
            <span className="text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">Video</span>
            <span className="text-[11px] text-faint tabular-nums">{clock(secs)}</span>
            <span className="flex-1" />
            <button type="button" className="text-[13px] font-medium text-pink hover:text-pink-deep" onClick={() => setAdding(!adding)}>
              {adding ? "Cancel" : "+ Add scene"}
            </button>
          </div>
          {adding && (
            <div className="mb-2 flex flex-wrap gap-1.5 px-2">
              {Object.entries(kindName).map(([k, label]) => (
                <button key={k} type="button" className="flex h-8 items-center gap-1.5 rounded-full bg-field px-3 text-[13px] font-medium text-ink hover:bg-black/[0.08]" onClick={() => add(k)}>
                  <KindIcon kind={k} className="text-muted" />
                  {label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => onPane("intro")}
            className={`flex min-h-12 w-full items-center gap-2.5 rounded-[12px] px-3 py-1.5 text-left transition-colors ${pane === "intro" ? "bg-field" : "hover:bg-field/60"}`}
          >
            <span className="w-4 shrink-0" />
            <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" />
              <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" />
            </svg>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[14px] font-medium text-ink">Intro</span>
              <span className="truncate text-[11.5px] text-muted">{str(draft.intro, "intro_text") || "no hook"}</span>
            </span>
          </button>
          <ol className={planning ? "opacity-50" : ""} {...dragEvents}>
            {inVideo.map(([, i], k) => row(i, k === inVideo.length - 1))}
          </ol>
          {included === 0 && <p className="px-3 py-2 text-[13px] text-faint">Nothing in the video yet. Put a scene back with its eye.</p>}

          {leftOut > 0 && (
            <div className="mt-3">
              <button
                type="button"
                className="flex h-8 items-center gap-2 px-3 text-[11px] font-semibold tracking-[0.12em] text-muted uppercase hover:text-ink"
                onClick={() => setShowLeftOut(!leftOutOpen)}
                aria-expanded={leftOutOpen}
              >
                <svg viewBox="0 0 12 12" className={`size-2.5 transition-transform ${leftOutOpen ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4.5 2.5 8 6l-3.5 3.5" />
                </svg>
                Left out
                <span className="text-faint tabular-nums">{leftOut}</span>
              </button>
              {leftOutOpen && (
                <ol className={planning ? "opacity-50" : ""} {...dragEvents}>
                  {outOfVideo.map(([, i], k) => row(i, k === outOfVideo.length - 1))}
                </ol>
              )}
            </div>
          )}
        </nav>

        <main data-lenis-prevent className="min-w-0 p-5 sm:p-9 lg:col-start-2 lg:row-span-2 lg:row-start-1 xl:row-span-1 xl:overflow-y-auto pane-scroll">
          {pane === "song" ? (
            <SectionPane info={info} section={sectionOf(draft, info)} planning={planning} onReplan={onReplan} />
          ) : pane === "intro" ? (
            <IntroEditor
              intro={draft.intro}
              info={info}
              top={draft.top}
              onChange={(intro) => onDraft({ ...draft, intro })}
              onTop={(top) => onDraft({ ...draft, top })}
              extrasCount={overlayItems(draft.intro, "intro_overlays").length}
              extras={
                <>
                  <Section title="Visualizers">
                    <OverlaysSection
                      accent={str(draft.top, "accent", DEFAULT_ACCENT)}
                      d={draft.intro}
                      dKey="intro_overlays"
                      hook
                      viz
                      info={info}
                      picked={picked.intro ?? null}
                      onPick={pick("intro", overlayItems(draft.intro, "intro_overlays"))}
                      onChange={(intro) => onDraft({ ...draft, intro })}
                    />
                  </Section>
                  <Section title="Overlays">
                    <OverlaysSection
                      accent={str(draft.top, "accent", DEFAULT_ACCENT)}
                      d={draft.intro}
                      dKey="intro_overlays"
                      hook
                      info={info}
                      picked={picked.intro ?? null}
                      onPick={pick("intro", overlayItems(draft.intro, "intro_overlays"))}
                      onChange={(intro) => onDraft({ ...draft, intro })}
                    />
                  </Section>
                </>
              }
            />
          ) : pane === "settings" ? (
            <div className="flex flex-col gap-10">
              <SettingsEditor
                top={draft.top}
                info={info}
                onChange={(top) => onDraft({ ...draft, top })}
                onType={(t) => onReplan(null, t)}
                planning={planning}
              />
              <Section title="Plan file">
                <p className="-mt-2 text-[13px] text-faint">Your edits are kept in this browser. Save them as a file to open on another computer or in the Mac app.</p>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className={light} onClick={onSavePlan}>
                    Save plan
                  </button>
                  <button type="button" className={light} onClick={() => planFile.current?.click()}>
                    Open plan…
                  </button>
                  <input
                    ref={planFile}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) setPlanNote(await onOpenPlan(f));
                    }}
                  />
                </div>
                {planNote && <p className="text-[13px] text-pink-deep">{planNote}</p>}
              </Section>
            </div>
          ) : scene ? (
            <SceneEditor
              key={scene.id}
              d={scene.d}
              n={videoNumber(sceneIndex)}
              first={sceneIndex === firstIn}
              info={info}
              top={draft.top}
              playing={playingAudio(draft, scene.id)}
              tab={tab}
              onTab={setTab}
              onChange={(d) => setScene(scene.id, d)}
              onPlay={() => preview.current?.play()}
              onListen={() => listenNow(scene.id)}
              playhead={() => preview.current?.shown(scene.id) ?? null}
              reveal={(start, end, settle) => {
                if (!preview.current?.reveal(scene.id, start, end, settle)) setChosen((c) => ({ ...c, [scene.id]: start + settle }));
              }}
              visualizers={
                <OverlaysSection
                  accent={str(draft.top, "accent", DEFAULT_ACCENT)}
                  d={scene.d}
                  dKey="overlays"
                  hook={false}
                  viz
                  info={info}
                  picked={picked[scene.id] ?? null}
                  onPick={pick(scene.id, overlayItems(scene.d, "overlays"))}
                  onChange={(d) => setScene(scene.id, d)}
                  playhead={() => preview.current?.shown(scene.id) ?? null}
                />
              }
              extras={
                <>
                  <Section title="Reactions">
                    <ReactionsSection
                      d={scene.d}
                      info={info}
                      onChange={(d) => setScene(scene.id, d)}
                      playhead={() => preview.current?.shown(scene.id) ?? null}
                      reveal={(start, end, settle) => {
                        if (!preview.current?.reveal(scene.id, start, end, settle)) setChosen((c) => ({ ...c, [scene.id]: start + settle }));
                      }}
                    />
                  </Section>
                  <Section title="Overlays">
                    <OverlaysSection
                      accent={str(draft.top, "accent", DEFAULT_ACCENT)}
                      d={scene.d}
                      dKey="overlays"
                      hook={false}
                      info={info}
                      picked={picked[scene.id] ?? null}
                      onPick={pick(scene.id, overlayItems(scene.d, "overlays"))}
                      onChange={(d) => setScene(scene.id, d)}
                      now={() => preview.current?.now(scene.id) ?? null}
                      playhead={() => preview.current?.shown(scene.id) ?? null}
                    />
                  </Section>
                </>
              }
              onDuplicate={() => {
                const c = duplicate(scene);
                onDraft({ ...draft, scenes: [...draft.scenes.slice(0, sceneIndex + 1), c, ...draft.scenes.slice(sceneIndex + 1)] });
                onPane(c.id);
              }}
              onDelete={() => {
                const sc = draft.scenes.filter((s) => s.id !== scene.id);
                onDraft({ ...draft, scenes: sc });
                onPane(sc.length ? sc[Math.min(sceneIndex, sc.length - 1)].id : "intro");
              }}
            />
          ) : null}
        </main>

        {/* the song's part has the width to itself: its playlist is the picture there */}
        <aside
          data-lenis-prevent
          className={`border-t border-hair p-5 lg:col-start-1 lg:row-start-2 lg:border-t-0 lg:border-r lg:p-4 xl:col-start-3 xl:row-start-1 xl:overflow-y-auto pane-scroll xl:border-r-0 xl:border-l ${pane === "song" ? "hidden" : ""}`}
        >
          <div className="mx-auto max-w-[300px] lg:sticky lg:top-24 xl:static">
            <PreviewPane
              ref={preview}
              draft={draft}
              pane={pane}
              chosen={chosen}
              onChosen={setChosen}
              handles={handles}
              onShot={(target, b) => {
                boxes.current[target] = b;
              }}
              onPlaying={closeListen}
            />
          </div>
        </aside>
      </div>
      {bar}
    </div>
  );
}

function ToolRow({ active, onClick, title, detail, icon }: { active: boolean; onClick: () => void; title: string; detail?: string; icon: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-11 w-full items-center gap-2.5 rounded-[12px] px-3 text-left transition-colors ${active ? "bg-field" : "hover:bg-field/60"}`}
    >
      <span className="grid w-4 shrink-0 place-items-center text-muted">{icon}</span>
      <span className="flex-1 truncate text-[14px] font-medium text-ink">{title}</span>
      {detail && <span className="shrink-0 text-[12px] text-muted tabular-nums">{detail}</span>}
    </button>
  );
}

function Swatch({ color }: { color: string }) {
  return <span className="size-3.5 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.1)]" style={{ background: color }} />;
}

/** what a scene shows: a playlist, a piano roll, a sample's waveform */
/** Undo (back) or Redo, as arrows in the header */
function StepButton({ back = false, disabled, onClick }: { back?: boolean; disabled: boolean; onClick: () => void }) {
  const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
  const keys = back ? (mac ? "⌘Z" : "Ctrl+Z") : mac ? "⇧⌘Z" : "Ctrl+Y";
  return (
    <button
      type="button"
      className="grid size-10 place-items-center rounded-full text-ink transition-colors hover:bg-black/[0.06] disabled:text-black/20 disabled:hover:bg-transparent"
      disabled={disabled}
      onClick={onClick}
      title={`${back ? "Undo" : "Redo"} (${keys})`}
      aria-label={back ? "Undo" : "Redo"}
    >
      <svg viewBox="0 0 16 16" className={`size-4 ${back ? "" : "-scale-x-100"}`} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5.5 3.5 2.5 6.5l3 3" />
        <path d="M2.5 6.5h7a4 4 0 0 1 0 8H7" />
      </svg>
    </button>
  );
}

function KindIcon({ kind, className = "" }: { kind: string; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`size-4 shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-label={kindName[kind]}>
      {kind === "pianoroll" ? (
        <>
          <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
          <path d="M6 2.5v11M10 2.5v11M2 9h12" />
        </>
      ) : kind === "waveform" ? (
        <path d="M1.5 8h1.5M4.5 5v6M7 2.5v11M9.5 4.5v7M12 6.5v3M14.5 8h0" />
      ) : (
        <path d="M2 4h3M7 4h7M2 8h6M10 8h4M2 12h2M6 12h8" />
      )}
    </svg>
  );
}

/** under a scene's title: what you hear, how long, and anything set off the usual */
function caption(d: Dict, info: Info) {
  const bars = Math.round(num(d, "bars", 4));
  const parts: string[] = [];
  const heard = ints(d, "audio");
  if (d.audio === "sample") parts.push(str(d, "label") || "The sample");
  else if (heard) parts.push(heard.length === 1 ? channelName(info, heard[0]) : `${heard.length} sounds`);
  else parts.push("Full mix");
  parts.push(bars === 1 ? "1 bar" : `${bars} bars`);
  const g = num(d, "gain_db", 0);
  if (g) parts.push(`${g > 0 ? "+" : ""}${g.toFixed(1)} dB`);
  if (d.seamless === true) parts.push("flows on");
  return parts.join(" · ");
}

export function sectionOf(draft: Draft, info: Info): [number, number] {
  const s = draft.top.section;
  return Array.isArray(s) && s.length === 2 ? [s[0] as number, s[1] as number] : info.suggested_section;
}

function sectionNote(draft: Draft) {
  const s = draft.top.section;
  return Array.isArray(s) ? `bars ${(s[0] as number) + 1}–${s[1]}` : "whole song";
}

function clock(s: number) {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}
