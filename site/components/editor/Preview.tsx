"use client";
/* The live preview (as Preview.swift): a still of the scene being edited, redrawn as you edit, with
   a line under it to move through the scene. Press play and it's made as a quick video (720p, 30 fps)
   that plays right there, sound and all, while the rest is still being drawn (once the drawing will
   stay ahead). And Listen: the soundtrack, from the scene you're on. */
import { friendly } from "@/lib/friendly";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Dict, LiveClip, OverlayBox, Progress, ReactionBox, Still, StillRequest } from "@/lib/web-render";
import { alone, clipPlan, flag, num, sceneTitle, str, toPlan, type Draft } from "@/lib/plan";
import { presetOf } from "./Overlays";
import { Range, Spinner, textButton, useStored } from "./ui";
import { stop, useLoading, useStudio } from "./studio";

type Ask = { target: string; req: Omit<StillRequest, "at"> };

/** what the preview draws for a pane: a scene on its own, else the hook over the first scene */
export function stillRequest(draft: Draft, pane: string): Ask | null {
  const included = draft.scenes.filter((s) => !s.d.skip);
  const item = draft.scenes.find((s) => s.id === pane);
  if (item) {
    const last = included.length > 0 && included[included.length - 1].id === item.id;
    return {
      target: item.id,
      req: { scene: alone(draft, item.id, item.d), intro: false, last, width: 600 },
    };
  }
  const first = included[0] ?? draft.scenes[0];
  if (!first) return null;
  return {
    target: "intro",
    req: {
      scene: { ...first.d, ...draft.intro },
      intro: true,
      last: included.length <= 1,
      width: 600,
    },
  };
}

export function loadingNote(p: Progress | null) {
  return p ? `Loading the sounds${p.total ? ` ${p.done ?? 0}/${p.total}` : ""}…` : "";
}

/** the overlays of what the preview shows, to pick and drag about on it */
export type Handles = {
  items: Dict[];
  picked: number | null;
  onPick: (i: number | null) => void;
  onMove: (i: number, o: Dict) => void;
  /** the scene's reactions, to drag about and size by their corner: its list, putting one somewhere (as big as it
   * was drawn, `drawn` px, if it has no size), sizing one (about its middle, x, y) and grabbing one */
  reactions?: {
    items: Dict[];
    onMove: (i: number, x: number, y: number, drawn: number) => void;
    onSize: (i: number, size: number, x: number, y: number) => void;
    onGrab: () => void;
  };
};

/** what the editor can ask of the preview: play what it shows, pause it */
/** now: where the preview is in that pane ("intro" or a scene's id), in seconds from its start;
 *  reveal: the clip (while it's showing that pane) goes to `settle` s after `start` if it's outside
 *  start..end; false if there's no clip showing */
export type PreviewControls = {
  play: () => void;
  pause: () => void;
  now: (target: string) => number | null;
  /** what's on the preview in that pane, in seconds: the clip where it is, else the picture's moment */
  shown: (target: string) => number | null;
  reveal: (target: string, start: number, end: number, settle?: number) => boolean;
};

export function PreviewPane({
  ref,
  draft,
  pane,
  chosen,
  onChosen,
  handles,
  onShot,
  onPlaying,
}: {
  ref?: React.Ref<PreviewControls>;
  draft: Draft;
  pane: string;
  /** where you scrubbed to, per scene ("intro" or its id); none: a moment where everything's in */
  chosen: Record<string, number>;
  onChosen: (c: Record<string, number>) => void;
  handles?: Handles;
  onShot?: (target: string, boxes: OverlayBox[]) => void;
  /** the clip started playing (Listen stops) */
  onPlaying?: () => void;
}) {
  const studio = useStudio();
  const loading = useLoading();
  const ask = stillRequest(draft, pane);
  const target = ask?.target ?? null;
  const [shot, setShot] = useState<{ target: string; still: Still } | null>(null);
  const [error, setError] = useState<{
    target: string;
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const setChosen = onChosen;
  const shotSeen = useRef(onShot);
  useEffect(() => {
    shotSeen.current = onShot;
  });
  const waiting = useRef(false);
  const queued = useRef<{ target: string; req: StillRequest; key: string } | null>(null);
  const shown = useRef<string | null>(null);
  // the last picture of each scene ("intro" or its id): going back to one shows it at once, and
  // asks for nothing if it hasn't changed
  const shots = useRef(new Map<string, { key: string; still: Still }>());
  const want = useRef<string | null>(null);
  const still = useRef(studio.still);

  // one picture at a time; only the newest edit waits behind it
  const pump = useRef(() => {});
  useEffect(() => {
    pump.current = () => {
      if (waiting.current || !queued.current) return;
      const q = queued.current;
      queued.current = null;
      waiting.current = true;
      setBusy(true);
      still
        .current(q.req)
        .then(
          (s) => {
            const old = shots.current.get(q.target);
            if (old && old.still.url !== s.url) URL.revokeObjectURL(old.still.url);
            shots.current.set(q.target, { key: q.key, still: s });
            // (only if it's still what you're looking at: you may have moved on while it drew)
            if (want.current !== q.target) return;
            shown.current = q.target;
            setShot({ target: q.target, still: s });
            shotSeen.current?.(q.target, s.overlays);
            setError(null);
          },
          (e) =>
            setError({
              target: q.target,
              message: friendly(e, "Couldn't draw this scene."),
            }),
        )
        .finally(() => {
          waiting.current = false;
          if (queued.current) pump.current();
          else setBusy(false);
        });
    };
  }, []);
  useEffect(() => {
    const all = shots.current;
    return () => all.forEach((v) => URL.revokeObjectURL(v.still.url));
  }, []);

  // a moment after each edit, so typing doesn't ask for a picture per key (the video's own settings
  // too: its colours, look and sizes are in every picture)
  const at = target ? chosen[target] : undefined;
  const key = ask ? JSON.stringify([ask, at ?? null, draft.top]) : "";
  useEffect(() => {
    if (!key) return;
    const a = JSON.parse(key)[0] as Ask;
    want.current = a.target;
    const had = shots.current.get(a.target);
    if (had && shown.current !== a.target) {
      shown.current = a.target;
      setShot({ target: a.target, still: had.still });
      shotSeen.current?.(a.target, had.still.overlays);
      setError(null);
    }
    if (had?.key === key) return;
    const t = setTimeout(
      () => {
        queued.current = { target: a.target, req: { ...a.req, at: at ?? null }, key };
        pump.current();
      },
      shown.current === a.target ? 160 : 20,
    );
    return () => clearTimeout(t);
  }, [key, at]);

  const current = !!shot && shot.target === target;
  const err = error && error.target === target ? error.message : null;
  const end = current ? shot.still.end : 0;
  const t = at ?? (current ? shot.still.at : 0);
  const scene = draft.scenes.find((s) => s.id === target);
  const when = (s: number) => {
    if (!scene || !current || shot.still.bar_sec <= 0) return `${s.toFixed(1)} s`;
    const beats = s / (shot.still.bar_sec / 4);
    return `Bar ${Math.floor(num(scene.d, "start_bar", 0) + beats / 4) + 1}, beat ${Math.floor(beats % 4) + 1}`;
  };

  // ---- the clip: what's shown, made as a quick video, playing in the frame
  const ask2 = target ? clipPlan(draft, target) : null;
  const clipKey = ask2 ? JSON.stringify(ask2) : "";
  // (`live`: it plays while it's made; the player has all of it once `live.done`)
  const [clip, setClip] = useState<{ target: string; key: string; url: string; live?: LiveClip } | null>(null);
  const [making, setMaking] = useState<{ target: string; frac: number | null } | null>(null);
  const [clipError, setClipError] = useState<{ target: string; message: string } | null>(null);
  const [showing, setShowing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [clipTime, setClipTime] = useState(0);
  const [clipDur, setClipDur] = useState(0);
  const [muted, setMuted] = useStored("previewMuted", false);
  const vid = useRef<HTMLVideoElement>(null);
  const job = useRef(0);
  const autoplay = useRef(false);
  const targetNow = useRef(target);
  const keyNow = useRef(clipKey);
  useEffect(() => {
    targetNow.current = target;
    keyNow.current = clipKey;
  });
  // you want it playing (a clip being made starts once it can); it's paused itself, waiting for the drawing
  const wanted = useRef(false);
  const holding = useRef(false);
  const has = !!clip && clip.target === target && clip.key === clipKey;
  const clipShown = showing && has;
  const makingHere = making && making.target === target ? making : null;
  const clipErr = clipError && clipError.target === target && !has ? clipError.message : null;
  // an edit, or another scene: the picture comes back (the clip is kept while the plan says the same)
  const wasShown = useRef(false);
  useEffect(() => {
    if (clipShown) {
      wasShown.current = true;
      return;
    }
    vid.current?.pause();
    // (a clip on its way, not in the frame yet, still starts once it can)
    if (!has || wasShown.current) {
      wanted.current = holding.current = false;
      setPlaying(false);
    }
    wasShown.current = false;
  }, [clipShown, has]);
  // a clip that plays while it's made: it starts once the drawing will stay ahead, and waits (paused)
  // whenever playing catches up with the drawing
  const live = clip?.live && !clip.live.failed ? clip.live : null;
  useEffect(() => {
    if (!live || !clip) return;
    const mine = clip;
    let raf = 0;
    const tick = () => {
      const v = vid.current;
      if (v && wanted.current && !live.failed) {
        const t = v.currentTime;
        const end = live.through();
        if (holding.current) {
          if (targetNow.current !== mine.target || keyNow.current !== mine.key) {
            wanted.current = holding.current = false; // (edited, or moved on, before it could start)
          } else if ((live.done || end - t >= 0.5) && live.ahead(t)) {
            holding.current = false;
            setShowing(true);
            void v.play().catch(() => {});
          }
        } else if (!live.done && !v.paused && end - t < 0.08) {
          holding.current = true;
          v.pause();
        }
      }
      if (!live.failed && (!live.done || holding.current)) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live, clip]);
  useEffect(
    () => () => {
      job.current++;
    },
    [],
  );
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      if (vid.current) setClipTime(vid.current.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip.url);
    },
    [clip],
  );

  const start = () => {
    const v = vid.current;
    if (!v) return;
    stop();
    onPlaying?.();
    wanted.current = true;
    if (live && !live.done) {
      holding.current = true; // (it starts when the drawing will stay ahead)
      if (clipShown) setPlaying(true);
      return;
    }
    setShowing(true);
    if (v.duration && v.currentTime >= v.duration - 0.05) v.currentTime = 0;
    void v.play().catch(() => {});
  };
  const play = async () => {
    if (!target || !ask2) return;
    if (has) {
      start();
      return;
    }
    const id = ++job.current;
    const t = target;
    const k = clipKey;
    // the intro: from the hook to a couple of bars past the drop
    const dropAt = t === "intro" && current && shot.still.end > 0 ? shot.still.end : null;
    const seconds = t === "intro" && current && shot.still.end > 0 ? shot.still.end + 2 * shot.still.bar_sec : null;
    setMaking({ target: t, frac: null });
    setClipError(null);
    let streamed: LiveClip | null = null;
    try {
      const blob = await studio.clip(
        ask2,
        seconds,
        (p) => {
          if (job.current === id && p.stage === "drawing" && p.total) setMaking({ target: t, frac: (p.done ?? 0) / p.total });
        },
        (lc) => {
          // the drawing's begun: it plays as it comes, once it can (if you're still on it)
          if (job.current !== id) {
            lc.fail();
            return URL.revokeObjectURL(lc.url);
          }
          streamed = lc;
          if (dropAt !== null) lc.slowFrom = Math.round(dropAt * lc.fps); // (the hook draws quicker than what follows)
          setClip({ target: t, key: k, url: lc.url, live: lc });
          setShowing(false);
          setClipTime(0);
          setClipDur(lc.seconds);
          wanted.current = holding.current = targetNow.current === t;
          if (wanted.current) {
            stop();
            onPlaying?.();
          }
        },
      );
      if (job.current !== id) return;
      setMaking(null);
      if (streamed && !(streamed as LiveClip).failed) return; // (the player has all of it)
      setClip({ target: t, key: k, url: URL.createObjectURL(blob) });
      setClipTime(0);
      setClipDur(0);
      if (targetNow.current === t) {
        autoplay.current = true;
        wanted.current = true;
        holding.current = false;
        setShowing(true);
      }
    } catch (e) {
      if (job.current !== id) return;
      setMaking(null);
      if (streamed) drop();
      if ((e instanceof Error ? e.message : String(e)) !== "stopped") setClipError({ target: t, message: friendly(e, "Couldn't make the preview. Press play to try again.") });
    }
  };
  /** the clip being made stopped: whatever of it was playing goes */
  const drop = () => {
    wanted.current = holding.current = false;
    vid.current?.pause();
    setPlaying(false);
    setShowing(false);
    setClip((c) => (c?.live && !c.live.done ? null : c));
  };
  const cancel = () => {
    job.current++;
    setMaking(null);
    studio.cancelClip();
    drop();
  };
  const pause = () => {
    wanted.current = holding.current = false;
    vid.current?.pause();
    setPlaying(false);
  };
  // now: what you're looking at, the clip where it is, else where you moved the picture to, else the
  // scene's start (not the picture's own moment in the middle: a new label there missed the start)
  useImperativeHandle(ref, () => ({
    play: () => void play(),
    pause,
    now: (x: string) => (x !== target ? null : clipShown ? clipTime : (at ?? 0)),
    shown: (x: string) => (x !== target ? null : clipShown ? (vid.current?.currentTime ?? clipTime) : current || at !== undefined ? t : null),
    reveal: (x: string, start: number, end: number, settle = 0.4) => {
      const v = vid.current;
      if (x !== target || !clipShown || !v) return false;
      if (v.currentTime < start || v.currentTime >= end) {
        v.currentTime = Math.min(start + settle, Math.max(0, (v.duration || start + settle) - 0.05));
        setClipTime(v.currentTime);
      }
      return true;
    },
  }));
  const toggle = () => (makingHere && !clipShown ? cancel() : clipShown && playing ? pause() : void play());
  // the still's own line: move through the scene
  const scrubber = target && (
        <div>
          <Range value={Math.min(t, end)} min={0} max={Math.max(0.01, end)} step={0.01} onChange={(v) => setChosen({ ...chosen, [target]: v })} />
          <div className="mt-2 flex items-center gap-3 text-[12px] tabular-nums">
            <span className="font-medium text-ink">{when(t)}</span>
            <span className="flex-1" />
            {at !== undefined && (
              <button
                type="button"
                className={textButton}
                title="Back to a moment where everything's in"
                onClick={() => setChosen(Object.fromEntries(Object.entries(chosen).filter(([k]) => k !== target)))}
              >
                Reset
              </button>
            )}
            <span className="text-faint">{target === "intro" ? `drops at ${end.toFixed(1)} s` : `${end.toFixed(1)} s`}</span>
          </div>
        </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">Preview</span>
        <span className="truncate text-[12px] text-faint">{loading ? loadingNote(loading) : busy && !makingHere ? "Drawing…" : ""}</span>
      </div>
      <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[16px] bg-white shadow-[0_0_0_1px_var(--color-hair)]">
        {shot ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shot.still.url}
            alt={scene ? sceneTitle(scene.d) : "The hook"}
            className={`size-full object-contain transition-opacity duration-200 ${current ? "" : "opacity-45"}`}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center text-[13px] text-faint">
            {!err && <Spinner className="size-5" />}
            {err ? "" : loading ? loadingNote(loading) : "Drawing…"}
          </div>
        )}
        {current && handles && !clipShown && <OverlayHandles handles={handles} boxes={shot.still.overlays} up={shot.still.reactions ?? []} />}
        {clip && (
          <video
            ref={vid}
            src={clip.url}
            playsInline
            muted={muted}
            preload="auto"
            className={`absolute inset-0 size-full cursor-pointer bg-white object-contain transition-opacity duration-200 ${clipShown ? "" : "pointer-events-none opacity-0"}`}
            onClick={() => (playing ? pause() : start())}
            onLoadedMetadata={(e) => setClipDur(e.currentTarget.duration || 0)}
            onCanPlay={() => {
              if (!autoplay.current) return;
              autoplay.current = false;
              start();
            }}
            onPlay={() => setPlaying(true)}
            onPause={(e) => {
              setPlaying(holding.current); // (waiting for the drawing: still playing, as far as you're concerned)
              setClipTime(e.currentTarget.currentTime);
            }}
            onEnded={() => {
              // back to the picture you edit; play starts it over
              setPlaying(false);
              setShowing(false);
            }}
          />
        )}
        {busy && !clipShown && !makingHere && (
          <span className="absolute top-0 left-0 h-[3px] w-1/3 animate-[busy_1.1s_ease-in-out_infinite] rounded-full bg-pink" />
        )}
      </div>
      {target && (
        <div className="flex items-start gap-3">
          <PlayButton
            making={makingHere ? (makingHere.frac ?? 0) : null}
            mine={clipShown}
            playing={clipShown && playing}
            label={target === "intro" ? "Play the intro into the drop, with sound" : "Play this scene, with sound"}
            onClick={toggle}
          />
          <div className="min-w-0 flex-1 pt-1">
            {makingHere && !clipShown ? (
              <Making frac={makingHere.frac} />
            ) : clipShown ? (
              <div>
                <Range
                  value={Math.min(clipTime, clipDur || 0.01)}
                  min={0}
                  max={Math.max(0.01, clipDur)}
                  step={0.01}
                  onChange={(v) => {
                    if (vid.current) vid.current.currentTime = v;
                    setClipTime(v);
                  }}
                />
                <div className="mt-2 flex items-center gap-3 text-[12px] tabular-nums">
                  <span className="font-medium text-ink">{clock(clipTime)}</span>
                  <span className="flex-1" />
                  <button type="button" className={textButton} onClick={() => setShowing(false)} title="Back to the picture, to edit">
                    Picture
                  </button>
                  <MuteButton muted={muted} onChange={setMuted} />
                  <span className="text-faint">{clock(clipDur)}</span>
                </div>
              </div>
            ) : current && end > 0 && !err ? (
              scrubber
            ) : (
              <p className="pt-1 text-[13px] text-faint">{target === "intro" ? "Play the intro into the drop" : "Play this scene"}</p>
            )}
          </div>
        </div>
      )}
      {clipErr && <p className="text-[13px] leading-[1.45] text-pink-deep">{clipErr}</p>}
      {err && <p className="text-[13px] leading-[1.45] text-pink-deep">{err}</p>}
    </div>
  );

}

/** the pink play button under the preview: play, pause, or (while the clip is being made) its
 *  progress in a ring, which stops it when pressed */
function PlayButton({
  making,
  mine,
  playing,
  label,
  onClick,
}: {
  making: number | null;
  /** (while it's made) it's playing in the frame: play and pause, with the ring */
  mine: boolean;
  playing: boolean;
  label: string;
  onClick: () => void;
}) {
  const r = 12;
  const c = 2 * Math.PI * r;
  const stops = making !== null && !mine;
  return (
    <button
      type="button"
      onClick={onClick}
      title={stops ? "Stop making the preview" : playing ? "Pause" : label}
      aria-label={stops ? "Stop" : playing ? "Pause" : "Play"}
      className="relative grid size-9 shrink-0 place-items-center rounded-full bg-pink text-white transition-colors hover:bg-pink-deep"
    >
      {making !== null ? (
        <>
          <svg viewBox="0 0 30 30" className="absolute inset-0 size-full -rotate-90">
            <circle cx="15" cy="15" r={r} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2" />
            <circle
              cx="15"
              cy="15"
              r={r}
              fill="none"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - Math.max(0.04, making))}
              className="transition-[stroke-dashoffset] duration-300"
            />
          </svg>
          {!mine ? (
            <span className="size-2 bg-white" />
          ) : playing ? (
            <svg viewBox="0 0 16 16" className="size-3" fill="currentColor">
              <rect x="3" y="2" width="3.5" height="12" rx="1" />
              <rect x="9.5" y="2" width="3.5" height="12" rx="1" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" className="ml-0.5 size-3" fill="currentColor">
              <path d="M4 2.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 4 2.5Z" />
            </svg>
          )}
        </>
      ) : playing ? (
        <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor">
          <rect x="3" y="2" width="3.5" height="12" rx="1" />
          <rect x="9.5" y="2" width="3.5" height="12" rx="1" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" className="ml-0.5 size-3.5" fill="currentColor">
          <path d="M4 2.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 4 2.5Z" />
        </svg>
      )}
    </button>
  );
}

function Making({ frac }: { frac: number | null }) {
  return (
    <div>
      <div className="h-1.5 overflow-hidden rounded-full bg-black/[0.07]">
        <div
          className={`h-full rounded-full bg-pink transition-[width] duration-300 ${frac === null ? "w-1/4 animate-pulse" : ""}`}
          style={frac === null ? undefined : { width: `${Math.max(4, frac * 100)}%` }}
        />
      </div>
      <p className="mt-2 text-[12px] text-muted tabular-nums">{frac === null ? "Getting ready…" : `Making the preview… ${Math.round(frac * 100)}%`}</p>
    </div>
  );
}

function MuteButton({ muted, onChange }: { muted: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!muted)}
      title={muted ? "Sound on" : "Sound off"}
      aria-label={muted ? "Unmute" : "Mute"}
      className="grid size-6 place-items-center rounded-full text-muted hover:text-ink"
    >
      <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.5 6v4h2.5l3.5 3V3L5 6Z" fill="currentColor" />
        {muted ? <path d="M11 6l3.5 4M14.5 6 11 10" /> : <path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.5a6.3 6.3 0 0 1 0 9" />}
      </svg>
    </button>
  );
}

// ------------------------------------------------------------------------------------------ overlays on it
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const FRAME = 1080 / 1920;

/** the overlays' boxes over the preview: pick one, drag it to move it, drag its corner to size it (and a
 * label's side to make its lines run further); and the reactions up in it, to drag about and size by their corner */
function OverlayHandles({ handles, boxes, up }: { handles: Handles; boxes: OverlayBox[]; up: ReactionBox[] }) {
  const { items, picked, onPick, onMove, reactions } = handles;
  const layer = useRef<HTMLDivElement>(null);
  const grab = useRef<{ i: number; resize: boolean; side?: boolean; reaction?: boolean; x: number; y: number; w: number; h?: number; px: number; py: number; moved: boolean; size?: number } | null>(null);
  const [siding, setSiding] = useState<number | null>(null);
  const [moving, setMoving] = useState<number | null>(null);
  const [guide, setGuide] = useState<{ x: boolean; y: boolean } | null>(null);
  // its height over its width as fractions of the frame: as the engine drew it, else the preset's shape
  const ratio = (i: number) => {
    const b = boxes.find((x) => x.i === i);
    return b && b.w > 0 ? b.h / b.w : presetOf(str(items[i], "src")).aspect * FRAME;
  };
  // a label's width and height: as the engine drew it, else a guess from its words
  const labelSize = (i: number, o: Dict): [number, number] => {
    const b = boxes.find((x) => x.i === i);
    if (b && b.w > 0) return [siding === i && typeof o.width === "number" ? o.width : b.w, b.h];   // (its side, as it's dragged)
    const k = num(o, "size", 1);
    const lines = str(o, "text").split("\n");
    const longest = Math.max(1, ...lines.map((l) => l.length));
    return [(longest * 0.52 * 62 * k) / 1080, ((Math.max(1, lines.length) * 1.23 - 0.2) * 62 * k) / 1920];
  };
  const rects = items
    .map((o, i) => {
      if (flag(o, "off")) return null;
      const base = presetOf(str(o, "src"));
      const x = num(o, "x", base.x);
      const y = num(o, "y", base.y);
      let w = num(o, "w", base.w);
      let h = w * ratio(i);
      if (o.src === "label") [w, h] = labelSize(i, o);   // as wide as its words
      return { i, x, y, w, h, l: x - w / 2, t: y - h / 2 };
    })
    .filter((r): r is NonNullable<typeof r> => !!r);
  // the reactions up in the picture: where each sits and how big, from the plan where it has its own (so
  // one follows the drag before the picture catches up), else as the engine drew it
  const spots = !reactions
    ? []
    : up.flatMap((b) => {
        const o = reactions.items[b.i];
        if (!o) return [];
        const own = Array.isArray(o.where) && o.where.length === 2 && o.where.every((v) => typeof v === "number") ? (o.where as [number, number]) : null;
        const [x, y] = own ?? [b.x, b.y];
        const drawn = b.size ?? 540;
        const k = typeof o.size === "number" && drawn > 0 && b.px ? (own ? o.size / drawn : o.size / b.px) : 1; // its size now, against the picture's
        const w = b.w * k;
        const h = b.h * k;
        return [{ i: b.i, x, y, w, h, size: drawn * k, l: x - w / 2, t: y - h / 2 }];
      });
  const at = (e: React.PointerEvent) => {
    const r = layer.current!.getBoundingClientRect();
    return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height, w: r.width, h: r.height };
  };
  return (
    <div
      ref={layer}
      className="absolute inset-0 touch-none"
      onPointerDown={(e) => {
        const p = at(e);
        const sel = rects.find((r) => r.i === picked);
        const corner = !!sel && Math.hypot((p.fx - (sel.l + sel.w)) * p.w, (p.fy - (sel.t + sel.h)) * p.h) < 12;
        const side = !!sel && items[sel.i]?.src === "label" && Math.abs((p.fx - (sel.l + sel.w)) * p.w) < 7 && p.fy > sel.t && (sel.t + sel.h - p.fy) * p.h > 12;
        const near = (r: (typeof spots)[number]) => Math.hypot((p.fx - (r.l + r.w)) * p.w, (p.fy - (r.t + r.h)) * p.h) < 12;
        const sizing = corner || side ? undefined : [...spots].reverse().find(near);
        const spot = corner || side ? undefined : (sizing ?? [...spots].reverse().find((r) => p.fx >= r.l && p.fx <= r.l + r.w && p.fy >= r.t && p.fy <= r.t + r.h));
        if (spot && reactions) {                                    // a reaction (they're on top): its corner sizes it
          if (picked !== null) onPick(null);
          reactions.onGrab();
          grab.current = { i: spot.i, resize: !!sizing, reaction: true, x: spot.x, y: spot.y, w: spot.w, h: spot.h, size: spot.size, px: p.fx, py: p.fy, moved: false };
          setMoving(spot.i);
        } else if (sel && corner) {
          grab.current = { i: sel.i, resize: true, x: sel.x, y: sel.y, w: sel.w, px: p.fx, py: p.fy, moved: false, size: num(items[sel.i], "size", 1) };
        } else if (sel && side) {
          grab.current = { i: sel.i, resize: true, side: true, x: sel.x, y: sel.y, w: sel.w, px: p.fx, py: p.fy, moved: false };
          setSiding(sel.i);
        } else {
          const hit = [...rects].reverse().find((r) => p.fx >= r.l && p.fx <= r.l + r.w && p.fy >= r.t && p.fy <= r.t + r.h);
          if (!hit) return;
          if (hit.i !== picked) onPick(hit.i);
          grab.current = { i: hit.i, resize: false, x: hit.x, y: hit.y, w: hit.w, px: p.fx, py: p.fy, moved: false };
        }
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const g = grab.current;
        if (!g) return;
        const p = at(e);
        if (!g.moved && Math.hypot((p.fx - g.px) * p.w, (p.fy - g.py) * p.h) < 2) return;
        g.moved = true;
        const o = items[g.i];
        if (g.reaction && g.resize) {                        // bigger or smaller, about its middle
          const f = Math.max((2 * Math.abs(p.fx - g.x)) / Math.max(g.w, 1e-3), (2 * Math.abs(p.fy - g.y)) / Math.max(g.h ?? g.w, 1e-3));
          reactions?.onSize(g.i, (g.size ?? 540) * f, g.x, g.y);
        } else if (g.reaction) {
          let x = g.x + p.fx - g.px;
          let y = g.y + p.fy - g.py;
          const sx = Math.abs(x - 0.5) < 0.012;
          const sy = Math.abs(y - 0.5) < 0.012;
          if (sx) x = 0.5;
          if (sy) y = 0.5;
          setGuide({ x: sx, y: sy });
          reactions?.onMove(g.i, x, y, g.size ?? 540);
        } else if (g.side) {                                   // a label's lines: as far as its side
          const w = Math.min(1, Math.max(0.1, 2 * Math.abs(p.fx - g.x)));
          onMove(g.i, { ...o, width: Math.round(w * 100) / 100 });
        } else if (g.resize && o.src === "label") {           // a label: its words bigger
          const k = Math.min(4, Math.max(0.2, ((g.size ?? 1) * 2 * Math.abs(p.fx - g.x)) / Math.max(g.w, 1e-3)));
          onMove(g.i, { ...o, size: Math.round(k * 20) / 20 });
        } else if (g.resize) {
          const w = Math.min(2, Math.max(0.03, Math.max(2 * Math.abs(p.fx - g.x), (2 * Math.abs(p.fy - g.y)) / Math.max(ratio(g.i), 1e-3))));
          onMove(g.i, { ...o, w: r3(w) });
        } else {
          let x = g.x + p.fx - g.px;
          let y = g.y + p.fy - g.py;
          const sx = Math.abs(x - 0.5) < 0.012;
          const sy = Math.abs(y - 0.5) < 0.012;
          if (sx) x = 0.5;
          if (sy) y = 0.5;
          setGuide({ x: sx, y: sy });
          onMove(g.i, { ...o, x: r3(x), y: r3(y) });
        }
      }}
      onPointerUp={() => {
        grab.current = null;
        setGuide(null);
        setSiding(null);
        setMoving(null);
      }}
      onPointerCancel={() => {
        grab.current = null;
        setGuide(null);
        setSiding(null);
        setMoving(null);
      }}
    >
      {rects.map((r) => (
        <div
          key={r.i}
          className={`absolute cursor-move border ${r.i === picked ? "border-pink" : "border-transparent hover:border-ink/25"}`}
          style={{ left: `${r.l * 100}%`, top: `${r.t * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
        >
          {r.i === picked && <span className="absolute -right-1 -bottom-1 size-2 cursor-nwse-resize bg-pink" />}
          {r.i === picked && items[r.i]?.src === "label" && (
            <span className="absolute top-1/2 -right-[3px] h-[40%] max-h-5 min-h-2.5 w-1.5 -translate-y-1/2 cursor-ew-resize rounded-full border border-white bg-pink" />
          )}
        </div>
      ))}
      {spots.map((r) => (
        <div
          key={`r${r.i}`}
          className={`group absolute cursor-move border ${r.i === moving ? "border-pink" : "border-transparent hover:border-ink/25"}`}
          style={{ left: `${r.l * 100}%`, top: `${r.t * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
        >
          <span className={`absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize p-0.5 ${r.i === moving ? "" : "opacity-0 group-hover:opacity-100"}`}>
            <span className="block size-2 bg-pink" />
          </span>
        </div>
      ))}
      {guide?.x && <span className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-pink/60" />}
      {guide?.y && <span className="pointer-events-none absolute top-1/2 right-0 left-0 h-px bg-pink/60" />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ listen
export type Listening = {
  url: string;
  starts: number[];
  seconds: number;
  ids: string[];
  snapshot: string;
  from: number;
};

/** Listen: the soundtrack mixed in the worker, played from the scene `from` (an id) */
export function useListen(draft: Draft) {
  const studio = useStudio();
  const [listen, setListen] = useState<Listening | null>(null);
  const [mixing, setMixing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const snapshot = JSON.stringify(toPlan(draft));
  const start = async (from: string) => {
    stop();
    setMixing(true);
    setError(null);
    try {
      const ids = draft.scenes.filter((s) => !s.d.skip).map((s) => s.id);
      const r = await studio.soundtrack();
      setListen((old) => {
        if (old) URL.revokeObjectURL(old.url);
        const i = ids.indexOf(from);
        return { ...r, ids, snapshot, from: i >= 0 ? (r.starts[i] ?? 0) : 0 };
      });
    } catch (e) {
      setError(friendly(e, "Couldn't mix the soundtrack. Try again."));
    } finally {
      setMixing(false);
    }
  };
  const close = () =>
    setListen((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });
  useEffect(() => () => stop(), []);
  return { listen, mixing, error, edited: !!listen && listen.snapshot !== snapshot, start, close };
}

/** the soundtrack playing, with the scenes along it: click one to go there */
export function ListenBar({
  listen,
  draft,
  edited,
  onAgain,
  onClose,
  onScene,
}: {
  listen: Listening;
  draft: Draft;
  edited: boolean;
  onAgain: () => void;
  onClose: () => void;
  onScene: (id: string) => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(listen.from);
  const [playing, setPlaying] = useState(false);
  const dur = Math.max(listen.seconds, 0.01);

  useEffect(() => {
    const a = audio.current!;
    stop(); // a sound playing on its own stops
    a.currentTime = listen.from;
    void a.play().catch(() => {});
    let raf = 0;
    const tick = () => {
      setTime(a.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      a.pause();
    };
  }, [listen]);

  const seek = (s: number) => {
    const a = audio.current!;
    a.currentTime = s;
    if (a.paused) void a.play();
    const i = listen.starts.findLastIndex((x) => x <= s + 1e-3);
    if (i >= 0) onScene(listen.ids[i]);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hair bg-field/50 px-5 py-3 sm:px-7">
      <audio ref={audio} src={listen.url} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <button
        type="button"
        aria-label={playing ? "Pause" : "Play"}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-white hover:bg-[#333]"
        onClick={() => (playing ? audio.current!.pause() : void audio.current!.play())}
      >
        {playing ? (
          <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor">
            <rect x="3" y="2" width="3.5" height="12" rx="1" />
            <rect x="9.5" y="2" width="3.5" height="12" rx="1" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" className="ml-0.5 size-3.5" fill="currentColor">
            <path d="M4 2.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 4 2.5Z" />
          </svg>
        )}
      </button>
      <span className="w-[92px] shrink-0 text-[13px] text-ink tabular-nums">
        {clock(time)} / {clock(dur)}
      </span>
      <div
        className="relative h-9 min-w-[200px] flex-1 cursor-pointer"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur);
        }}
      >
        <div className="absolute inset-0 flex gap-0.5">
          {listen.ids.map((id, i) => {
            const a = listen.starts[i];
            const b = i + 1 < listen.starts.length ? listen.starts[i + 1] : dur;
            const s = draft.scenes.find((x) => x.id === id);
            const on = time >= a && time < b;
            return (
              <div
                key={id}
                title={s ? sceneTitle(s.d) : ""}
                className={`flex min-w-0 items-center overflow-hidden rounded-[8px] px-2 text-[11px] whitespace-nowrap ${on ? "bg-pink/15 text-pink-deep" : "bg-black/[0.05] text-muted"}`}
                style={{ width: `${((b - a) / dur) * 100}%` }}
              >
                <span className="truncate">{s ? sceneTitle(s.d) : ""}</span>
              </div>
            );
          })}
        </div>
        <span className="pointer-events-none absolute -top-1 -bottom-1 w-0.5 rounded-full bg-pink" style={{ left: `${(time / dur) * 100}%` }} />
      </div>
      {edited && (
        <button type="button" className={textButton} onClick={onAgain}>
          Edited. Listen again
        </button>
      )}
      <button
        type="button"
        aria-label="Stop listening"
        className="grid size-8 place-items-center rounded-full text-muted hover:bg-black/[0.06] hover:text-ink"
        onClick={onClose}
      >
        <svg viewBox="0 0 16 16" className="size-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
        </svg>
      </button>
    </div>
  );
}

function clock(s: number) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}
