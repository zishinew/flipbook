"use client";

import { friendly } from "@/lib/friendly";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Editor, type Pane } from "@/components/editor/Editor";
import { LoadingContext, StudioContext, type Studio } from "@/components/editor/studio";
import { dark, Spinner } from "@/components/editor/ui";
import { fromPlan, toPlan, videoType, withTemplate, type Draft } from "@/lib/plan";
import { SectionPane } from "@/components/editor/SectionPane";
import * as kept from "@/lib/store";
import {
  Session,
  findProject,
  fromDrop,
  fromFileList,
  fromZip,
  mascotFile,
  unsupported,
  type Dict,
  type Info,
  type Plan,
  type Progress,
  type Project,
  type ProjectFile,
} from "@/lib/web-render";

type Editing = { project: Project; info: Info; draft: Draft; pane: Pane; planning: boolean; restored?: boolean };

/** a plan kept in this browser, with what it was made for */
type Kept = { plan: Plan; channels: number; tracks: number; at: number };

type State =
  | { kind: "idle" }
  | { kind: "opening"; project: Project; progress: Progress }
  /** a new project: the kind of video and the part of the song are picked, then it's planned */
  | { kind: "setup"; project: Project; info: Info; plan: Plan; type: string; planning: boolean }
  | ({ kind: "editing" } & Editing)
  | { kind: "error"; message: string };

/** the video being made, beside the editor (as the Mac app's bar at the bottom); `plan` is what it's made of */
type Job =
  | { kind: "making"; progress: Progress; plan: string }
  | { kind: "done"; url: string; size: number; seconds: number; plan: string }
  | { kind: "failed"; message: string };

const STAGE: Record<Progress["stage"], string> = {
  loading: "Getting ready",
  reading: "Reading your project",
  decoding: "Listening to your beat",
  building: "Setting up the scenes",
  drawing: "Making your video",
  joining: "Almost done",
  done: "Done",
};

export function WebApp() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [blocked, setBlocked] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const session = useRef<Session | null>(null);
  const suggested = useRef<Plan | null>(null);
  const planned = useRef(0);
  const folder = useRef<HTMLInputElement>(null);
  const zip = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState<Progress | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const jobId = useRef(0);
  const [watching, setWatching] = useState(false);
  // the plan being edited, for the preview's calls (they're made from callbacks, after renders)
  const draftNow = useRef<Draft | null>(null);
  useEffect(() => {
    draftNow.current = state.kind === "editing" ? state.draft : state.kind === "setup" ? fromPlan(state.plan) : null;
  });
  // Undo and Redo: the plan before each edit (a slider dragged or a burst of typing counts once)
  const hist = useRef<{ undo: Draft[]; redo: Draft[]; at: number }>({ undo: [], redo: [], at: 0 });
  const [steps, setSteps] = useState({ undo: 0, redo: 0 });
  const counted = () => setSteps({ undo: hist.current.undo.length, redo: hist.current.redo.length });
  function remember(burst = false) {
    const cur = draftNow.current;
    if (!cur) return;
    const h = hist.current;
    const t = performance.now();
    if (!burst || t - h.at > 900) {
      h.undo.push(cur);
      if (h.undo.length > 200) h.undo.shift();
    }
    h.at = burst ? t : 0;
    h.redo = [];
    counted();
  }
  function changeDraft(draft: Draft) {
    if (draft !== draftNow.current) remember(true);
    edit((e) => ({ ...e, draft }));
  }
  function undoRedo(back: boolean) {
    const h = hist.current;
    const cur = draftNow.current;
    const to = (back ? h.undo : h.redo).pop();
    if (!to || !cur) return;
    (back ? h.redo : h.undo).push(cur);
    h.at = 0;
    counted();
    (document.activeElement as HTMLElement | null)?.blur?.();
    edit((e) => ({ ...e, draft: to, pane: ["intro", "settings", "song"].includes(e.pane) || to.scenes.some((s) => s.id === e.pane) ? e.pane : "intro" }));
  }
  const stepNow = useRef(undoRedo);
  useEffect(() => {
    stepNow.current = undoRedo;
  });
  // ⌘Z / Ctrl+Z, and ⇧⌘Z / Ctrl+Y (in a text box too: the plan's own undo knows the typing)
  const editing = state.kind === "editing";
  useEffect(() => {
    if (!editing) return;
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      e.preventDefault();
      stepNow.current(k === "z" && !e.shiftKey);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [editing]);

  // the plan is kept in this browser as you edit it, for your next visit
  const editingDraft = state.kind === "editing" ? state.draft : null;
  const editingName = state.kind === "editing" ? state.project.name : null;
  const editingInfo = state.kind === "editing" ? state.info : null;
  useEffect(() => {
    if (!editingDraft || !editingName || !editingInfo) return;
    const t = setTimeout(() => {
      const k: Kept = { plan: toPlan(editingDraft), channels: editingInfo.channels.length, tracks: editingInfo.tracks.length, at: Date.now() };
      void kept.put(`plan:${editingName}`, k);
    }, 600);
    return () => clearTimeout(t);
  }, [editingDraft, editingName, editingInfo]);

  // back to the plan Flipbook suggests, forgetting the kept one and the files added to it
  async function startOver() {
    if (state.kind !== "editing" || !suggested.current) return;
    await kept.del(`plan:${state.project.name}`);
    await session.current?.forgetUploads();
    const draft = fromPlan(suggested.current);
    remember();
    edit((e) => ({ ...e, draft, pane: "intro", restored: false }));
  }

  // a plan as a file: to keep, or to open again (a Mac app plan too: its own files are left out)
  function savePlan() {
    if (state.kind !== "editing") return;
    const blob = new Blob([JSON.stringify(toPlan(state.draft), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${state.project.name}.flipbook.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function openPlan(file: File): Promise<string | null> {
    if (state.kind !== "editing") return null;
    try {
      const raw = JSON.parse(await file.text());
      if (!raw || !Array.isArray(raw.scenes)) return "That isn't a Flipbook plan.";
      const { plan, dropped } = adopt(raw as Plan, state.project.flp, state.info);
      remember();
      edit((e) => ({ ...e, draft: fromPlan(plan), pane: "intro", restored: false }));
      return dropped ? `Opened. ${dropped} of its files ${dropped === 1 ? "isn't" : "aren't"} here: add ${dropped === 1 ? "it" : "them"} again.` : null;
    } catch {
      return "That isn't a Flipbook plan.";
    }
  }

  useEffect(() => {
    const id = window.setTimeout(() => setBlocked(unsupported()), 0);
    return () => {
      window.clearTimeout(id);
      session.current?.stop();
    };
  }, []);

  // a dev-only door for automated checks (a native folder picker can't be driven)
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const w = window as unknown as {
      flipbookOpen?: (f: ProjectFile[]) => void;
      flipbookState?: () => State;
      flipbookJob?: () => Job | null;
      flipbookSession?: () => Session | null;
    };
    w.flipbookOpen = (f) => void open(f);
    w.flipbookState = () => state;
    w.flipbookJob = () => job;
    w.flipbookSession = () => session.current;
  });

  const open = useCallback(async (files: ProjectFile[]) => {
    session.current?.stop();
    const project = findProject(files);
    if (!project) {
      setState({ kind: "error", message: "No .flp in there. Pick the folder your project is saved in." });
      return;
    }
    const s = new Session(project);
    session.current = s;
    hist.current = { undo: [], redo: [], at: 0 };   // a new project: nothing to undo
    setSteps({ undo: 0, redo: 0 });
    setState({ kind: "opening", project, progress: { stage: "loading" } });
    try {
      const template = await kept.get<Dict>("template");
      const kind = typeof template?.type === "string" ? template.type : undefined;
      const opened = await s.open((progress) => setState({ kind: "opening", project, progress }), kind);
      const info = opened.info;
      const plan = withTemplate(opened.plan, template);   // with your defaults
      suggested.current = plan;
      // the plan from your last visit, if it was made for this project
      const k = await kept.get<Kept>(`plan:${project.name}`);
      if (k && k.channels === info.channels.length && k.tracks === info.tracks.length) {
        await s.restoreUploads();
        if (session.current === s)
          setState({ kind: "editing", project, info, draft: fromPlan({ ...k.plan, project: plan.project }), pane: "intro", planning: false, restored: true });
      } else if (session.current === s) setState({ kind: "setup", project, info, plan, type: videoType(plan.type), planning: false });
    } catch (e) {
      if (session.current === s) fail(e);
    }
  }, []);

  // set up: the kind of video and the bars picked, planned (again, unless they're what it was planned as)
  async function begin(sec: [number, number]) {
    if (state.kind !== "setup") return;
    const s = session.current!;
    const { project, info, type } = state;
    const was = Array.isArray(state.plan.section) ? (state.plan.section as number[]) : info.suggested_section;
    setState({ ...state, planning: true });
    try {
      let plan = state.plan;
      if (sec[0] !== was[0] || sec[1] !== was[1] || type !== videoType(plan.type)) {
        plan = withTemplate(await s.replan(sec, type), (await kept.get<Dict>("template")) ?? undefined);
        if (session.current !== s) return;
      }
      plan = { ...plan, type } as Plan;
      suggested.current = plan;
      setState({ kind: "editing", project, info, draft: fromPlan(plan), pane: "intro", planning: false });
    } catch (e) {
      if (session.current === s) fail(e);
    }
  }

  function fail(e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "stopped") return;
    console.error(e);
    setState({ kind: "error", message: friendly(e) });
  }

  const edit = (f: (e: Editing) => Editing) => setState((st) => (st.kind === "editing" ? { ...st, ...f(st) } : st));

  // a new section or kind of video plans the scenes again (in the worker); the intro and settings stay,
  // and a new section keeps the scenes as you made them
  async function replan(sec: [number, number] | null, type?: string) {
    if (state.kind !== "editing") return;
    const s = session.current!;
    const id = ++planned.current;
    const top = state.draft.top;
    const kind = type ?? (typeof top.type === "string" ? top.type : "tutorial");
    const at = sec ?? (Array.isArray(top.section) ? (top.section as [number, number]) : state.info.suggested_section);
    edit((e) => ({ ...e, planning: true }));
    try {
      const was = Array.isArray(top.section) ? (top.section as [number, number]) : state.info.suggested_section;
      const plan = await s.replan(at, kind, sec ? { section: was, scenes: state.draft.scenes.map((x) => x.d) } : undefined);
      if (planned.current !== id || session.current !== s) return;
      const fresh = fromPlan(plan);
      remember();
      edit((e) => ({
        ...e,
        planning: false,
        draft: { top: { ...e.draft.top, section: fresh.top.section, type: kind }, intro: e.draft.intro, scenes: fresh.scenes },
      }));
    } catch (e) {
      if (session.current === s) fail(e);
    }
  }

  // Make my video: made by workers of its own, so you keep editing (and previewing) while it's made
  async function render() {
    if (state.kind !== "editing" || state.planning || job?.kind === "making") return;
    const s = session.current!;
    const plan = toPlan(state.draft);
    const key = JSON.stringify(plan);
    const me = ++jobId.current;
    const t = performance.now();
    if (job?.kind === "done") URL.revokeObjectURL(job.url);
    setWatching(false);
    setJob({ kind: "making", progress: { stage: "decoding" }, plan: key });
    const mine = () => jobId.current === me && session.current === s;
    try {
      const blob = await s.render(plan, (progress) => mine() && setJob((j) => (j?.kind === "making" ? { ...j, progress } : j)));
      if (mine()) setJob({ kind: "done", url: URL.createObjectURL(blob), size: blob.size, seconds: (performance.now() - t) / 1000, plan: key });
    } catch (e) {
      if (!mine()) return;
      if ((e instanceof Error ? e.message : String(e)) === "stopped") setJob(null);
      else setJob({ kind: "failed", message: friendly(e, "Something went wrong making it. Try again.") });
    }
  }

  function stopRender() {
    jobId.current++;
    session.current?.cancelRender();
    setJob(null);
  }

  function closeJob() {
    if (job?.kind === "done") URL.revokeObjectURL(job.url);
    setWatching(false);
    setJob(null);
  }

  // leaving the page while it's being made loses it: the browser asks first
  const making = job?.kind === "making";
  useEffect(() => {
    if (!making) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [making]);

  function reset() {
    session.current?.stop();
    session.current = null;
    jobId.current++;
    closeJob();
    setState({ kind: "idle" });
  }

  const studio = useMemo<Studio>(() => {
    const plan = () => {
      if (!draftNow.current || !session.current) throw new Error("stopped");
      return toPlan(draftNow.current);
    };
    return {
      upload: (name, file) => session.current!.upload(name, file),
      url: (path) => session.current!.url(path),
      still: (req) => session.current!.still(plan(), req, setLoading),
      soundtrack: () => session.current!.soundtrack(plan(), setLoading),
      sound: (channel, bar) => session.current!.sound(plan(), channel, bar, setLoading),
      voice: () => session.current!.voice(plan()),
      voiceSpectrum: () => session.current!.voiceSpectrum(plan()),
      uploadOverlay: (name, file) => session.current!.uploadOverlay(name, file),
      thumb: (path) => session.current!.thumb(path),
      mascot: async () => {
        const m = await mascotFile();
        return m ? { name: m.name, url: URL.createObjectURL(new Blob([m.data])) } : null;
      },
      setMascot: (file) => session.current!.setMascot(file),
      section: (a, b) => session.current!.section(plan(), a, b, setLoading),
      clip: (p, seconds, onProgress, onLive) => session.current!.clip(p, seconds, onProgress, onLive),
      cancelClip: () => session.current?.cancelClip(),
    };
  }, []);

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setOver(false);
    if (state.kind !== "idle" && state.kind !== "error") return;
    void open(await fromDrop(e.dataTransfer));
  }

  // a project open (being edited, made or done): the page is the app, no hero above it
  const wide = state.kind === "editing" || state.kind === "setup";
  // with a project open the editor is the page: it fills the window under the bar, each column
  // scrolling on its own, so the preview and Make my video never scroll away
  return (
    <main className={wide ? "px-3 pt-[76px] pb-3 sm:px-4 xl:h-dvh" : "px-5 pt-28 pb-24 sm:px-8 sm:pt-36"}>
    <div className={`mx-auto ${wide ? "flex max-w-[1680px] flex-col xl:h-full" : "max-w-[1080px]"}`}>
      {!wide && (
        <>
          <h1 className="text-[36px] leading-[1.06] font-semibold tracking-[-0.025em] text-balance text-ink sm:text-[56px]">
            Make the video.{" "}
            <span className="text-soft sm:block">Right here in your browser.</span>
          </h1>
          <Steps at={1} />
        </>
      )}

      <div
        className={wide ? "rounded-[24px] bg-field p-2 xl:min-h-0 xl:flex-1" : "mt-10 rounded-[28px] bg-field p-2.5 sm:rounded-[36px] sm:p-3"}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <div
          className={`relative flex min-h-[440px] flex-col overflow-clip bg-white transition-shadow ${
            wide ? "rounded-[18px] xl:h-full" : "rounded-[20px] sm:rounded-[28px]"
          } ${over ? "shadow-[inset_0_0_0_2px_var(--color-pink)]" : ""}`}
        >
          {blocked ? (
            <Center>
              <Title>Open this page in Chrome or Edge.</Title>
              <Note>On a computer: Windows or Mac.</Note>
            </Center>
          ) : state.kind === "idle" ? (
            <Center>
              <FolderIcon />
              <Title>Drop your FL&nbsp;Studio project here</Title>
              <Note>The folder your .flp is saved in. It stays on your computer.</Note>
              <button className={`${dark} mt-7 h-14 px-8 text-[17px]`} onClick={() => folder.current?.click()}>
                Choose project folder
              </button>
              <button className="mt-4 text-[14px] font-medium text-muted hover:text-ink" onClick={() => zip.current?.click()}>
                Or open a .zip from FL Studio
              </button>
            </Center>
          ) : state.kind === "opening" ? (
            <Center>
              <Spinner className="mb-6 size-7" />
              <Title>{STAGE[state.progress.stage]}</Title>
              <Note>
                {state.progress.stage === "loading" ? "The first time takes a moment." : `${state.project.name}.flp`}
              </Note>
            </Center>
          ) : state.kind === "setup" ? (
            <StudioContext.Provider value={studio}>
              <LoadingContext.Provider value={loading}>
                <div data-lenis-prevent className="pane-scroll min-h-0 flex-1 overflow-y-auto p-5 sm:p-9">
                  <SectionPane
                    info={state.info}
                    section={Array.isArray(state.plan.section) ? (state.plan.section as [number, number]) : state.info.suggested_section}
                    planning={state.planning}
                    onReplan={(w) => void begin(w)}
                    setup={{
                      name: state.project.name,
                      kind: state.type,
                      onKind: (type) => setState((st) => (st.kind === "setup" ? { ...st, type } : st)),
                      onCancel: reset,
                    }}
                  />
                </div>
              </LoadingContext.Provider>
            </StudioContext.Provider>
          ) : state.kind === "editing" ? (
            <StudioContext.Provider value={studio}>
              <LoadingContext.Provider value={loading}>
                <Editor
                  info={state.info}
                  draft={state.draft}
                  onDraft={changeDraft}
                  undo={{ can: [steps.undo > 0, steps.redo > 0], go: (back) => undoRedo(back) }}
                  pane={state.pane}
                  onPane={(pane) => edit((e) => ({ ...e, pane }))}
                  planning={state.planning}
                  onReplan={replan}
                  onRender={render}
                  making={making}
                  bar={
                    job && (
                      <JobBar
                        job={job}
                        name={state.info.name}
                        edited={job.kind !== "failed" && job.plan !== JSON.stringify(toPlan(state.draft))}
                        onStop={stopRender}
                        onPlay={() => setWatching(true)}
                        onAgain={render}
                        onClose={closeJob}
                      />
                    )
                  }
                  onNew={reset}
                  restored={!!state.restored}
                  onStartOver={startOver}
                  onSavePlan={savePlan}
                  onOpenPlan={openPlan}
                />
              </LoadingContext.Provider>
            </StudioContext.Provider>
          ) : (
            <Center>
              <Title>That didn&apos;t work</Title>
              <Note>{state.message}</Note>
              <button className={`${dark} mt-7`} onClick={reset}>
                Try again
              </button>
            </Center>
          )}
        </div>
      </div>

      {watching && job?.kind === "done" && state.kind === "editing" && (
        <Watch url={job.url} name={state.info.name} size={job.size} onClose={() => setWatching(false)} />
      )}

      <input
        ref={folder}
        type="file"
        className="hidden"
        webkitdirectory=""
        multiple
        onChange={(e) => {
          if (e.target.files?.length) void open(fromFileList(e.target.files));
          e.target.value = "";
        }}
      />
      <input
        ref={zip}
        type="file"
        accept=".zip,.flp"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void open(/\.zip$/i.test(f.name) ? await fromZip(f) : fromFileList([f]));
        }}
      />
    </div>
    </main>
  );
}

/** the video being made, under the editor: how far it's got and Stop; then Play and Download */
function JobBar({
  job,
  name,
  edited,
  onStop,
  onPlay,
  onAgain,
  onClose,
}: {
  job: Job;
  name: string;
  edited: boolean;
  onStop: () => void;
  onPlay: () => void;
  onAgain: () => void;
  onClose: () => void;
}) {
  const close = (
    <button
      type="button"
      className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-black/[0.06] hover:text-ink"
      onClick={onClose}
      title="Dismiss"
      aria-label="Dismiss"
    >
      <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </button>
  );
  if (job.kind === "making") {
    const p = job.progress;
    const drawing = p.stage === "drawing" && p.total;
    const frac = drawing ? (p.done ?? 0) / p.total! : p.stage === "joining" || p.stage === "done" ? 1 : null;
    return (
      <Bar>
        <div className="h-1.5 w-[clamp(120px,18vw,220px)] shrink-0 overflow-hidden rounded-full bg-black/[0.07]">
          <div
            className={`h-full rounded-full bg-pink transition-[width] duration-300 ${frac === null ? "w-1/4 animate-pulse" : ""}`}
            style={frac === null ? undefined : { width: `${Math.max(2, frac * 100)}%` }}
          />
        </div>
        <span className="text-[14px] font-semibold text-ink">Making your video</span>
        <span className="truncate text-[13px] text-muted tabular-nums">
          {drawing ? `${Math.floor(frac! * 100)}%` : p.stage === "decoding" && p.total ? `${STAGE.decoding} · ${p.done} of ${p.total} sounds` : STAGE[p.stage]}
        </span>
        <span className="flex-1" />
        {drawing && p.eta !== undefined && (p.done ?? 0) > 30 && <span className="hidden text-[13px] text-muted tabular-nums sm:inline">{eta(p.eta)}</span>}
        <span className="hidden text-[13px] text-faint lg:inline">Keep this tab open. You can keep editing.</span>
        <button type="button" className={barLight} onClick={onStop}>
          Stop
        </button>
      </Bar>
    );
  }
  if (job.kind === "failed") {
    return (
      <Bar>
        <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-pink-deep" fill="currentColor">
          <path d="M8 1.5 15 14H1Z" />
          <path d="M8 6v3.5M8 11.6v.1" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span className="text-[14px] font-semibold text-ink">Your video didn&apos;t finish</span>
        <span className="truncate text-[13px] text-muted">{job.message}</span>
        <span className="flex-1" />
        <button type="button" className={barLight} onClick={onAgain}>
          Try again
        </button>
        {close}
      </Bar>
    );
  }
  return (
    <Bar>
      <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-pink" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 8.5 6.5 12 13 4.5" />
      </svg>
      <span className="text-[14px] font-semibold text-ink">Video ready</span>
      <span className="truncate text-[13px] text-muted tabular-nums">
        {(job.size / 1e6).toFixed(0)} MB · made in {eta(job.seconds, true)}
        {edited && " · before your last edits"}
      </span>
      <span className="flex-1" />
      {edited && (
        <button type="button" className="hidden text-[14px] font-medium text-muted hover:text-ink sm:inline" onClick={onAgain}>
          Make it again
        </button>
      )}
      <button type="button" className={barDark} onClick={onPlay}>
        <svg viewBox="0 0 12 12" className="size-3" fill="currentColor">
          <path d="M3 1.8v8.4a.6.6 0 0 0 .9.5l7-4.2a.6.6 0 0 0 0-1L3.9 1.3a.6.6 0 0 0-.9.5z" />
        </svg>
        Play
      </button>
      <a className={barLight} href={job.url} download={`${name} tutorial.mp4`}>
        Download
      </a>
      {close}
    </Bar>
  );
}

const barButton = "inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[14px] font-semibold transition-colors";
const barDark = `${barButton} bg-ink text-white hover:bg-[#333]`;
const barLight = `${barButton} bg-black/[0.06] text-ink hover:bg-black/[0.1]`;

function Bar({ children }: { children: React.ReactNode }) {
  return <div className="sticky bottom-0 z-10 flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-t border-hair bg-white px-5 py-2.5 sm:px-7">{children}</div>;
}

/** the finished video, over the editor, to watch before downloading it */
function Watch({ url, name, size, onClose }: { url: string; name: string; size: number; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/55 p-6 backdrop-blur-[2px]" onClick={onClose} role="dialog" aria-label="Your video">
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-end sm:gap-8" onClick={(e) => e.stopPropagation()}>
        <video src={url} controls autoPlay playsInline className="aspect-[9/16] h-[min(80vh,720px)] rounded-[18px] bg-black object-contain shadow-2xl" />
        <div className="flex flex-col items-center gap-3 sm:items-start">
          <p className="text-[19px] font-semibold text-white">Your video is ready</p>
          <p className="text-[14px] text-white/70">Vertical, ready to post. {(size / 1e6).toFixed(0)}&nbsp;MB.</p>
          <a className={"mt-2 inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 text-[16px] font-semibold text-ink transition-colors hover:bg-white/90"} href={url} download={`${name} tutorial.mp4`}>
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 2v9M4 7l4 4 4-4M3 14h10" />
            </svg>
            Download video
          </a>
          <button type="button" className="text-[14px] font-medium text-white/70 hover:text-white" onClick={onClose}>
            Back to editing
          </button>
        </div>
      </div>
    </div>
  );
}

function eta(s: number, past = false) {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  const t = m ? `${m} min${r ? ` ${r} s` : ""}` : `${Math.max(1, r)} s`;
  return past ? t : `about ${t} left`;
}

/** where you are: 1 drop it in, 2 check it, 3 make and download it */
function Steps({ at }: { at: number }) {
  const steps = ["Drop your project", "Check it", "Get your video"];
  return (
    <ol className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px] sm:text-[17px]">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-3">
          {i > 0 && <span className="h-px w-5 bg-black/15 sm:w-8" />}
          <span className={`flex items-center gap-2 ${i + 1 === at ? "font-semibold text-ink" : i + 1 < at ? "text-muted" : "text-soft"}`}>
            <span
              className={`grid size-6 place-items-center rounded-full text-[12px] font-semibold tabular-nums ${
                i + 1 === at ? "bg-pink text-white" : i + 1 < at ? "bg-ink text-white" : "bg-field text-soft"
              }`}
            >
              {i + 1 < at ? "✓" : i + 1}
            </span>
            {s}
          </span>
        </li>
      ))}
    </ol>
  );
}

const Center = ({ children }: { children: React.ReactNode }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">{children}</div>
);
const Title = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-[24px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink sm:text-[28px]">{children}</h2>
);
const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-3 max-w-[440px] text-[15px] leading-[1.5] text-muted">{children}</p>
);

function FolderIcon() {
  return (
    <svg viewBox="0 0 48 48" className="mb-6 size-12 text-ink" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
      <path d="M6 14a4 4 0 0 1 4-4h9l4 5h15a4 4 0 0 1 4 4v15a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" />
      <path d="M24 21v10m-5-5 5 5 5-5" strokeLinecap="round" />
    </svg>
  );
}

/** a plan from a file, made to fit this project: its project is this one, its voice lines the ones
 *  here (by name), and its files that aren't here (a Mac app plan's own files) left out */
function adopt(raw: Plan, flp: string, info: Info): { plan: Plan; dropped: number } {
  type D = Record<string, unknown>;
  let dropped = 0;
  const here = (p: unknown) => typeof p === "string" && (p.startsWith("/uploads/") || p.startsWith("/work/") || p.startsWith("/flipbook/"));
  const isFile = (p: string) => p.includes("/");
  /** keep the ones whose file is here (or that aren't files), counting the rest */
  const keepHere = <T,>(list: T[], src: (x: T) => string) =>
    list.filter((x) => {
      const p = src(x);
      if (!isFile(p) || here(p)) return true;
      dropped++;
      return false;
    });
  const fix = (d: D) => {
    const o: D = { ...d };
    if (typeof o.intro_voice === "string" && !here(o.intro_voice)) {
      const name = o.intro_voice.split("/").pop();
      const v = info.voices.find((x) => x.path.split("/").pop() === name)?.path;
      if (v) o.intro_voice = v;
      else {
        delete o.intro_voice;
        dropped++;
      }
    }
    if (typeof o.hook_font === "string" && isFile(o.hook_font) && !here(o.hook_font)) {
      delete o.hook_font;
      dropped++;
    }
    if (Array.isArray(o.hook_images)) {
      const keep = keepHere(o.hook_images as D[], (i) => String(i.path ?? ""));
      if (keep.length) o.hook_images = keep;
      else delete o.hook_images;
    }
    for (const k of ["overlays", "intro_overlays"]) {
      if (!Array.isArray(o[k])) continue;
      const keep = keepHere(o[k] as (string | D)[], (x) => (typeof x === "string" ? x : String(x.src ?? "")));
      if (keep.length) o[k] = keep;
      else delete o[k];
    }
    if (Array.isArray(o.reactions)) {
      o.reactions = (o.reactions as (string | D)[]).map((r) => {
        if (typeof r === "string") return r;
        const x: D = { ...r };
        for (const k of ["image", "sound"]) {
          if (typeof x[k] === "string" && !here(x[k])) {
            delete x[k];
            dropped++;
          }
        }
        return x;
      });
    }
    return o;
  };
  const top: D = { ...raw };
  delete top.stems; // a folder on the Mac
  return { plan: { ...top, project: flp, scenes: raw.scenes.map((sc) => fix(sc)) } as Plan, dropped };
}
