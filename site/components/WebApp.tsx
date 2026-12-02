"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Session,
  findProject,
  fromDrop,
  fromFileList,
  fromZip,
  unsupported,
  voiceFor,
  type Edits,
  type Progress,
  type Project,
  type ProjectFile,
  type Summary,
} from "@/lib/web-render";

type State =
  | { kind: "idle" }
  | { kind: "opening"; project: Project; progress: Progress }
  | { kind: "ready"; project: Project; summary: Summary; edits: Edits; planning: boolean }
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
  const planned = useRef(0);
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
      if (session.current === s) setState({ kind: "ready", project, summary, edits: editsOf(summary), planning: false });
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

  function edit(edits: Edits) {
    setState((st) => (st.kind === "ready" ? { ...st, edits } : st));
  }

  // a new section plans the scenes again (in the worker); the hook and credits stay as typed
  async function section(sec: [number, number]) {
    if (state.kind !== "ready") return;
    const s = session.current!;
    const id = ++planned.current;
    setState((st) => (st.kind === "ready" ? { ...st, planning: true, summary: { ...st.summary, section: sec } } : st));
    try {
      const summary = await s.replan({ section: sec, hook: state.edits.hook, credits: state.edits.credits });
      if (planned.current !== id || session.current !== s) return;
      setState((st) =>
        st.kind === "ready"
          ? { ...st, summary, planning: false, edits: { ...st.edits, on: summary.scenes.map((x) => x.on) } }
          : st,
      );
    } catch (e) {
      if (session.current === s) fail(e);
    }
  }

  async function render() {
    if (state.kind !== "ready" || state.planning) return;
    const { project, summary, edits } = state;
    const s = session.current!;
    const t = performance.now();
    setState({ kind: "rendering", project, summary, progress: { stage: "decoding" } });
    try {
      const blob = await s.render(edits, (progress) => setState({ kind: "rendering", project, summary, progress }));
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
            <Ready state={state} onEdit={edit} onSection={section} onRender={render} onBack={reset} />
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

const editsOf = (s: Summary): Edits => ({ hook: s.hook, credits: s.credits, on: s.scenes.map((x) => x.on) });

/** The plan, lightly edited: which part of the song, the hook, the credits, the scenes that are in. */
function Ready({
  state,
  onEdit,
  onSection,
  onRender,
  onBack,
}: {
  state: Extract<State, { kind: "ready" }>;
  onEdit: (e: Edits) => void;
  onSection: (s: [number, number]) => void;
  onRender: () => void;
  onBack: () => void;
}) {
  const { summary, edits, planning } = state;
  const count = edits.on.filter(Boolean).length;
  const silent = edits.hook.trim() !== "" && !voiceFor(edits.hook, summary.voices);
  const field =
    "h-11 w-full rounded-full bg-field px-5 text-[15px] text-ink outline-none placeholder:text-faint focus:shadow-[inset_0_0_0_2px_var(--color-pink)]";
  return (
    <div className="flex flex-1 flex-col p-6 sm:p-10">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <Title>{summary.name}</Title>
        <div className="flex flex-wrap gap-2">
          <Chip>{Math.round(summary.tempo * 100) / 100} BPM</Chip>
          {summary.stems > 0 && <Chip>{summary.stems} stems</Chip>}
        </div>
      </div>
      {(summary.missing.length > 0 || summary.stems === 0) && (
        <p className="mt-2 text-[14px] text-muted">
          {summary.stems === 0 && "No stems found: plugins play as a stand-in synth. "}
          {summary.missing.length > 0 &&
            `Missing ${summary.missing.length === 1 ? "a sample" : `${summary.missing.length} samples`}: left out.`}
        </p>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10">
        <div className="flex min-w-0 flex-col gap-7">
          <Field
            label="Section"
            aside={
              summary.section[0] !== summary.suggested[0] || summary.section[1] !== summary.suggested[1] ? (
                <button className="text-[13px] font-medium text-pink hover:text-pink-deep" onClick={() => onSection(summary.suggested)}>
                  Back to the drop
                </button>
              ) : (
                "The scenes come from these bars."
              )
            }
          >
            <SectionBars busy={summary.busy} value={summary.section} onChange={onSection} />
          </Field>
          <Field label="Hook" aside={silent ? "No voice line says this. It plays silent." : undefined}>
            <input
              className={field}
              value={edits.hook}
              list="flipbook-voices"
              placeholder="how to make beats like"
              spellCheck={false}
              onChange={(e) => onEdit({ ...edits, hook: e.target.value })}
            />
            <datalist id="flipbook-voices">
              {summary.voices.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </Field>
          <Field label="Credits">
            <input
              className={field}
              value={edits.credits}
              placeholder="@you"
              spellCheck={false}
              onChange={(e) => onEdit({ ...edits, credits: e.target.value })}
            />
          </Field>
        </div>

        <Field label="Scenes" aside={`${count} of ${edits.on.length}`}>
          <ol className={`rounded-[20px] bg-field p-1.5 transition-opacity ${planning ? "opacity-50" : ""}`}>
            {summary.scenes.map((s, i) => {
              const on = edits.on[i];
              const last = on && count === 1;
              return (
                <li key={`${i}-${s.title}`}>
                  <button
                    className={`group flex h-10 w-full items-center gap-3 rounded-[14px] px-3.5 text-left text-[14px] transition-colors hover:bg-white disabled:cursor-default disabled:hover:bg-transparent ${
                      on ? "text-ink" : "text-faint"
                    }`}
                    disabled={planning || last}
                    aria-pressed={on}
                    title={on ? "Leave it out" : "Put it back"}
                    onClick={() => onEdit({ ...edits, on: edits.on.map((x, k) => (k === i ? !x : x)) })}
                  >
                    <span className="flex-1 truncate">{s.title}</span>
                    <Eye open={on} />
                  </button>
                </li>
              );
            })}
          </ol>
        </Field>
      </div>

      <div className="mt-10 flex flex-wrap gap-3">
        <button className={`${dark} disabled:opacity-40`} onClick={onRender} disabled={planning || count === 0}>
          {planning ? "Planning…" : "Make the video"}
        </button>
        <button className={light} onClick={onBack}>
          Choose another
        </button>
      </div>
    </div>
  );
}

const MIN_BARS = 4;

/** The song, bar by bar (how many tracks play), with a pink window over the section. Drag the
 *  window or its edges, or click somewhere to move it there; letting go plans again. */
function SectionBars({ busy, value, onChange }: { busy: number[]; value: [number, number]; onChange: (s: [number, number]) => void }) {
  const n = Math.max(1, busy.length);
  const [win, setWin] = useState(value);
  const [given, setGiven] = useState(value);
  if (given !== value) {
    setGiven(value);
    setWin(value);
  }
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: "move" | "a" | "b"; x0: number; w0: [number, number] } | null>(null);
  const top = Math.max(1, ...busy);
  const perPx = () => n / (area.current?.getBoundingClientRect().width || 1);

  const start = (e: React.PointerEvent, mode: "move" | "a" | "b", jump = false) => {
    e.stopPropagation();
    let w0 = win;
    if (jump && area.current) {
      // a click outside the window: it jumps there, centred on the bar
      const r = area.current.getBoundingClientRect();
      const len = win[1] - win[0];
      const at = Math.floor(((e.clientX - r.left) / r.width) * n);
      const a = Math.min(Math.max(0, at - Math.floor(len / 2)), n - len);
      w0 = [a, a + len];
      setWin(w0);
    }
    area.current?.setPointerCapture(e.pointerId);
    drag.current = { mode, x0: e.clientX, w0 };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const db = Math.round((e.clientX - d.x0) * perPx());
    let [a, b] = d.w0;
    if (d.mode === "move") {
      const len = b - a;
      a = Math.min(Math.max(0, a + db), n - len);
      b = a + len;
    } else if (d.mode === "a") {
      a = Math.min(Math.max(0, a + db), b - MIN_BARS);
    } else {
      b = Math.max(Math.min(n, b + db), a + MIN_BARS);
    }
    if (a !== win[0] || b !== win[1]) setWin([a, b]);
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    if (win[0] !== value[0] || win[1] !== value[1]) onChange(win);
  };

  const [a, b] = win;
  return (
    <div>
      <div
        ref={area}
        className="relative h-20 cursor-pointer touch-none rounded-[16px] bg-field select-none"
        onPointerDown={(e) => start(e, "move", true)}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="pointer-events-none absolute inset-x-0 top-7 bottom-2.5 flex items-end gap-px px-px">
          {busy.map((v, i) => (
            <span
              key={i}
              className={`min-w-0 flex-1 rounded-[1px] ${i >= a && i < b ? "bg-ink" : "bg-clip"}`}
              style={{ height: `${v ? 12 + (88 * v) / top : 4}%` }}
            />
          ))}
        </div>
        <div
          className="absolute inset-y-0 cursor-grab rounded-[10px] bg-pink/[0.07] shadow-[inset_0_0_0_2px_var(--color-pink)] active:cursor-grabbing"
          style={{ left: `${(a / n) * 100}%`, width: `${((b - a) / n) * 100}%` }}
          onPointerDown={(e) => start(e, "move")}
          role="group"
          aria-label={`Bars ${a + 1} to ${b}`}
        >
          <div className="pointer-events-none absolute inset-x-0 top-1.5 overflow-hidden text-center text-[11px] font-semibold whitespace-nowrap text-pink tabular-nums">
            {b - a >= 6 ? `${a + 1}–${b}` : ""}
          </div>
          <Handle side="left" onPointerDown={(e) => start(e, "a")} />
          <Handle side="right" onPointerDown={(e) => start(e, "b")} />
        </div>
      </div>
      <div className="mt-2 flex justify-between px-1 text-[12px] text-faint tabular-nums">
        <span>Bar 1</span>
        <span className="text-muted">
          Bars {a + 1}–{b} · {b - a} bars
        </span>
        <span>{n}</span>
      </div>
    </div>
  );
}

function Handle({ side, onPointerDown }: { side: "left" | "right"; onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <div
      onPointerDown={onPointerDown}
      className={`absolute inset-y-0 z-10 w-4 cursor-ew-resize touch-none ${side === "left" ? "-left-2" : "-right-2"}`}
    >
      <div className="absolute top-1/2 left-1/2 h-7 w-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-pink" />
    </div>
  );
}

function Field({ label, aside, children }: { label: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-2.5 flex items-baseline justify-between gap-4 px-1">
        <span className="text-[15px] font-semibold text-ink">{label}</span>
        {aside && <span className="text-right text-[13px] text-muted">{aside}</span>}
      </div>
      {children}
    </div>
  );
}

function Eye({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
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
