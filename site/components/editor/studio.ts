"use client";
/* What the editor can ask of the open project (lib/web-render.ts Session, bound to the plan being
   edited): files, the live preview's stills, the soundtrack, a sound on its own, the voice line. */
import { createContext, useContext, useEffect, useState } from "react";
import type { Progress, Still, StillRequest, VoiceSpectrum } from "@/lib/web-render";

export type Studio = {
  upload: (name: string, file: Blob) => Promise<string>;
  /** a file the renderer has (a voice line, an upload), playable in the page */
  url: (path: string) => Promise<string>;
  still: (req: StillRequest) => Promise<Still>;
  soundtrack: () => Promise<{ url: string; starts: number[]; seconds: number }>;
  sound: (channel: number, bar: number) => Promise<string>;
  voice: () => Promise<string>;
  voiceSpectrum: () => Promise<VoiceSpectrum>;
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
let current: { a: HTMLAudioElement; key: string; url: string } | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

export function play(key: string, url: string) {
  stop();
  const a = new Audio(url);
  current = { a, key, url };
  a.onended = () => {
    if (current?.a === a) stop();
  };
  void a.play().catch(() => stop());
  changed();
}

export function stop() {
  if (!current) return;
  current.a.pause();
  URL.revokeObjectURL(current.url);
  current = null;
  changed();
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
export function usePlayButton(key: string, make: () => Promise<string>) {
  const playing = usePlaying() === key;
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = async () => {
    if (playing) return stop();
    setError(null);
    setMaking(true);
    try {
      play(key, await make());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setMaking(false);
    }
  };
  return { playing, making, error, toggle };
}
