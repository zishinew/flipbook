/** A made-up arrangement for the playlist drawings: which tracks play in which bars, the way an
 *  FL playlist lays out pattern clips. Bars count from 1, a clip covers [from, to). */
export type Track = { name: string; group: "melody" | "drums" | "fx"; clips: [number, number][] };

function blocks(ranges: [number, number][], len = 4): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of ranges) for (let s = a; s < b; s += len) out.push([s, Math.min(b, s + len)]);
  return out;
}

// intro 1-8, build 9-16, drop 17-32, break 33-40, drop 41-48
export const SONG: Track[] = [
  { name: "serum 2 chords", group: "melody", clips: blocks([[1, 49]]) },
  { name: "serum 2 keys", group: "melody", clips: blocks([[1, 9], [33, 41]]) },
  { name: "serum 2 main mel", group: "melody", clips: blocks([[9, 33], [41, 49]]) },
  { name: "serum 2 lead", group: "melody", clips: blocks([[17, 33], [41, 49]]) },
  { name: "serum 2 arp", group: "melody", clips: blocks([[25, 41], [45, 49]]) },
  { name: "kick", group: "drums", clips: blocks([[17, 33], [41, 49]]) },
  { name: "clap", group: "drums", clips: blocks([[17, 33], [41, 49]]) },
  { name: "hats", group: "drums", clips: blocks([[13, 33], [41, 49]], 2) },
  { name: "808", group: "drums", clips: blocks([[17, 33], [41, 49]]) },
  { name: "riser", group: "fx", clips: [[15, 17], [39, 41]] },
];

export const SONG_LENGTH = 48;

/** little note dashes inside a clip, the same every render */
export function notes(track: number, from: number, to: number, n = 5): { x: number; y: number; w: number }[] {
  let s = (track * 977 + from * 131) % 9973;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s % 1000) / 1000;
  };
  const out = [];
  const span = to - from;
  const count = Math.max(2, Math.round(n * span / 4));
  for (let i = 0; i < count; i++) {
    out.push({ x: (i + rnd() * 0.4) / count, y: 0.22 + rnd() * 0.56, w: 0.35 / count + rnd() * 0.25 / count });
  }
  return out;
}

export function playsIn(t: Track, a: number, b: number) {
  return t.clips.some(([x, y]) => x < b && y > a);
}
