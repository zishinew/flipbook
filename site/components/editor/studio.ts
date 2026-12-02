"use client";
/* What the editor can ask of the open project (lib/web-render.ts Session, bound to the plan being
   edited): files, the live preview's stills, the soundtrack, a sound on its own, the voice line. */
import { createContext, useContext, useEffect, useState } from "react";
import type { LiveClip, Plan, Progress, Still, StillRequest, VoiceSpectrum } from "@/lib/web-render";

export type Studio = {
  upload: (name: string, file: Blob) => Promise<string>;
  /** a file the renderer has (a voice line, an upload), playable in the page */
  url: (path: string) => Promise<string>;
  still: (req: StillRequest) => Promise<Still>;
  soundtrack: () => Promise<{ url: string; starts: number[]; seconds: number }>;
  sound: (channel: number, bar: number) => Promise<string>;
  voice: () => Promise<string>;
  voiceSpectrum: () => Promise<VoiceSpectrum>;
  /** a GIF, picture or video for an overlay (a video is read into frames here); its path */
  uploadOverlay: (name: string, file: Blob) => Promise<string>;
  /** a small picture of a file (a video's first frame) */
  thumb: (path: string) => Promise<string>;
  /** your own mascot (every project, this browser): its name and a picture, or null for Ziova */
  mascot: () => Promise<{ name: string; url: string } | null>;
  setMascot: (file: File | null) => Promise<void>;
  /** bars a..b of the whole song, to hear in the section picker */
  section: (a: number, b: number) => Promise<string>;
  /** a quick clip (720p, 30 fps) of `plan` (lib/plan.ts clipPlan), cut at `seconds` if given;
   *  `onLive` gets it to play while it's drawn, where the browser can */
  clip: (plan: Plan, seconds: number | null, onProgress: (p: Progress) => void, onLive?: (c: LiveClip) => void) => Promise<Blob>;
  cancelClip: () => void;
};

export const StudioContext = createContext<Studio | null>(null);
/** the sounds being decoded for the preview, or null */
export const LoadingContext = createContext<Progress | null>(null);
export const useLoading = () => useContext(LoadingContext);

export function useStudio(): Studio {
  const s = useContext(StudioContext);
  if (!s) throw new Error("no studio");
  return s;
}

// ------------------------------------------------------------------------------------------ player
// One short sound at a time (a sound on its own, the voice line): starting one stops the last.
let current: { a: HTMLAudioElement; key: string; url: string; keep: boolean } | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

/** keep: the URL is someone else's (a cached file), not to be freed when it stops */
export function play(key: string, url: string, keep = false) {
  stop();
  const a = new Audio(url);
  current = { a, key, url, keep };
  a.onended = () => {
    if (current?.a === a) stop();
  };
  void a.play().catch(() => stop());
  changed();
}

export function stop() {
  if (!current) return;
  current.a.pause();
  if (!current.keep) URL.revokeObjectURL(current.url);
  current = null;
  changed();
}

/** how far into what's playing it is, in seconds, if `key` is what's playing */
export function playingTime(key: string): number | null {
  return current?.key === key ? current.a.currentTime : null;
}

/** the key of what's playing, kept current */
export function usePlaying(): string | null {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  return current?.key ?? null;
}

/** a play/stop button for something made on demand: "Play", "Making…", "Stop" */
export function usePlayButton(key: string, make: () => Promise<string>, keep = false) {
  const playing = usePlaying() === key;
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = async () => {
    if (playing) return stop();
    setError(null);
    setMaking(true);
    try {
      play(key, await make(), keep);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setMaking(false);
    }
  };
  return { playing, making, error, toggle };
}
