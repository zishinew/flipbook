"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Editor, type Pane } from "@/components/editor/Editor";
import { LoadingContext, StudioContext, type Studio } from "@/components/editor/studio";
import { dark, light, Spinner } from "@/components/editor/ui";
import { fromPlan, toPlan, type Draft } from "@/lib/plan";
import {
  Session,
  findProject,
  fromDrop,
  fromFileList,
  fromZip,
  unsupported,
  type Info,
  type Progress,
  type Project,
  type ProjectFile,
} from "@/lib/web-render";

type Editing = { project: Project; info: Info; draft: Draft; pane: Pane; planning: boolean };

type State =
  | { kind: "idle" }
  | { kind: "opening"; project: Project; progress: Progress }
  | ({ kind: "editing" } & Editing)
  | { kind: "rendering"; back: Editing; progress: Progress }
  | { kind: "done"; back: Editing; url: string; size: number; seconds: number }
  | { kind: "error"; message: string };

const STAGE: Record<Progress["stage"], string> = {
  loading: "Loading Flipbook",
  reading: "Reading your project",
  decoding: "Reading the audio",
  building: "Building the scenes",
  drawing: "Drawing the video",
  joining: "Finishing up",
  done: "Done",
};

export function WebApp() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [blocked, setBlocked] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const session = useRef<Session | null>(null);
  const planned = useRef(0);
  const folder = useRef<HTMLInputElement>(null);
  const zip = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState<Progress | null>(null);
  // the plan being edited, for the preview's calls (they're made from callbacks, after renders)
  const draftNow = useRef<Draft | null>(null);
  useEffect(() => {
    draftNow.current = state.kind === "editing" ? state.draft : null;
  });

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
    const w = window as unknown as { flipbookOpen?: (f: ProjectFile[]) => void; flipbookState?: () => State };
    w.flipbookOpen = (f) => void open(f);
    w.flipbookState = () => state;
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
    setState({ kind: "opening", project, progress: { stage: "loading" } });
    try {
      const { info, plan } = await s.open((progress) => setState({ kind: "opening", project, progress }));
      if (session.current === s) setState({ kind: "editing", project, info, draft: fromPlan(plan), pane: "song", planning: false });
    } catch (e) {
      if (session.current === s) fail(e);
    }
  }, []);

  function fail(e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "stopped") return;
    console.error(e);
    setState({ kind: "error", message: friendly(msg) });
  }

  const edit = (f: (e: Editing) => Editing) => setState((st) => (st.kind === "editing" ? { ...st, ...f(st) } : st));

  // a new section plans the scenes again (in the worker); the intro and settings stay
  async function replan(sec: [number, number]) {
    if (state.kind !== "editing") return;
    const s = session.current!;
    const id = ++planned.current;
    edit((e) => ({ ...e, planning: true }));
    try {
      const plan = await s.replan(sec);
      if (planned.current !== id || session.current !== s) return;
      const fresh = fromPlan(plan);
      edit((e) => ({
        ...e,
        planning: false,
        draft: { top: { ...e.draft.top, section: fresh.top.section }, intro: e.draft.intro, scenes: fresh.scenes },
      }));
    } catch (e) {
      if (session.current === s) fail(e);
    }
  }

  async function render() {
    if (state.kind !== "editing" || state.planning) return;
    const back: Editing = { project: state.project, info: state.info, draft: state.draft, pane: state.pane, planning: false };
    const s = session.current!;
    const t = performance.now();
    setState({ kind: "rendering", back, progress: { stage: "decoding" } });
    try {
      const blob = await s.render(toPlan(back.draft), (progress) => setState({ kind: "rendering", back, progress }));
      setState({ kind: "done", back, url: URL.createObjectURL(blob), size: blob.size, seconds: (performance.now() - t) / 1000 });
    } catch (e) {
      fail(e);
    }
  }

  function backToEditing() {
    if (state.kind !== "done") return;
    URL.revokeObjectURL(state.url);
    setState({ kind: "editing", ...state.back });
  }

  function reset() {
    session.current?.stop();
    session.current = null;
    if (state.kind === "done") URL.revokeObjectURL(state.url);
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
    };
  }, []);

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setOver(false);
    if (state.kind !== "idle" && state.kind !== "error") return;
    void open(await fromDrop(e.dataTransfer));
  }

  const wide = state.kind === "editing";
  return (
    <div className={`mx-auto ${wide ? "max-w-[1480px]" : "max-w-[1080px]"}`}>
      <h1 className="text-[36px] leading-[1.06] font-semibold tracking-[-0.025em] text-balance text-ink sm:text-[56px]">
        Make the video.{" "}
        <span className="text-soft sm:block">Right here in your browser.</span>
      </h1>
      <p className="mt-5 max-w-[560px] text-[17px] leading-[1.5] text-muted sm:text-[19px]">
        Drop your FL&nbsp;Studio project folder. Nothing gets uploaded.
      </p>

      <div
        className="mt-10 rounded-[28px] bg-field p-2.5 sm:rounded-[36px] sm:p-3"
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <div
          className={`relative flex min-h-[440px] flex-col overflow-clip rounded-[20px] bg-white transition-shadow sm:rounded-[28px] ${
            over ? "shadow-[inset_0_0_0_2px_var(--color-pink)]" : ""
          }`}
        >
          {blocked ? (
            <Center>
              <Title>Open this page in Chrome or Edge.</Title>
              <Note>On a computer: Windows or Mac.</Note>
            </Center>
          ) : state.kind === "idle" ? (
            <Center>
              <FolderIcon />
              <Title>Drop your project folder</Title>
              <Note>Or FL&apos;s &ldquo;Export project data files&rdquo; zip.</Note>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <button className={dark} onClick={() => folder.current?.click()}>
                  Choose folder
                </button>
                <button className={light} onClick={() => zip.current?.click()}>
                  Choose .zip
                </button>
              </div>
            </Center>
          ) : state.kind === "opening" ? (
            <Center>
              <Spinner className="mb-6 size-7" />
              <Title>{STAGE[state.progress.stage]}</Title>
              <Note>
                {state.progress.stage === "loading" ? "The first time takes a moment." : `${state.project.name}.flp`}
              </Note>
            </Center>
          ) : state.kind === "editing" ? (
            <StudioContext.Provider value={studio}>
              <LoadingContext.Provider value={loading}>
                <Editor
                  info={state.info}
                  draft={state.draft}
                  onDraft={(draft) => edit((e) => ({ ...e, draft }))}
                  pane={state.pane}
                  onPane={(pane) => edit((e) => ({ ...e, pane }))}
                  planning={state.planning}
                  onReplan={replan}
                  onRender={render}
                  onBack={reset}
                />
              </LoadingContext.Provider>
            </StudioContext.Provider>
          ) : state.kind === "rendering" ? (
            <Rendering name={state.back.info.name} progress={state.progress} onStop={reset} />
          ) : state.kind === "done" ? (
            <Done state={state} onEdit={backToEditing} onAgain={reset} />
          ) : (
            <Center>
              <Title>That didn&apos;t work.</Title>
              <Note>{state.message}</Note>
              <button className={`${dark} mt-7`} onClick={reset}>
                Try again
              </button>
            </Center>
          )}
        </div>
      </div>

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
  );
}

function Rendering({ name, progress, onStop }: { name: string; progress: Progress; onStop: () => void }) {
  const drawing = progress.stage === "drawing" && progress.total;
  const frac = drawing ? (progress.done ?? 0) / progress.total! : progress.stage === "joining" ? 1 : null;
  return (
    <Center>
      <Title>{STAGE[progress.stage]}</Title>
      <div className="mt-6 h-1.5 w-full max-w-[420px] overflow-hidden rounded-full bg-black/[0.07]">
        <div
          className={`h-full rounded-full bg-ink transition-[width] duration-300 ${frac === null ? "w-1/4 animate-pulse" : ""}`}
          style={frac === null ? undefined : { width: `${Math.max(2, frac * 100)}%` }}
        />
      </div>
      <Note>
        {drawing
          ? `${(progress.done ?? 0).toLocaleString()} of ${progress.total!.toLocaleString()} frames${
              progress.eta !== undefined && (progress.done ?? 0) > 30 ? ` · ${eta(progress.eta)}` : ""
            }`
          : progress.stage === "decoding" && progress.total
            ? `${progress.done} of ${progress.total} files`
            : name}
      </Note>
      <button className={`${light} mt-7`} onClick={onStop}>
        Stop
      </button>
    </Center>
  );
}

function Done({ state, onEdit, onAgain }: { state: Extract<State, { kind: "done" }>; onEdit: () => void; onAgain: () => void }) {
  const name = state.back.info.name;
  return (
    <div className="flex flex-1 flex-col items-center gap-8 p-6 sm:flex-row sm:justify-center sm:gap-14 sm:p-10">
      <video
        src={`${state.url}#t=1.5`}
        controls
        playsInline
        className="aspect-[9/16] h-[min(64vh,600px)] rounded-[18px] bg-black object-contain"
      />
      <div className="flex flex-col items-center text-center sm:items-start sm:text-left">
        <Title>Ready to post.</Title>
        <p className="mt-2 text-[15px] text-muted">
          {name} · {(state.size / 1e6).toFixed(0)} MB · made in {eta(state.seconds, true)}
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <a className={dark} href={state.url} download={`${name} tutorial.mp4`}>
            Download MP4
          </a>
          <button className={light} onClick={onEdit}>
            Keep editing
          </button>
        </div>
        <button className="mt-5 text-[14px] font-medium text-muted hover:text-ink" onClick={onAgain}>
          Make another
        </button>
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

function friendly(msg: string) {
  if (/memory|allocation|RangeError/i.test(msg)) return "Ran out of memory. Close other tabs and try again.";
  if (/fetch|network|Failed to load/i.test(msg)) return "Couldn't load Flipbook. Check your connection.";
  return msg.length < 160 ? msg : "Something went wrong while rendering.";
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
