"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Session,
  findProject,
  fromDrop,
  fromFileList,
  fromZip,
  unsupported,
  type Progress,
  type Project,
  type ProjectFile,
  type Summary,
} from "@/lib/web-render";

type State =
  | { kind: "idle" }
  | { kind: "opening"; project: Project; progress: Progress }
  | { kind: "ready"; project: Project; summary: Summary }
  | { kind: "rendering"; project: Project; summary: Summary; progress: Progress }
  | { kind: "done"; project: Project; summary: Summary; url: string; size: number; seconds: number }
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

const pill =
  "inline-flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-semibold tracking-[0.01em] transition-colors";
const dark = `${pill} bg-ink text-white hover:bg-[#333]`;
const light = `${pill} bg-black/[0.06] text-ink hover:bg-black/[0.1]`;

export function WebApp() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [blocked, setBlocked] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const session = useRef<Session | null>(null);
  const folder = useRef<HTMLInputElement>(null);
  const zip = useRef<HTMLInputElement>(null);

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
    (window as unknown as { flipbookOpen?: (f: ProjectFile[]) => void }).flipbookOpen = (f) => void open(f);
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
      const summary = await s.open((progress) => setState({ kind: "opening", project, progress }));
      if (session.current === s) setState({ kind: "ready", project, summary });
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

  async function render() {
    if (state.kind !== "ready") return;
    const { project, summary } = state;
    const s = session.current!;
    const t = performance.now();
    setState({ kind: "rendering", project, summary, progress: { stage: "decoding" } });
    try {
      const blob = await s.render((progress) => setState({ kind: "rendering", project, summary, progress }));
      setState({
        kind: "done",
        project,
        summary,
        url: URL.createObjectURL(blob),
        size: blob.size,
        seconds: (performance.now() - t) / 1000,
      });
    } catch (e) {
      fail(e);
    }
  }

  function reset() {
    session.current?.stop();
    session.current = null;
    if (state.kind === "done") URL.revokeObjectURL(state.url);
    setState({ kind: "idle" });
  }

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setOver(false);
    if (state.kind === "opening" || state.kind === "rendering") return;
    void open(await fromDrop(e.dataTransfer));
  }

  return (
    <div className="mx-auto max-w-[1080px]">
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
          className={`relative flex min-h-[440px] flex-col rounded-[20px] bg-white transition-shadow sm:rounded-[28px] ${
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
              <Spinner />
              <Title>{STAGE[state.progress.stage]}</Title>
              <Note>
                {state.progress.stage === "loading" ? "The first time takes a moment." : `${state.project.name}.flp`}
              </Note>
            </Center>
          ) : state.kind === "ready" ? (
            <Ready summary={state.summary} onRender={render} onBack={reset} />
          ) : state.kind === "rendering" ? (
            <Rendering summary={state.summary} progress={state.progress} onStop={reset} />
          ) : state.kind === "done" ? (
            <Done state={state} onAgain={reset} />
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

function Ready({ summary, onRender, onBack }: { summary: Summary; onRender: () => void; onBack: () => void }) {
  const [a, b] = summary.section;
  return (
    <Center>
      <Title>{summary.name}</Title>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Chip>{Math.round(summary.tempo * 100) / 100} BPM</Chip>
        {b > a && (
          <Chip>
            Bars {Math.round(a) + 1}–{Math.round(b)}
          </Chip>
        )}
        <Chip>{summary.scenes} scenes</Chip>
        {summary.stems > 0 && <Chip>{summary.stems} stems</Chip>}
      </div>
      {summary.missing.length > 0 && (
        <Note>
          Missing {summary.missing.length === 1 ? "a sample" : `${summary.missing.length} samples`}: left out.
        </Note>
      )}
      {summary.stems === 0 && <Note>No stems found: plugins play as a stand-in synth.</Note>}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button className={dark} onClick={onRender}>
          Make the video
        </button>
        <button className={light} onClick={onBack}>
          Choose another
        </button>
      </div>
    </Center>
  );
}

function Rendering({ summary, progress, onStop }: { summary: Summary; progress: Progress; onStop: () => void }) {
  const drawing = progress.stage === "drawing" && progress.total;
  const frac = drawing
    ? (progress.done ?? 0) / progress.total!
    : progress.stage === "joining"
      ? 1
      : null;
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
            : summary.name}
      </Note>
      <button className={`${light} mt-7`} onClick={onStop}>
        Stop
      </button>
    </Center>
  );
}

function Done({ state, onAgain }: { state: Extract<State, { kind: "done" }>; onAgain: () => void }) {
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
          {state.summary.name} · {(state.size / 1e6).toFixed(0)} MB · made in {eta(state.seconds, true)}
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <a className={dark} href={state.url} download={`${state.summary.name} tutorial.mp4`}>
            Download MP4
          </a>
          <button className={light} onClick={onAgain}>
            Make another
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
const Chip = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-full bg-field px-3 py-1 text-[13px] font-medium text-ink/80">{children}</span>
);

function Spinner() {
  return <span className="mb-6 block size-7 animate-spin rounded-full border-[2.5px] border-black/10 border-t-ink" />;
}

function FolderIcon() {
  return (
    <svg viewBox="0 0 48 48" className="mb-6 size-12 text-ink" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
      <path d="M6 14a4 4 0 0 1 4-4h9l4 5h15a4 4 0 0 1 4 4v15a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" />
      <path d="M24 21v10m-5-5 5 5 5-5" strokeLinecap="round" />
    </svg>
  );
}
