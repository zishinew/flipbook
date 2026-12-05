/* Flipbook in the browser: the page side. Workers (public/flipbook-worker.js) run the renderer with
   Pyodide; this file feeds them the project, decodes the audio (the browser does what ffmpeg does on
   the Mac), deals out the video in parts, and joins the parts with the soundtrack into an MP4.
   Nothing is uploaded: the files stay on this computer. Works the same on Windows (Chrome, Edge). */
import { unzipSync } from "fflate";
import type * as MB from "mediabunny";
import * as kept from "./store";

// the MP4 muxer, its own build served as is (public/vendor, from scripts/web-assets.mjs)
let muxer: Promise<typeof MB> | null = null;
const MUXER_URL = "/vendor/mediabunny.mjs";
const mediabunny = () => (muxer ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ MUXER_URL) as Promise<typeof MB>);

const SR = 48000;
const W = 1080;
const H = 1920;
const FPS = 60;
const PART_SECONDS = 2;
/** a clip's parts are shorter: the helpers start late, and none should be left drawing alone */
const CLIP_PART_SECONDS = 0.6;
const MONO_GAIN = Math.SQRT1_2; // a mono file in stereo, as ffmpeg (so the Mac app) makes it
const AUDIO = /\.(wav|mp3|flac|ogg|aif|aiff|m4a)$/i; // fltut's AUDIO_EXT
const ROOT = "/work";

export type ProjectFile = { path: string; file: Blob; mtime: number };

export type Project = {
  name: string;
  flp: string; // its path in the renderer
  files: ProjectFile[];
};

export type Dict = Record<string, unknown>;

/** A plan: what fltut renders (fltut/plan.py makes one; the editor changes it). */
export type Plan = Dict & { project: string; scenes: Dict[]; missing_samples?: string[]; section?: [number, number] };

export type Channel = { index: number; name: string; kind: string; role: string; available: boolean; plays?: [number, number][] };
export type Track = { index: number; name: string; channels: number[]; clips: [number, number, string, number][] };
export type Pattern = { id: number; name: string; channels: number[]; notes?: number };
export type Voice = { text: string; path: string };
export type Reaction = { name: string; sound: string; image: string | null; seconds: number };

/** The project, as the editor offers it (fltut's `inspect`). Bars count from 0. */
export type Info = {
  name: string;
  tempo: number;
  song_bars: number;
  sec_per_bar: number;
  channels: Channel[];
  tracks: Track[];
  patterns: Pattern[];
  voices: Voice[];
  reactions: Reaction[];
  missing_samples: string[];
  suggested_section: [number, number];
  overlay_presets?: { name: string; label: string; w: number; x: number; y: number; blend: string; enter: string; feather: number }[];
  busy: number[]; // tracks playing, per bar
  master?: string | null; // your master export, if it's here: the section picker plays it
};

export type Stage = "loading" | "reading" | "decoding" | "building" | "drawing" | "joining" | "done";

export type Progress = { stage: Stage; done?: number; total?: number; eta?: number };

// ------------------------------------------------------------------------------------------ input
const keep = (name: string) => /\.flp$/i.test(name) || AUDIO.test(name);
const hidden = (path: string) => path.split("/").some((p) => p.startsWith(".") || p === "__MACOSX");

/** Files from a folder picker (`webkitdirectory`) or a multi-select. */
export function fromFileList(list: FileList | File[]): ProjectFile[] {
  return Array.from(list)
    .map((f) => ({ f, rel: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name }))
    .filter(({ f, rel }) => keep(f.name) && !hidden(rel))
    .map(({ f, rel }) => ({ path: `${ROOT}/${rel.replace(/\\/g, "/")}`, file: f, mtime: f.lastModified }));
}

/** Files from a drag and drop: folders are walked, a .zip (FL's "Export project data files") opened. */
export async function fromDrop(dt: DataTransfer): Promise<ProjectFile[]> {
  const entries = Array.from(dt.items)
    .map((it) => (it.kind === "file" ? it.webkitGetAsEntry() : null))
    .filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return fromFileList(dt.files);
  const out: ProjectFile[] = [];
  const zips: File[] = [];
  const fileOf = (e: FileSystemFileEntry) => new Promise<File>((res, rej) => e.file(res, rej));
  const list = (d: FileSystemDirectoryEntry) =>
    new Promise<FileSystemEntry[]>((res, rej) => {
      const r = d.createReader();
      const all: FileSystemEntry[] = [];
      const next = () =>
        r.readEntries((batch) => {
          if (!batch.length) return res(all);
          all.push(...batch);
          next();
        }, rej);
      next();
    });
  async function walk(e: FileSystemEntry) {
    if (hidden(e.fullPath)) return;
    if (e.isDirectory) {
      for (const c of await list(e as FileSystemDirectoryEntry)) await walk(c);
    } else if (/\.zip$/i.test(e.name)) {
      zips.push(await fileOf(e as FileSystemFileEntry));
    } else if (keep(e.name)) {
      const f = await fileOf(e as FileSystemFileEntry);
      out.push({ path: ROOT + e.fullPath, file: f, mtime: f.lastModified });
    }
  }
  for (const e of entries) await walk(e);
  for (const z of zips) out.push(...(await fromZip(z)));
  return out;
}

/** The files in a .zip, as if it were the folder (FL's "Export project data files" makes one). */
export async function fromZip(zip: File): Promise<ProjectFile[]> {
  const base = zip.name.replace(/\.zip$/i, "");
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()), {
    filter: (f) => keep(f.name) && !hidden(f.name),
  });
  return Object.entries(files).map(([name, data]) => ({
    path: `${ROOT}/${base}/${name.replace(/\\/g, "/")}`,
    file: new Blob([data as Uint8Array<ArrayBuffer>]),
    mtime: zip.lastModified,
  }));
}

/** The project in these files: the newest .flp outside FL's Backup folder. */
export function findProject(files: ProjectFile[]): Project | null {
  const flps = files.filter((f) => /\.flp$/i.test(f.path));
  const main = flps.filter((f) => !/\/backup\//i.test(f.path));
  const pick = (main.length ? main : flps).sort((a, b) => b.mtime - a.mtime)[0];
  if (!pick) return null;
  const name = pick.path.slice(pick.path.lastIndexOf("/") + 1).replace(/\.flp$/i, "");
  // only the .flp being opened: other projects' files would just sit in memory
  return { name, flp: pick.path, files: files.filter((f) => f === pick || !/\.flp$/i.test(f.path)) };
}

// ------------------------------------------------------------------------------------------ support
export function unsupported(): string | null {
  if (typeof window === "undefined") return null;
  if (!("VideoEncoder" in window) || !("VideoFrame" in window)) return "browser";
  if (!("OfflineAudioContext" in window) || !("Worker" in window)) return "browser";
  return null;
}

const CODECS = ["avc1.64002a", "avc1.4d002a", "avc1.42002a"]; // High, Main, Baseline at level 4.2

/** the video's size, frame rate and bitrate: the finished video, or a quick clip for the preview */
type Shape = { width: number; height: number; fps: number; bitrate: number };
const FULL: Shape = { width: W, height: H, fps: FPS, bitrate: 16_000_000 };
const QUICK: Shape = { width: 720, height: 1280, fps: 30, bitrate: 4_000_000 };   // drawn at 720p (fltut render.QUICK_SCALE)

/** An H.264 setup this browser can encode `shape` with. Software first: every worker then makes the
 *  same stream headers, so their parts join into one file. */
async function videoConfig(shape: Shape): Promise<VideoEncoderConfig> {
  for (const hardwareAcceleration of ["prefer-software", "no-preference"] as const) {
    for (const codec of CODECS) {
      const config: VideoEncoderConfig = {
        codec,
        width: shape.width,
        height: shape.height,
        framerate: shape.fps,
        bitrate: shape.bitrate,
        bitrateMode: "variable",
        latencyMode: "quality",
        hardwareAcceleration,
        avc: { format: "avc" },
      };
      try {
        const r = await VideoEncoder.isConfigSupported(config);
        if (r.supported) return config;
      } catch {
        /* next */
      }
    }
  }
  throw new Error("This browser can't make H.264 video. Try Chrome or Edge on a computer.");
}

// ------------------------------------------------------------------------------------------ workers
type Pending = { res: (v: unknown) => void; rej: (e: Error) => void };
type ChunkMsg = {
  part: number;
  key: boolean;
  timestamp: number;
  duration: number | null;
  data: ArrayBuffer;
  config?: VideoDecoderConfig & { description?: ArrayBuffer };
};

type Events = { chunk?: (c: ChunkMsg) => void; progress?: (frames: number) => void };

class Py {
  private w = new Worker("/flipbook-worker.js", { type: "module" });
  private n = 0;
  private pending = new Map<number, Pending>();
  private dead: Error | null = null;
  on: Events = {};

  constructor() {
    this.w.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === "chunk") this.on.chunk?.(m);
      else if (m.type === "progress") this.on.progress?.(m.frames);
      else if (m.type === "log") {
        if (process.env.NODE_ENV !== "production") console.debug("[fltut]", m.text);
      } else if (m.id !== undefined) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.ok) p?.res(m.result);
        else p?.rej(new Error(m.error));
      }
    };
    this.w.onerror = (e) => this.fail(new Error(e.message || "The renderer stopped."));
  }

  call<T = unknown>(type: string, args: Record<string, unknown> = {}, transfer: Transferable[] = []): Promise<T> {
    if (this.dead) return Promise.reject(this.dead);
    const id = this.n++;
    return new Promise<T>((res, rej) => {
      this.pending.set(id, { res: res as (v: unknown) => void, rej });
      this.w.postMessage({ ...args, id, type }, transfer);
    });
  }

  fail(err: Error) {
    this.dead = err;
    for (const p of this.pending.values()) p.rej(err);
    this.pending.clear();
  }

  kill() {
    this.w.terminate();
    this.fail(new Error("stopped"));
  }
}

function deviceMemory(): number {
  return (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
}

function workerCount(): number {
  const cores = navigator.hardwareConcurrency || 4;
  return Math.max(1, Math.min(cores - 1, 6, Math.floor(deviceMemory() / 2)));
}

/** helpers kept started for the preview's next clip: starting one takes ~2 s, longer than it draws */
function spareCount(): number {
  return Math.max(0, Math.min(SPARES, workerCount() - 1));
}
const SPARES = 3;

let bundle: Promise<ArrayBuffer> | null = null;
const fltutZip = () => (bundle ??= fetch("/fltut.zip", { cache: "no-cache" }).then((r) => r.arrayBuffer()));

// ------------------------------------------------------------------------------------------ audio
type Needs = { song: string[]; whole: string[]; windows: [number, number][] };
type Decoded = { path: string; data: ArrayBuffer; raw: boolean };

/** what the preview draws: a scene on its own, or the hook over the first scene */
export type StillRequest = { scene: Dict; intro: boolean; last: boolean; at: number | null; width: number };
/** where an overlay sits on a still: its middle and size, fractions of the frame */
export type OverlayBox = { i: number; x: number; y: number; w: number; h: number; on: boolean };
/** a reaction up in the picture: its place in the scene's list, its middle and its box, tilt and all (fractions of the
 * frame), and its size (its longer side in px) as planned and as it's drawn */
export type ReactionBox = { i: number; x: number; y: number; w: number; h: number; px?: number; size?: number };
export type Still = { url: string; at: number; end: number; bar_sec: number; overlays: OverlayBox[]; reactions?: ReactionBox[]; ms: number };
export type VoiceSpectrum = { lo: number; hi: number; db: number[]; seconds: number; env: number[] };

/** The browser's decoding of one file: float32 stereo at 48 kHz, only `windows` of it laid end to
 *  end (the whole file without). Null when the browser can't (AIFF in Chrome): fltut reads those. */
async function decode(bytes: ArrayBuffer, windows: [number, number][] | null): Promise<Float32Array | null> {
  let buf: AudioBuffer;
  try {
    buf = await new OfflineAudioContext(2, 1, SR).decodeAudioData(bytes);
  } catch {
    return null;
  }
  const spans = windows ?? [[0, buf.length]];
  const total = spans.reduce((n, [a, b]) => n + (b - a), 0);
  const out = new Float32Array(total * 2);
  const l = buf.getChannelData(0);
  const r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const g = buf.numberOfChannels > 1 ? 1 : MONO_GAIN;
  let o = 0;
  for (const [a, b] of spans) {
    const hi = Math.min(b, buf.length);
    for (let i = a; i < hi; i++) {
      out[2 * (o + i - a)] = l[i] * g;
      out[2 * (o + i - a) + 1] = r[i] * g;
    }
    o += b - a;
  }
  return out;
}

/** seconds t0..t1 of a WAV as a WAV of its own, reading only its header and those bytes (a master
 *  export is a few hundred MB decoded); null if it isn't a WAV this can cut */
async function wavSlice(file: Blob, t0: number, t1: number): Promise<Blob | null> {
  const bytes = async (a: number, n: number) => new DataView(await file.slice(a, a + n).arrayBuffer());
  const tag = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  const head = await bytes(0, 12);
  if (head.byteLength < 12 || tag(head, 0) !== "RIFF" || tag(head, 8) !== "WAVE") return null;
  let at = 12;
  let fmt: DataView | null = null;
  let data: [number, number] | null = null;
  while (at + 8 <= file.size && !(fmt && data)) {
    const h = await bytes(at, 8);
    const size = h.getUint32(4, true);
    if (tag(h, 0) === "fmt ") fmt = await bytes(at + 8, size);
    else if (tag(h, 0) === "data") data = [at + 8, Math.min(size, file.size - at - 8)];
    at += 8 + size + (size & 1);
  }
  if (!fmt || !data || fmt.byteLength < 16) return null;
  const rate = fmt.getUint32(4, true);
  const align = fmt.getUint16(12, true);
  if (!rate || !align) return null;
  const frames = Math.floor(data[1] / align);
  const s0 = Math.max(0, Math.min(frames, Math.round(t0 * rate)));
  const s1 = Math.max(s0, Math.min(frames, Math.round(t1 * rate)));
  const n = (s1 - s0) * align;
  const fmtLen = fmt.byteLength + (fmt.byteLength & 1);
  const out = new DataView(new ArrayBuffer(20 + fmtLen + 8));
  const put = (o: number, t: string) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  put(0, "RIFF");
  out.setUint32(4, 4 + 8 + fmtLen + 8 + n, true);
  put(8, "WAVE");
  put(12, "fmt ");
  out.setUint32(16, fmt.byteLength, true);
  new Uint8Array(out.buffer, 20, fmt.byteLength).set(new Uint8Array(fmt.buffer, fmt.byteOffset, fmt.byteLength));
  put(20 + fmtLen, "data");
  out.setUint32(24 + fmtLen, n, true);
  return new Blob([out.buffer, file.slice(data[0] + s0 * align, data[0] + s1 * align)], { type: "audio/wav" });
}

// ------------------------------------------------------------------------------------------ kept files
// a video overlay's frames, as overlays.py keeps them (VIDEO_SECONDS, VIDEO_FPS, VIDEO_SIDE), a bit smaller
const VIDEO_SECONDS = 12;
const VIDEO_FPS = 24;
const VIDEO_SIDE = 640;

/** whether a frame has see-through parts (a .webm or .mov with alpha): those frames are kept as PNG */
function seeThrough(c: HTMLCanvasElement | OffscreenCanvas): boolean {
  const g = c.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!g) return false;
  const a = g.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < a.length; i += 4 * 7) if (a[i] < 250) return true;
  return false;
}

type MascotFile = { name: string; data: ArrayBuffer } | null;
let mascot: Promise<MascotFile> | null = null;
/** your own mascot, kept in this browser for every project */
export const mascotFile = () => (mascot ??= kept.get<MascotFile>("mascot").then((m) => m ?? null));
async function setMascotFile(m: MascotFile) {
  mascot = Promise.resolve(m);
  if (m) await kept.put("mascot", m);
  else await kept.del("mascot");
}

// ------------------------------------------------------------------------------------------ live clip
/** A preview clip that plays while it's drawn (as the Mac app's StreamPlayer): its MP4 comes in
 *  fragments as the parts are joined, in order, and the browser's own player takes each as it
 *  comes (Media Source Extensions: Chrome and Edge, on Windows too). Hand `url` to a <video>. */
export class LiveClip {
  readonly url: string;
  readonly seconds: number;
  /** frames drawn so far, and how many a second */
  drawn = 0;
  rate = 0;
  /** every part is drawn (the last of it is on its way in) */
  ending = false;
  /** the player has the whole clip */
  done = false;
  /** the player turned it down (or it was stopped): the finished clip is played instead */
  failed = false;
  /** the first frame that's slower to draw, if there is one (the intro's drop: the hook before it
   *  draws quickly). How fast it draws says little till a part past it is done. */
  slowFrom = Infinity;
  private slowSeen = false;
  private media = new MediaSource();
  private sb: SourceBuffer | null = null;
  private queue: Uint8Array[] = [];

  static can(mime: string): boolean {
    return typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(mime);
  }

  constructor(mime: string, readonly frames: number, readonly fps: number) {
    this.seconds = frames / fps;
    this.url = URL.createObjectURL(this.media);
    this.media.addEventListener(
      "sourceopen",
      () => {
        try {
          const sb = this.media.addSourceBuffer(mime);
          this.media.duration = this.seconds;
          sb.addEventListener("updateend", () => this.pump());
          sb.addEventListener("error", () => this.fail());
          this.sb = sb;
          this.pump();
        } catch {
          this.fail();
        }
      },
      { once: true },
    );
  }

  /** seconds of it the player has, from the start */
  through(): number {
    try {
      const b = this.sb?.buffered;
      return b && b.length ? b.end(0) : 0;
    } catch {
      return 0;
    }
  }

  /** playing on from `at`, the drawing will stay ahead (with some to spare: its speed wavers) */
  ahead(at: number): boolean {
    if (this.ending) return true;
    if (this.rate <= 0 || (this.slowFrom < this.frames && !this.slowSeen)) return false;
    return (this.frames - this.drawn) / this.rate <= (this.seconds - at) * 0.85 - 0.4;
  }

  /** a part's drawn: the frames before `f1` */
  drew(f1: number) {
    if (f1 > this.slowFrom) this.slowSeen = true;
  }

  /** the next whole box of the MP4 (they come in order) */
  push(box: Uint8Array) {
    if (this.failed) return;
    this.queue.push(box);
    this.pump();
  }

  /** that was the last */
  end() {
    this.ending = true;
    this.pump();
  }

  fail() {
    this.failed = true;
    this.queue = [];
  }

  private pump() {
    const sb = this.sb;
    if (!sb || this.failed || this.done) return;
    try {
      if (sb.updating) return;
      const next = this.queue.shift();
      if (next) return sb.appendBuffer(next as Uint8Array<ArrayBuffer>);
      if (this.ending && this.media.readyState === "open") {
        this.media.endOfStream();
        this.done = true;
      }
    } catch {
      this.fail(); // (full, or the player went away)
    }
  }
}

// ------------------------------------------------------------------------------------------ session
/** One project, opened in the browser: open() reads and plans it, render() makes the video. */
export class Session {
  /** the editor's worker (the first), and the helpers drawing a preview clip */
  private workers: Py[] = [];
  /** the workers making the video: their own, so the editor keeps its worker while they work */
  private crew: Py[] = [];
  /** helpers started ahead for the next clip (see warmUp), with what they were given at the start */
  private spare: { py: Py; ready: Promise<boolean>; gen: number }[] = [];
  /** goes up when what a worker is given at the start changes (an upload, the mascot) */
  private gen = 0;
  private stopped = false;
  private uploads = new Map<string, ArrayBuffer>(); // files the page added, by their path in the renderer
  private nUploads = 0;

  constructor(private project: Project) {}

  private files(): { path: string; mtime: number }[] {
    return this.project.files.map((f) => ({ path: f.path, mtime: f.mtime }));
  }

  /** the .flp with its bytes, every audio file as an empty stand-in (found, decoded later) */
  private async standIns() {
    const flp = this.project.files.find((f) => f.path === this.project.flp)!;
    const data = await flp.file.arrayBuffer();
    return {
      files: this.files().map((f) => ({ ...f, data: f.path === flp.path ? data : null })),
      transfer: [data],
    };
  }

  private spawn(on: Events = {}, into: Py[] = this.workers): Py {
    const py = new Py();
    py.on = on;
    into.push(py);
    return py;
  }

  private async boot(py: Py) {
    const zip = (await fltutZip()).slice(0);
    await py.call("boot", { zip }, [zip]);
    const { files, transfer } = await this.standIns();
    await py.call("files", { files }, transfer);
    if (this.uploads.size) {
      const up = [...this.uploads].map(([path, data]) => ({ path, data: data.slice(0) }));
      await py.call("upload", { files: up }, up.map((u) => u.data));
    }
    const m = await mascotFile();
    if (m) await py.call("mascot", { name: m.name, data: m.data.slice(0) });
  }

  /** read the project and suggest the video (scenes from the drop). type: the kind of video
   *  (tutorial, buildup, showcase) */
  async open(onProgress: (p: Progress) => void, type?: string): Promise<{ info: Info; plan: Plan }> {
    onProgress({ stage: "loading" });
    const py = this.spawn();
    await this.boot(py);
    this.check();
    onProgress({ stage: "reading" });
    const out = await py.call<{ info: Info; plan: Plan }>("open", { project: this.project.flp, fps: FPS, kind: type });
    this.check();
    this.info = out.info;
    return out;
  }

  private info: Info | null = null;

  /** bars a..b of the song, to hear in the section picker: straight from your master export when
   *  it's a WAV (only those bytes are read), else the worker mixes them (decoding just those bars) */
  section(plan: Plan, a: number, b: number, onLoading?: (p: Progress | null) => void): Promise<string> {
    const spb = this.info?.sec_per_bar ?? 2;
    const master = this.info?.master;
    const file = master ? this.project.files.find((f) => f.path === master)?.file : undefined;
    return (async () => {
      if (file && /\.wav$/i.test(master!)) {
        const cut = await wavSlice(file, a * spb, b * spb).catch(() => null);
        if (cut) return URL.createObjectURL(cut);
      }
      return this.lock(async () => {
        const listen = { ...plan, listen: [a, b] } as Plan;
        await this.prepare(listen, onLoading);
        const r = await this.workers[0].call<{ data: ArrayBuffer }>("section", { plan: listen, a, b });
        return URL.createObjectURL(new Blob([r.data], { type: "audio/wav" }));
      });
    })();
  }

  /** the plan again, its scenes from `section` ([first bar, end bar)) for that kind of video; keep: the
   *  scenes you have and the part they came from, kept as you made them (plan.carry) */
  async replan(section: [number, number], type?: string, keep?: { section: [number, number]; scenes: Dict[] }): Promise<Plan> {
    return this.workers[0].call<Plan>("plan", { project: this.project.flp, section, fps: FPS, kind: type, keep });
  }

  private urls = new Map<string, Promise<string>>();

  /** a file the renderer has (a voice line in the bundle, the project's audio, an upload), as a URL
   *  the page can play or show */
  url(path: string): Promise<string> {
    let u = this.urls.get(path);
    if (!u) {
      u = (async () => {
        const up = this.uploads.get(path);
        const f = this.project.files.find((x) => x.path === path);
        const data = up ? up.slice(0) : f ? await f.file.arrayBuffer() : (await this.workers[0].call<{ data: ArrayBuffer }>("read", { path })).data;
        return URL.createObjectURL(new Blob([data]));
      })();
      u.catch(() => this.urls.delete(path));
      this.urls.set(path, u);
    }
    return u;
  }

  /** a file of the page's (a voice line, a picture) for the renderer; returns its path there */
  async upload(name: string, file: Blob): Promise<string> {
    const path = this.newPath(name);
    await this.add([[path, await file.arrayBuffer()]]);
    return path;
  }

  private newPath(name: string) {
    return `/uploads/${this.nUploads++}/${name.replace(/[\\/]/g, "_")}`;
  }

  /** files for the renderer: kept here (for workers to come), in the first worker, and in this browser */
  private async add(files: [string, ArrayBuffer][]) {
    this.gen++;
    for (const [path, data] of files) {
      this.uploads.set(path, data);
      void kept.put(`upload:${this.project.name}:${path}`, data);
    }
    const up = files.map(([path, data]) => ({ path, data: data.slice(0) }));
    await this.workers[0].call("upload", { files: up }, up.map((u) => u.data));
  }

  /** the files added to this project on an earlier visit (a plan kept in this browser points at them) */
  async restoreUploads(): Promise<void> {
    const prefix = `upload:${this.project.name}:`;
    const got: [string, ArrayBuffer][] = [];
    for (const key of await kept.keys(prefix)) {
      const data = await kept.get<ArrayBuffer>(key);
      if (!data) continue;
      const path = key.slice(prefix.length);
      got.push([path, data]);
      const n = parseInt(path.split("/")[2] ?? "", 10);
      if (n >= this.nUploads) this.nUploads = n + 1;
    }
    if (!got.length) return;
    this.gen++;
    for (const [path, data] of got) this.uploads.set(path, data);
    const up = got.map(([path, data]) => ({ path, data: data.slice(0) }));
    await this.workers[0].call("upload", { files: up }, up.map((u) => u.data));
  }

  /** forget the files added to this project (starting over) */
  async forgetUploads(): Promise<void> {
    for (const key of await kept.keys(`upload:${this.project.name}:`)) await kept.del(key);
  }

  /** a GIF, picture or video for an overlay. A video is read here into small frames (its first
   *  seconds, as the Mac app keeps them), JPEG or PNG end to end, that fltut/web.py draws from. */
  async uploadOverlay(name: string, file: Blob): Promise<string> {
    if (!/\.(mp4|mov|m4v|webm|mkv)$/i.test(name)) return this.upload(name, file);
    const { Input, BlobSource, ALL_FORMATS, CanvasSink } = await mediabunny();
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("There's no video in that file.");
    if (!(await track.canDecode())) throw new Error("This browser can't play that video. Try an .mp4.");
    const t0 = await track.getFirstTimestamp();
    const secs = Math.min(VIDEO_SECONDS, Math.max(0.1, (await track.computeDuration()) - t0));
    const stats = await track.computePacketStats(120);
    const fps = Math.min(VIDEO_FPS, stats.averagePacketRate || 30);
    const k = Math.min(1, VIDEO_SIDE / Math.max(track.displayWidth, track.displayHeight));
    const width = Math.max(2, Math.round(track.displayWidth * k));
    const height = Math.max(2, Math.round(track.displayHeight * k));
    const sink = new CanvasSink(track, { width, height, fit: "fill", alpha: true });
    const n = Math.max(1, Math.floor(secs * fps));
    const parts: Uint8Array[] = [];
    let png: boolean | null = null;
    for await (const wc of sink.canvasesAtTimestamps(Array.from({ length: n }, (_, i) => t0 + i / fps))) {
      if (!wc) continue;
      const c = wc.canvas;
      png ??= seeThrough(c);
      const type = png ? "image/png" : "image/jpeg";
      const blob =
        "convertToBlob" in c
          ? await c.convertToBlob({ type, quality: 0.85 })
          : await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("couldn't read a frame"))), type, 0.85));
      parts.push(new Uint8Array(await blob.arrayBuffer()));
    }
    if (!parts.length) throw new Error("Couldn't read that video.");
    const offsets = [0];
    for (const p of parts) offsets.push(offsets[offsets.length - 1] + p.length);
    const pack = new Uint8Array(offsets[offsets.length - 1]);
    parts.forEach((p, i) => pack.set(p, offsets[i]));
    const meta = { offsets, starts: parts.map((_, i) => i / fps), length: parts.length / fps };
    const path = this.newPath(name);
    await this.add([
      [path, new Uint8Array([0]).buffer], // stands in for the video (fltut checks it's there)
      [path + ".frames", pack.buffer],
      [path + ".frames.json", new TextEncoder().encode(JSON.stringify(meta)).buffer as ArrayBuffer],
    ]);
    return path;
  }

  /** a small picture of a file: a picture itself, a video's first frame */
  async thumb(path: string): Promise<string> {
    const meta = this.uploads.get(path + ".frames.json");
    const pack = this.uploads.get(path + ".frames");
    if (meta && pack) {
      const m = JSON.parse(new TextDecoder().decode(meta)) as { offsets: number[] };
      return URL.createObjectURL(new Blob([pack.slice(m.offsets[0], m.offsets[1])]));
    }
    return this.url(path);
  }

  /** your own mascot (for every project, kept in this browser), or Ziova again with null */
  async setMascot(file: File | null): Promise<void> {
    const m = file ? { name: file.name.replace(/[\\/]/g, "_"), data: await file.arrayBuffer() } : null;
    await setMascotFile(m);
    this.gen++;
    for (const w of this.workers) await w.call("mascot", m ? { name: m.name, data: m.data.slice(0) } : { name: null, data: null });
  }

  private check() {
    if (this.stopped) throw new Error("stopped");
  }

  /** the browser decodes `needs` into worker `py` (the song's files only inside its windows);
   *  returns the whole files (samples, voice line) as given, for other workers */
  /** every whole file decoded so far (samples, voice lines), for helpers drawing a quick clip */
  private wholeFiles = new Map<string, Decoded>();
  private wholes(): Decoded[] {
    return [...this.wholeFiles.values()];
  }

  private async feed(py: Py, needs: Needs, onEach?: (done: number, total: number) => void): Promise<Decoded[]> {
    const bytesOf = new Map(this.project.files.map((f) => [f.path, f.file]));
    const whole: Decoded[] = [];
    const jobs = [...needs.song.map((p) => [p, true] as const), ...needs.whole.map((p) => [p, false] as const)];
    let done = 0;
    for (const [path, song] of jobs) {
      this.check();
      const up = this.uploads.get(path);
      const src = bytesOf.get(path);
      const bytes = up ? up.slice(0) : src ? await src.arrayBuffer() : (await py.call<{ data: ArrayBuffer }>("read", { path })).data;
      const pcm = await decode(bytes, song ? needs.windows : null);
      if (pcm) {
        if (!song) whole.push({ path, data: pcm.buffer.slice(0) as ArrayBuffer, raw: false });
        if (!song) this.wholeFiles.set(path, whole[whole.length - 1]);
        await py.call("decoded", { items: [{ path, data: pcm.buffer }] }, [pcm.buffer]);
      } else if (src || up) {
        // the browser can't (AIFF in Chrome): fltut reads the file itself
        const raw = up ? up.slice(0) : await src!.arrayBuffer();
        if (!song) whole.push({ path, data: raw.slice(0), raw: true });
        if (!song) this.wholeFiles.set(path, whole[whole.length - 1]);
        await py.call("files", { files: [{ path, data: raw, mtime: 0 }] }, [raw]);
      }
      onEach?.(++done, jobs.length);
    }
    return whole;
  }

  // ---------------------------------------------------------------------------------- preview
  // The first worker also answers the editor (fltut/web.py "the editor's preview"): it keeps the
  // plan's audio decoded, and draws a still of a scene, mixes the soundtrack, plays a sound alone.
  // One thing at a time here (the video itself is made by workers of its own).
  private queue: Promise<unknown> = Promise.resolve();

  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  /** decode what `plan` plays (every scene, left out or not), unless the worker has it already */
  private async prepare(plan: Plan, onLoading?: (p: Progress | null) => void) {
    const py = this.workers[0];
    const needs = await py.call<Needs>("prepare", { plan });
    if (!needs.song.length && !needs.whole.length) return;
    try {
      onLoading?.({ stage: "decoding", done: 0, total: needs.song.length + needs.whole.length });
      await this.feed(py, needs, (done, total) => onLoading?.({ stage: "decoding", done, total }));
    } catch (e) {
      await py.call("free").catch(() => {}); // half decoded: start again next time
      throw e;
    } finally {
      onLoading?.(null);
    }
  }

  /** a picture of one scene (or the hook) at a moment, as the Mac app's live preview draws it */
  still(plan: Plan, req: StillRequest, onLoading?: (p: Progress | null) => void): Promise<Still> {
    return this.lock(async () => {
      await this.prepare(plan, onLoading);
      const top = Object.fromEntries(Object.entries(plan).filter(([k]) => k !== "scenes"));
      const r = await this.workers[0].call<Omit<Still, "url"> & { data: ArrayBuffer; path: string }>("still", {
        req: { ...req, plan: top },
      });
      const { data, ...meta } = r;
      this.warmUp();
      return { ...meta, url: URL.createObjectURL(new Blob([data], { type: "image/jpeg" })) };
    });
  }

  /** the video's sound, mixed, and when each scene starts in it */
  soundtrack(plan: Plan, onLoading?: (p: Progress | null) => void): Promise<{ url: string; starts: number[]; seconds: number }> {
    return this.lock(async () => {
      await this.prepare(plan, onLoading);
      const r = await this.workers[0].call<{ data: ArrayBuffer; starts: number[]; seconds: number }>("soundtrack", { plan });
      return { url: URL.createObjectURL(new Blob([r.data], { type: "audio/wav" })), starts: r.starts, seconds: r.seconds };
    });
  }

  /** one sound on its own, from `bar` (or where it plays nearest it) */
  sound(plan: Plan, channel: number, bar: number, onLoading?: (p: Progress | null) => void): Promise<string> {
    return this.lock(async () => {
      await this.prepare(plan, onLoading);
      const r = await this.workers[0].call<{ data: ArrayBuffer }>("sound", { plan, channel, bar });
      return URL.createObjectURL(new Blob([r.data], { type: "audio/wav" }));
    });
  }

  /** the voice line decoded, without the rest of the plan's audio */
  private async voiceReady(plan: Plan) {
    const py = this.workers[0];
    const path = await py.call<string | null>("voiceFile", { plan });
    if (!path) throw new Error("No voice line for this hook.");
    const whole = await py.call<string[]>("missing", { paths: [path] });
    if (whole.length) await this.feed(py, { song: [], whole, windows: [] });
  }

  /** the voice line with its effects, as the video plays it */
  voice(plan: Plan): Promise<string> {
    return this.lock(async () => {
      await this.voiceReady(plan);
      const r = await this.workers[0].call<{ data: ArrayBuffer }>("voice", { plan });
      return URL.createObjectURL(new Blob([r.data], { type: "audio/wav" }));
    });
  }

  /** the voice line's spectrum going into the EQ, its length and loudness */
  voiceSpectrum(plan: Plan): Promise<VoiceSpectrum> {
    return this.lock(async () => {
      await this.voiceReady(plan);
      return this.workers[0].call<VoiceSpectrum>("voiceSpectrum", { plan });
    });
  }

  stop() {
    this.stopped = true;
    for (const w of [...this.workers, ...this.crew, ...this.spare.map((s) => s.py)]) w.kill();
    this.workers = [];
    this.crew = [];
    this.spare = [];
  }

  /** start the helpers the next clip will use, in the background (none while the video's being
   *  made: its workers have the computer) */
  private warmUp() {
    if (this.stopped || this.rendering) return;
    this.dropSpares((s) => s.gen !== this.gen);
    while (this.spare.length < spareCount()) {
      const py = new Py();
      const ready = this.boot(py).then(
        () => true,
        () => (py.kill(), false),
      );
      this.spare.push({ py, ready, gen: this.gen });
    }
  }

  private dropSpares(which: (s: { gen: number }) => boolean = () => true) {
    for (const s of this.spare.filter(which)) s.py.kill();
    this.spare = this.spare.filter((s) => !which(s));
  }

  /** make the video: an MP4 (H.264 + AAC), 1080x1920 at 60 fps. It's made by workers of its own,
   *  not behind the editor's: the preview, listening and editing go on while it's made. */
  render(plan: Plan, onProgress: (p: Progress) => void): Promise<Blob> {
    const me = { cancelled: false };
    this.rendering = me;
    this.dropSpares(); // (their memory goes to the video's workers)
    const crew: Py[] = [];
    this.crew = crew;
    return (async () => {
      try {
        return await this.make(plan, onProgress, me, crew);
      } catch (e) {
        if (me.cancelled || this.stopped) throw new Error("stopped");
        throw e;
      } finally {
        for (const w of crew) w.kill();
        if (this.crew === crew) this.crew = [];
        if (this.rendering === me) this.rendering = null;
      }
    })();
  }

  private rendering: { cancelled: boolean } | null = null;

  /** stop the video being made; the project stays open */
  cancelRender() {
    if (!this.rendering) return;
    this.rendering.cancelled = true;
    for (const w of this.crew) w.kill();
  }

  private async make(plan: Plan, onProgress: (p: Progress) => void, me: { cancelled: boolean }, crew: Py[]): Promise<Blob> {
    const stopped = () => {
      this.check();
      if (me.cancelled) throw new Error("stopped");
    };
    onProgress({ stage: "decoding" });
    // a worker of its own to build the video, and the helpers, all loading at once (one fewer
    // helper when memory's short: the editor's worker stays loaded beside them)
    const on: Events = {};
    const builder = this.spawn(on, crew);
    const booting = this.boot(builder);
    const helpers = this.helpers(on, crew, workerCount() - (deviceMemory() < 8 ? 2 : 1));
    await booting;
    stopped();
    const needs = await builder.call<Needs>("needs", { plan });
    stopped();

    // 1. the audio, decoded by the browser
    onProgress({ stage: "decoding", done: 0, total: needs.song.length + needs.whole.length });
    // samples and the voice line (small) are kept for the other workers; the song's stems aren't needed there
    const whole = await this.feed(builder, needs, (done, total) => onProgress({ stage: "decoding", done, total }));

    // 2. the scenes, and the video's sound, built once
    stopped();
    onProgress({ stage: "building" });
    const built = await builder.call<Built>("build", { plan });
    stopped();

    const blob = await this.film(plan, built, built.nframes, whole, on, builder, helpers, FULL, onProgress, me);
    onProgress({ stage: "done" });
    return blob;
  }

  private clipping: { cancelled: boolean } | null = null;

  /** a quick clip for the preview to play: one scene, or the hook into the drop (`plan` has just
   *  that), 720p at 30 fps, made from the audio the preview has decoded already. `seconds`, if
   *  given, cuts it short. `onLive` gets it to play while it's drawn, once the drawing starts
   *  (where the browser can: else only the finished clip comes). */
  clip(plan: Plan, seconds: number | null, onProgress: (p: Progress) => void, onLive?: (c: LiveClip) => void): Promise<Blob> {
    const me = { cancelled: false };
    this.clipping = me;
    return this.lock(async () => {
      if (me.cancelled) throw new Error("stopped");
      await this.prepare(plan, (p) => p && onProgress(p));
      if (me.cancelled) throw new Error("stopped");
      const builder = this.workers[0];
      const on: Events = {};
      // while the video's being made its workers have the computer: the clip is drawn by this one
      const helpers = this.rendering ? [] : this.takeSpares(on);
      try {
        onProgress({ stage: "building" });
        const built = await builder.call<Built>("build", { plan, keep: true });
        const nframes = seconds ? Math.min(built.nframes, Math.ceil(seconds * built.fps)) : built.nframes;
        return await this.film(plan, built, nframes, this.wholes(), on, builder, helpers, QUICK, onProgress, me, onLive);
      } finally {
        for (const w of this.workers.slice(1)) w.kill();
        this.workers = [builder];
        await builder.call("drop").catch(() => {});
        if (this.clipping === me) this.clipping = null;
        this.warmUp(); // (fresh ones: the used ones hold this clip's sounds)
      }
    });
  }

  /** stop making the clip: no more parts are handed out (the one being drawn finishes) */
  cancelClip() {
    if (!this.clipping) return;
    this.clipping.cancelled = true;
    for (const w of this.workers.slice(1)) w.kill();
  }

  /** the clip's helpers: the spares started ahead, else two started now (more, starting at once,
   *  slow each other down more than they help a clip this short) */
  private takeSpares(on: Events): Promise<Py>[] {
    this.dropSpares((s) => s.gen !== this.gen);
    const taken = this.spare;
    this.spare = [];
    if (!taken.length) return this.helpers(on, this.workers, Math.min(2, workerCount() - 1));
    return taken.map((s) => {
      s.py.on = on;
      this.workers.push(s.py);
      return s.ready.then((ok) => {
        if (!ok) throw new Error("a helper didn't start");
        return s.py;
      });
    });
  }

  /** `n` more workers (into `into`), loading while the first gets the scenes ready */
  private helpers(on: Events, into: Py[], n: number): Promise<Py>[] {
    const booted = Array.from({ length: Math.max(0, n) }, () => {
      const h = this.spawn(on, into);
      return this.boot(h).then(() => h);
    });
    booted.forEach((p) => p.catch(() => {}));
    return booted;
  }

  /** the picture, drawn in parts by every worker, and the sound: an MP4 */
  private async film(
    plan: Plan,
    built: Built,
    nframes: number,
    whole: Decoded[],
    on: Events,
    builder: Py,
    booted: Promise<Py>[],
    shape: Shape,
    onProgress: (p: Progress) => void,
    clip?: { cancelled: boolean },
    onLive?: (c: LiveClip) => void,
  ): Promise<Blob> {
    const config = await videoConfig(shape);
    const fps = built.fps;
    const going = () => {
      this.check();
      if (clip?.cancelled) throw new Error("stopped");
    };
    let doneFrames = 0;
    const chunks = new Map<number, ChunkMsg[]>();
    let tDraw = performance.now();
    on.chunk = (c: ChunkMsg) => {
      const list = chunks.get(c.part) ?? [];
      list.push(c);
      chunks.set(c.part, list);
    };
    let live: LiveClip | null = null;
    on.progress = (n: number) => {
      doneFrames += n;
      const rate = doneFrames / ((performance.now() - tDraw) / 1000);
      if (live) {
        live.drawn = doneFrames;
        live.rate = rate;
      }
      onProgress({ stage: "drawing", done: doneFrames, total: nframes, eta: rate > 0 ? (nframes - doneFrames) / rate : undefined });
    };
    builder.on = on;

    // the MP4: the soundtrack goes in now, the picture as its parts come in, in order. A clip to play
    // while it's drawn comes in fragments, each handed to the player as it's done.
    const { AudioSample, AudioSampleSource, BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, canEncodeAudio } =
      await mediabunny();
    const aac = await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: SR, bitrate: 256_000 });
    const mime = `video/mp4; codecs="${config.codec}, ${aac ? "mp4a.40.2" : "opus"}"`;
    if (onLive && LiveClip.can(mime)) live = new LiveClip(mime, nframes, fps);
    const box = (d: Uint8Array) => live?.push(d.slice());
    const endKey = !!live; // (each part ends on a keyframe too: its piece of the MP4 is out as soon as it's drawn)
    const output = new Output({
      format: new Mp4OutputFormat(
        live
          ? { fastStart: "fragmented", minimumFragmentDuration: 0.3, onFtyp: box, onMoov: box, onMoof: box, onMdat: box }
          : { fastStart: "in-memory" },
      ),
      target: new BufferTarget(),
    });
    const video = new EncodedVideoPacketSource("avc");
    output.addVideoTrack(video, { frameRate: fps });
    const audio = new AudioSampleSource({ codec: aac ? "aac" : "opus", bitrate: aac ? 256_000 : 192_000 });
    output.addAudioTrack(audio);
    await output.start();
    const track = new Float32Array(built.track);
    const samples = Math.min(track.length / 2, Math.round((nframes / fps) * SR));
    for (let s = 0; s < samples; s += SR) {
      const n = Math.min(SR, samples - s);
      const sample = new AudioSample({
        data: track.subarray(2 * s, 2 * (s + n)),
        format: "f32",
        numberOfChannels: 2,
        sampleRate: SR,
        timestamp: s / SR,
      });
      await audio.add(sample);
      sample.close();
    }
    audio.close();

    // the picture: parts of ~2 s, dealt to whichever worker is free
    const nparts = Math.max(1, Math.round(nframes / (fps * (shape === QUICK ? CLIP_PART_SECONDS : PART_SECONDS))));
    const bounds = Array.from({ length: nparts + 1 }, (_, i) => Math.round((i * nframes) / nparts));
    let nextPart = 0;
    let nextJoin = 0;
    const finished = new Set<number>();
    let allDrawn = () => {};
    const drawn = new Promise<void>((res) => (allDrawn = res));
    let first: VideoDecoderConfig | null = null;
    let firstDesc = "";
    let joining = Promise.resolve();
    const join = () =>
      (joining = joining.then(async () => {
        while (finished.has(nextJoin)) {
          for (const c of chunks.get(nextJoin) ?? []) {
            let meta: EncodedVideoChunkMetadata | undefined;
            if (c.config) {
              const desc = c.config.description ? hex(c.config.description) : "";
              if (!first) {
                first = { ...c.config, description: c.config.description };
                firstDesc = desc;
                meta = { decoderConfig: first };
              } else if (desc !== firstDesc) {
                throw new Error("The video parts came out different. Try again in Chrome or Edge.");
              }
            }
            const pkt = new EncodedPacket(
              new Uint8Array(c.data),
              c.key ? "key" : "delta",
              c.timestamp / 1e6,
              (c.duration ?? 1e6 / fps) / 1e6,
            );
            await video.add(pkt, meta);
          }
          chunks.delete(nextJoin);
          nextJoin++;
        }
      }));
    const done = (k: number) => {
      finished.add(k);
      live?.drew(bounds[k + 1]);
      join();
      if (finished.size === nparts) allDrawn();
    };

    const draw = async (py: Py) => {
      await py.call("encoder", { config });
      while (nextPart < nparts) {
        going();
        const k = nextPart++;
        await py.call("part", { part: k, f0: bounds[k], f1: bounds[k + 1], fps, endKey });
        done(k);
      }
    };

    tDraw = performance.now();
    onProgress({ stage: "drawing", done: 0, total: nframes });
    if (live) onLive?.(live);
    try {
      let over = false;
      const runs: Promise<void>[] = [draw(builder)];
      const memo = built.memo;
      for (const b of booted) {
        runs.push(
          b
            .then(async (h) => {
              if (nextPart >= nparts) return;
              // the decoded samples and voice line (small), then the scenes from the shared sounds
              const items = whole.filter((w) => !w.raw).map((w) => ({ path: w.path, data: w.data.slice(0) }));
              const raws = whole.filter((w) => w.raw).map((w) => ({ path: w.path, data: w.data.slice(0), mtime: 0 }));
              if (items.length) await h.call("decoded", { items }, items.map((i) => i.data));
              if (raws.length) await h.call("files", { files: raws }, raws.map((i) => i.data));
              const m = memo.slice(0);
              await h.call("build", { plan, memo: m }, [m]);
              await draw(h);
            })
            .catch((e) => {
              // a helper that couldn't start (out of memory, say) just leaves its parts to the others
              if (over) return;
              if (this.stopped || clip?.cancelled) throw e;
              console.warn("flipbook: a worker dropped out:", e);
            }),
        );
      }
      // every part drawn (helpers still starting up aren't waited for), or every worker done
      await Promise.race([Promise.all(runs), drawn]);
      over = true;
      if (nextJoin < nparts) {
        // parts a dropped worker had taken: draw them on the builder
        for (let k = 0; k < nparts; k++) {
          if (finished.has(k)) continue;
          going();
          chunks.delete(k);
          await builder.call("part", { part: k, f0: bounds[k], f1: bounds[k + 1], fps, endKey });
          done(k);
        }
      }
      await join();
      going();

      onProgress({ stage: "joining" });
      video.close();
      await output.finalize();
    } catch (e) {
      live?.fail();
      throw e;
    }
    live?.end();
    return new Blob([(output.target as MB.BufferTarget).buffer!], { type: "video/mp4" });
  }
}

type Built = { nframes: number; fps: number; total: number; memo: ArrayBuffer; track: ArrayBuffer };

function hex(b: ArrayBuffer): string {
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}
