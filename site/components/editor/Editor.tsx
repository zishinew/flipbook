"use client";
/* The editor: the video's parts on the left (the song, the intro, the scenes, settings), the one
   you're on to the right, as the Mac app lays it out. The plan is kept here as a Draft (lib/plan.ts). */
import { useEffect, useRef, useState } from "react";
import type { Dict, Info, OverlayBox } from "@/lib/web-render";
import { duplicate, estimateSeconds, kindName, newScene, sceneTitle, settle, str, toPlan, type Draft } from "@/lib/plan";
import { IntroEditor } from "./IntroEditor";
import { ListenBar, PreviewPane, loadingNote, type Handles, type Listening } from "./Preview";
import { OverlaysSection, overlayItems, storeOverlays } from "./Overlays";
import { ReactionsSection } from "./Reactions";
import { stop, useLoading, useStudio } from "./studio";
import { SceneEditor } from "./SceneEditor";
import { SettingsEditor } from "./SettingsEditor";
import { SectionPane } from "./SectionPane";
import { Eye, dark, light } from "./ui";

export type Pane = "song" | "intro" | "settings" | string; // or a scene's id

export function Editor({
  info,
  draft,
  onDraft,
  pane,
  onPane,
  planning,
  onReplan,
  onRender,
  onBack,
  restored,
  onStartOver,
  onSavePlan,
  onOpenPlan,
}: {
  info: Info;
  draft: Draft;
  onDraft: (d: Draft) => void;
  pane: Pane;
  onPane: (p: Pane) => void;
  planning: boolean;
  onReplan: (section: [number, number]) => void;
  onRender: () => void;
  onBack: () => void;
  /** the plan is the one kept from your last visit */
  restored: boolean;
  onStartOver: () => void;
  onSavePlan: () => void;
  /** an error to show, or null */
  onOpenPlan: (f: File) => Promise<string | null>;
}) {
  const planFile = useRef<HTMLInputElement>(null);
  const [planNote, setPlanNote] = useState<string | null>(null);
  const studio = useStudio();
  const loading = useLoading();
  const [listen, setListen] = useState<Listening | null>(null);
  const [mixing, setMixing] = useState(false);
  const [listenError, setListenError] = useState<string | null>(null);
  const snapshot = JSON.stringify(toPlan(draft));
  // the preview: where you scrubbed to and the overlay picked, per scene ("intro" or its id)
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState<Record<string, number | null>>({});
  const boxes = useRef<Record<string, OverlayBox[]>>({});
  const [tab, setTab] = useState("sound");
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const included = draft.scenes.filter((s) => !s.d.skip).length;
  const secs = estimateSeconds(draft, info);
  const sceneIndex = draft.scenes.findIndex((s) => s.id === pane);
  const scene = sceneIndex >= 0 ? draft.scenes[sceneIndex] : null;
  const firstIn = draft.scenes.findIndex((s) => !s.d.skip);

  const setScene = (id: string, d: Dict) =>
    onDraft({ ...draft, scenes: draft.scenes.map((s) => (s.id === id ? { ...s, d: settle(s.d, d, info) } : s)) });
  const add = (kind: string) => {
    const item = newScene(kind, info, sectionOf(draft, info)[0]);
    const at = sceneIndex >= 0 ? sceneIndex + 1 : draft.scenes.length;
    onDraft({ ...draft, scenes: [...draft.scenes.slice(0, at), item, ...draft.scenes.slice(at)] });
    onPane(item.id);
    setAdding(false);
  };
  // Listen: the soundtrack, from the scene you're on
  const listenNow = async () => {
    stop();
    setMixing(true);
    setListenError(null);
    try {
      const ids = draft.scenes.filter((s) => !s.d.skip).map((s) => s.id);
      const r = await studio.soundtrack();
      if (listen) URL.revokeObjectURL(listen.url);
      const i = ids.indexOf(pane);
      setListen({ ...r, ids, snapshot, from: i >= 0 ? r.starts[i] ?? 0 : 0 });
    } catch (e) {
      setListenError(e instanceof Error ? e.message : String(e));
    } finally {
      setMixing(false);
    }
  };
  const closeListen = () => {
    if (listen) URL.revokeObjectURL(listen.url);
    setListen(null);
  };
  useEffect(() => () => stop(), []);

  // an overlay picked in its list or on the preview: the preview goes to a moment it's up, if it isn't
  const pick = (target: string, items: Dict[]) => (i: number | null) => {
    setPicked((p) => ({ ...p, [target]: i }));
    if (i === null) return;
    const b = boxes.current[target]?.find((x) => x.i === i);
    if (b && !b.on) setChosen((c) => ({ ...c, [target]: (typeof items[i]?.at === "number" ? (items[i].at as number) : 0) * (60 / info.tempo) + 0.4 }));
  };
  const handles = ((): Handles | undefined => {
    if (scene) {
      const items = overlayItems(scene.d, "overlays");
      return {
        items,
        picked: picked[scene.id] ?? null,
        onPick: pick(scene.id, items),
        onMove: (i, o) => setScene(scene.id, storeOverlays(scene.d, "overlays", items.map((x, k) => (k === i ? o : x)))),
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

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-hair px-5 py-4 sm:px-7">
        <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">{info.name}</h2>
        <span className="text-[14px] text-muted tabular-nums">
          {Math.round(info.tempo * 100) / 100} BPM · {included} {included === 1 ? "scene" : "scenes"} · about {clock(secs)}
        </span>
        <span className="flex-1" />
        {listenError && <span className="text-[13px] text-pink-deep">{listenError}</span>}
        <button className={light} onClick={onBack}>
          Choose another
        </button>
        <button className={light} onClick={listenNow} disabled={mixing || planning || included === 0} title="The soundtrack, from the scene you're on">
          {mixing ? (loading ? loadingNote(loading) : "Mixing…") : "Listen"}
        </button>
        <button
          className={dark}
          onClick={() => {
            stop();
            closeListen();
            onRender();
          }}
          disabled={planning || included === 0}
        >
          {planning ? "Planning…" : "Make the video"}
        </button>
      </header>
      {restored && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-hair bg-field/50 px-5 py-2.5 text-[13px] text-muted sm:px-7">
          Picked up where you left off.
          <button type="button" className="font-medium text-pink hover:text-pink-deep" onClick={onStartOver}>
            Start over
          </button>
        </div>
      )}
      {listen && (
        <ListenBar
          listen={listen}
          draft={draft}
          edited={listen.snapshot !== snapshot}
          onAgain={listenNow}
          onClose={closeListen}
          onScene={onPane}
        />
      )}

      <div className={`grid flex-1 lg:grid-cols-[260px_minmax(0,1fr)] ${pane === "song" ? "" : "xl:grid-cols-[260px_minmax(0,1fr)_300px]"}`}>
        <nav className="flex flex-col gap-1 border-b border-hair p-3 lg:col-start-1 lg:row-start-1 lg:border-r lg:border-b-0">
          <NavItem active={pane === "song"} onClick={() => onPane("song")} label="Part of the song" note={sectionNote(draft)} />
          <NavItem active={pane === "intro"} onClick={() => onPane("intro")} label="Intro" note={str(draft.intro, "intro_text") || "no hook"} />

          <div className="mt-4 mb-1 flex items-center justify-between px-3">
            <span className="text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">Scenes</span>
            <button type="button" className="text-[13px] font-medium text-pink hover:text-pink-deep" onClick={() => setAdding(!adding)}>
              {adding ? "Cancel" : "+ Add"}
            </button>
          </div>
          {adding && (
            <div className="mb-2 flex flex-wrap gap-1.5 px-2">
              {Object.entries(kindName).map(([k, label]) => (
                <button key={k} type="button" className="h-8 rounded-full bg-field px-3 text-[13px] font-medium text-ink hover:bg-black/[0.08]" onClick={() => add(k)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <ol
            className={planning ? "opacity-50" : ""}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
          >
            {draft.scenes.map((s, i) => {
              const on = !s.d.skip;
              const n = draft.scenes.slice(0, i + 1).filter((x) => !x.d.skip).length;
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
                  {over === i + 1 && dragging !== null && i === draft.scenes.length - 1 && (
                    <span className="absolute right-2 -bottom-px left-2 h-0.5 rounded-full bg-pink" />
                  )}
                  <div
                    className={`group flex h-11 cursor-pointer items-center gap-3 rounded-[12px] px-3 transition-colors ${
                      pane === s.id ? "bg-field" : "hover:bg-field/60"
                    }`}
                    onClick={() => onPane(s.id)}
                  >
                    <span className="w-4 shrink-0 text-right text-[11px] text-pink tabular-nums">{on ? n : ""}</span>
                    <span className={`min-w-0 flex-1 truncate text-[14px] ${on ? "text-ink" : "text-faint"}`}>{sceneTitle(s.d)}</span>
                    <button
                      type="button"
                      title={on ? "Leave it out" : "Put it back"}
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
            })}
          </ol>

          <div className="mt-4">
            <NavItem active={pane === "settings"} onClick={() => onPane("settings")} label="Settings" note="look, mascot, timing" />
          </div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 px-3">
            <button type="button" className="text-[13px] font-medium text-muted hover:text-ink" onClick={onSavePlan}>
              Save plan
            </button>
            <button type="button" className="text-[13px] font-medium text-muted hover:text-ink" onClick={() => planFile.current?.click()}>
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
          {planNote && <p className="px-3 pt-2 text-[12px] text-pink-deep">{planNote}</p>}
        </nav>

        <main className="min-w-0 p-5 sm:p-9 lg:col-start-2 lg:row-span-2 lg:row-start-1 xl:row-span-1">
          {pane === "song" ? (
            <SectionPane info={info} section={sectionOf(draft, info)} planning={planning} onReplan={onReplan} />
          ) : pane === "intro" ? (
            <IntroEditor
              intro={draft.intro}
              info={info}
              top={draft.top}
              onChange={(intro) => onDraft({ ...draft, intro })}
              extraTabs={[["overlays", "Overlays"]]}
              renderExtra={(t) =>
                t === "overlays" && (
                  <OverlaysSection
                    d={draft.intro}
                    dKey="intro_overlays"
                    hook
                    info={info}
                    picked={picked.intro ?? null}
                    onPick={pick("intro", overlayItems(draft.intro, "intro_overlays"))}
                    onChange={(intro) => onDraft({ ...draft, intro })}
                  />
                )
              }
            />
          ) : pane === "settings" ? (
            <SettingsEditor top={draft.top} info={info} onChange={(top) => onDraft({ ...draft, top })} />
          ) : scene ? (
            <SceneEditor
              key={scene.id}
              d={scene.d}
              n={scene.d.skip ? 0 : draft.scenes.slice(0, sceneIndex + 1).filter((x) => !x.d.skip).length}
              first={sceneIndex === firstIn}
              info={info}
              top={draft.top}
              tab={tab}
              onTab={setTab}
              onChange={(d) => setScene(scene.id, d)}
              extraTabs={[
                ["overlays", "Overlays"],
                ["reactions", "Reactions"],
              ]}
              renderExtra={(t) =>
                t === "overlays" ? (
                  <OverlaysSection
                    d={scene.d}
                    dKey="overlays"
                    hook={false}
                    info={info}
                    picked={picked[scene.id] ?? null}
                    onPick={pick(scene.id, overlayItems(scene.d, "overlays"))}
                    onChange={(d) => setScene(scene.id, d)}
                  />
                ) : t === "reactions" ? (
                  <ReactionsSection d={scene.d} info={info} onChange={(d) => setScene(scene.id, d)} />
                ) : null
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
          className={`border-t border-hair p-5 lg:col-start-1 lg:row-start-2 lg:border-t-0 lg:border-r lg:p-4 xl:col-start-3 xl:row-start-1 xl:border-r-0 xl:border-l ${pane === "song" ? "hidden" : ""}`}
        >
          <div className="mx-auto max-w-[300px] lg:sticky lg:top-24">
            <PreviewPane
              draft={draft}
              pane={pane}
              chosen={chosen}
              onChosen={setChosen}
              handles={handles}
              onShot={(target, b) => {
                boxes.current[target] = b;
              }}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}

function NavItem({ active, onClick, label, note }: { active: boolean; onClick: () => void; label: string; note?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-11 w-full flex-col items-start justify-center rounded-[12px] px-3 py-1.5 text-left transition-colors ${
        active ? "bg-field" : "hover:bg-field/60"
      }`}
    >
      <span className="text-[14px] font-semibold text-ink">{label}</span>
      {note && <span className="w-full truncate text-[12px] text-muted">{note}</span>}
    </button>
  );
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
