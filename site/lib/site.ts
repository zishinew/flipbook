export const REPO = "https://github.com/zishinew/flipbook";
export const GET = `${REPO}#use-it`;

/** The glacier tutorial: its scenes as the app's sidebar lists them, and where each one starts in
 *  the rendered video (seconds; found from the silent gaps between clips). */
export type DemoScene = {
  n: number | null;
  title: string;
  kind: "Hook" | "Playlist" | "Piano roll" | "Waveform";
  caption: string;
  start: number | null; // null: left out of the video
  bars: [number, number]; // first and last bar of the song it comes from
  sounds: string;
  look?: string;
};

export const SONG_BARS = 32;

export const DEMO_SCENES: DemoScene[] = [
  {
    n: null,
    title: "Intro",
    kind: "Hook",
    caption: "here's how to make crazy beats for slayr",
    start: 0,
    bars: [1, 2],
    sounds: "Voice line",
  },
  {
    n: 1,
    title: "beat preview",
    kind: "Playlist",
    caption: "Playlist · bars 3–12 · full mix",
    start: 3.2,
    bars: [3, 12],
    sounds: "Full mix",
    look: "Camera",
  },
  {
    n: 2,
    title: "the loop",
    kind: "Waveform",
    caption: "Waveform · bars 1–4 · 1 sound",
    start: null,
    bars: [1, 4],
    sounds: "1 sound",
  },
  {
    n: 3,
    title: "serum 2 chords",
    kind: "Piano roll",
    caption: "Piano roll · bars 1–4 · 1 sound",
    start: 19.24,
    bars: [1, 4],
    sounds: "serum 2 chords",
  },
  {
    n: 4,
    title: "serum 2 main mel",
    kind: "Piano roll",
    caption: "Piano roll · bars 1–4 · 1 sound",
    start: 25.91,
    bars: [1, 4],
    sounds: "serum 2 main mel",
  },
  {
    n: 5,
    title: "serum 2 lead",
    kind: "Piano roll",
    caption: "Piano roll · bars 9–12 · 1 sound",
    start: 32.59,
    bars: [9, 12],
    sounds: "serum 2 lead",
  },
  {
    n: 6,
    title: "serum 2 arp w/ shaperbox",
    kind: "Piano roll",
    caption: "Piano roll · bars 1–4 · 1 sound",
    start: 39.26,
    bars: [1, 4],
    sounds: "serum 2 arp",
  },
  {
    n: 7,
    title: "serum 2 keys",
    kind: "Piano roll",
    caption: "Piano roll · bars 1–4 · 1 sound",
    start: 45.94,
    bars: [1, 4],
    sounds: "serum 2 keys",
  },
  {
    n: 8,
    title: "hard hitting drums",
    kind: "Playlist",
    caption: "Playlist · bars 13–16 · 12 sounds",
    start: 52.61,
    bars: [13, 16],
    sounds: "12 sounds",
  },
  {
    n: 9,
    title: "final beat!",
    kind: "Playlist",
    caption: "Playlist · bars 9–32 · full mix · flows on",
    start: 58.87,
    bars: [9, 32],
    sounds: "Full mix",
    look: "Camera",
  },
];

export const VIDEO_LENGTH = 96.5;

export function clock(s: number) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}
