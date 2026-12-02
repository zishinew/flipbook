/* Flipbook in the browser: the page side. Workers (public/flipbook-worker.js) run the renderer with
   Pyodide; this file feeds them the project, decodes the audio (the browser does what ffmpeg does on
   the Mac), deals out the video in parts, and joins the parts with the soundtrack into an MP4.
   Nothing is uploaded: the files stay on this computer. Works the same on Windows (Chrome, Edge). */
import { unzipSync } from "fflate";
import type * as MB from "mediabunny";

// the MP4 muxer, its own build served as is (public/vendor, from scripts/web-assets.mjs)
let muxer: Promise<typeof MB> | null = null;
const MUXER_URL = "/vendor/mediabunny.mjs";
const mediabunny = () => (muxer ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ MUXER_URL) as Promise<typeof MB>);

const SR = 48000;
const W = 1080;
const H = 1920;
const FPS = 60;
const PART_SECONDS = 2;
const MONO_GAIN = Math.SQRT1_2; // a mono file in stereo, as ffmpeg (so the Mac app) makes it
const AUDIO = /\.(wav|mp3|flac|ogg|aif|aiff|m4a)$/i; // fltut's AUDIO_EXT
const ROOT = "/work";

export type ProjectFile = { path: string; file: Blob; mtime: number };

export type Project = {
  name: string;
  flp: string; // its path in the renderer
  files: ProjectFile[];
};

export type Scene = { title: string; on: boolean };

/** The plan, as the page shows it. Bars count from 0; a section is [first bar, end bar). */
export type Summary = {
  name: string;
  tempo: number;
  bars: number;
  busy: number[]; // tracks playing, per bar
  section: [number, number];
  suggested: [number, number];
  scenes: Scene[];
  hook: string;
  credits: string;
  voices: string[]; // what the voice lines say
  stems: number;
  samples: number;
  missing: string[];
};

/** What the page changes: the hook, the credits, and which scenes are in. */
export type Edits = { hook: string; credits: string; on: boolean[] };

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

/** The voice line that says this hook, as fltut/web.py voice_for finds it: the line itself, one
 *  ending the same way, or the longest one the hook starts with ("how to make beats like slayr"). */
export function voiceFor(hook: string, voices: string[]): string | null {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const h = norm(hook);
  if (!h) return null;
  const exact = voices.find((v) => v === h) ?? voices.find((v) => v.endsWith(h) || h.endsWith(v));
  if (exact) return exact;
  return voices.filter((v) => h.startsWith(v + " ")).sort((x, y) => y.length - x.length)[0] ?? null;
}

// ------------------------------------------------------------------------------------------ support
export function unsupported(): string | null {
  if (typeof window === "undefined") return null;
  if (!("VideoEncoder" in window) || !("VideoFrame" in window)) return "browser";
  if (!("OfflineAudioContext" in window) || !("Worker" in window)) return "browser";
  return null;
}

const CODECS = ["avc1.64002a", "avc1.4d002a", "avc1.42002a"]; // High, Main, Baseline at level 4.2

/** An H.264 setup this browser can encode 1080×1920 at 60 fps with. Software first: every worker
 *  then makes the same stream headers, so their parts join into one file. */
async function videoConfig(): Promise<VideoEncoderConfig> {
  for (const hardwareAcceleration of ["prefer-software", "no-preference"] as const) {
    for (const codec of CODECS) {
      const config: VideoEncoderConfig = {
        codec,
        width: W,
        height: H,
        framerate: FPS,
        bitrate: 16_000_000,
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
      this.w.postMessage({ id, type, ...args }, transfer);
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

function workerCount(): number {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  return Math.max(1, Math.min(cores - 1, 6, Math.floor(mem / 2)));
}

let bundle: Promise<ArrayBuffer> | null = null;
const fltutZip = () => (bundle ??= fetch("/fltut.zip", { cache: "no-cache" }).then((r) => r.arrayBuffer()));

// ------------------------------------------------------------------------------------------ audio
type PlanScene = { kind: string; title: string; audio?: unknown; subtitle?: string; intro_text?: string; skip?: boolean };
type Plan = Record<string, unknown> & { scenes: PlanScene[]; missing_samples?: string[]; web: Record<string, unknown> };
type Needs = { song: string[]; whole: string[]; windows: [number, number][] };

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

// ------------------------------------------------------------------------------------------ session
/** One project, opened in the browser: open() reads and plans it, render() makes the video. */
export class Session {
  private workers: Py[] = [];
  private stopped = false;
  private plan: Plan | null = null;
  private needs: Needs | null = null;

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

  private spawn(on: Events = {}): Py {
    const py = new Py();
    py.on = on;
    this.workers.push(py);
    return py;
  }

  private async boot(py: Py) {
    const zip = (await fltutZip()).slice(0);
    await py.call("boot", { zip }, [zip]);
    const { files, transfer } = await this.standIns();
    await py.call("files", { files }, transfer);
  }

  /** read the project and suggest the video (scenes from the drop) */
  async open(onProgress: (p: Progress) => void): Promise<Summary> {
    onProgress({ stage: "loading" });
    const py = this.spawn();
    await this.boot(py);
    this.check();
    onProgress({ stage: "reading" });
    return this.replan({});
  }

  /** plan again: the scenes from `section` (the drop without one), keeping the hook and credits */
  async replan(args: { section?: [number, number]; hook?: string; credits?: string }): Promise<Summary> {
    const { plan, needs } = await this.workers[0].call<{ plan: Plan; needs: Needs }>("plan", {
      project: this.project.flp,
      fps: FPS,
      ...args,
    });
    this.check();
    this.plan = plan;
    this.needs = needs;
    const web = plan.web as Pick<Summary, "name" | "tempo" | "bars" | "busy" | "section" | "suggested" | "voices">;
    const intro = plan.scenes.find((s) => s.intro_text !== undefined);
    const credited = plan.scenes.find((s) => s.kind === "playlist" && s.audio === "mix");
    return {
      ...web,
      name: web.name || this.project.name,
      scenes: plan.scenes.map((s) => ({ title: s.title.replace(/\s*\n\s*/g, " "), on: !s.skip })),
      hook: intro?.intro_text ?? "",
      credits: credited?.subtitle ?? "",
      stems: needs.song.length,
      samples: needs.whole.filter((p) => p.startsWith(ROOT)).length,
      missing: plan.missing_samples ?? [],
    };
  }

  private check() {
    if (this.stopped) throw new Error("stopped");
  }

  stop() {
    this.stopped = true;
    for (const w of this.workers) w.kill();
    this.workers = [];
  }

  /** make the video with the page's edits: an MP4 (H.264 + AAC), 1080×1920 at 60 fps */
  async render(edits: Edits, onProgress: (p: Progress) => void): Promise<Blob> {
    const builder = this.workers[0];
    onProgress({ stage: "decoding" });
    const { plan, needs } = await builder.call<{ plan: Plan; needs: Needs }>("edit", {
      plan: this.plan,
      hook: edits.hook,
      credits: edits.credits,
      skip: edits.on.map((on) => !on),
    });
    this.check();
    this.plan = plan;
    this.needs = needs;
    const bytesOf = new Map(this.project.files.map((f) => [f.path, f.file]));
    const config = await videoConfig();

    // every other worker starts loading now, while the audio is decoded and the scenes built
    const extra = workerCount() - 1;
    let doneFrames = 0;
    const chunks = new Map<number, ChunkMsg[]>();
    const onChunk = (c: ChunkMsg) => {
      const list = chunks.get(c.part) ?? [];
      list.push(c);
      chunks.set(c.part, list);
    };
    let nframes = 0;
    let tDraw = performance.now();
    const onFrames = (n: number) => {
      doneFrames += n;
      const rate = doneFrames / ((performance.now() - tDraw) / 1000);
      onProgress({ stage: "drawing", done: doneFrames, total: nframes, eta: rate > 0 ? (nframes - doneFrames) / rate : undefined });
    };
    builder.on = { chunk: onChunk, progress: onFrames };
    const helpers = Array.from({ length: extra }, () => this.spawn({ chunk: onChunk, progress: onFrames }));
    const booted = helpers.map((h) => this.boot(h).then(() => h));
    booted.forEach((p) => p.catch(() => {}));

    // 1. the audio, decoded by the browser
    onProgress({ stage: "decoding", done: 0, total: needs.song.length + needs.whole.length });
    // samples and the voice line (small) are kept for the other workers; the song's stems aren't needed there
    const whole: { path: string; data: ArrayBuffer; raw: boolean }[] = [];
    const jobs = [...needs.song.map((p) => [p, true] as const), ...needs.whole.map((p) => [p, false] as const)];
    let decoded = 0;
    for (const [path, song] of jobs) {
      this.check();
      const src = bytesOf.get(path);
      const bytes = src ? await src.arrayBuffer() : (await builder.call<{ data: ArrayBuffer }>("read", { path })).data;
      const pcm = await decode(bytes, song ? needs.windows : null);
      if (pcm) {
        if (!song) whole.push({ path, data: pcm.buffer.slice(0) as ArrayBuffer, raw: false });
        await builder.call("decoded", { items: [{ path, data: pcm.buffer }] }, [pcm.buffer]);
      } else if (src) {
        // the browser can't (AIFF in Chrome): fltut reads the file itself
        const raw = await src.arrayBuffer();
        if (!song) whole.push({ path, data: raw.slice(0), raw: true });
        await builder.call("files", { files: [{ path, data: raw, mtime: 0 }] }, [raw]);
      }
      onProgress({ stage: "decoding", done: ++decoded, total: jobs.length });
    }

    // 2. the scenes, and the video's sound, built once
    this.check();
    onProgress({ stage: "building" });
    const built = await builder.call<{
      nframes: number;
      fps: number;
      total: number;
      memo: ArrayBuffer;
      track: ArrayBuffer;
    }>("build", { plan });
    nframes = built.nframes;
    const fps = built.fps;

    // 3. the MP4: the soundtrack goes in now, the picture as its parts come in, in order
    const { AudioSample, AudioSampleSource, BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, canEncodeAudio } =
      await mediabunny();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const video = new EncodedVideoPacketSource("avc");
    output.addVideoTrack(video, { frameRate: fps });
    const aac = await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: SR, bitrate: 256_000 });
    const audio = new AudioSampleSource({ codec: aac ? "aac" : "opus", bitrate: aac ? 256_000 : 192_000 });
    output.addAudioTrack(audio);
    await output.start();
    const track = new Float32Array(built.track);
    for (let s = 0; s < track.length / 2; s += SR) {
      const n = Math.min(SR, track.length / 2 - s);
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

    // 4. the picture: parts of ~2 s, dealt to whichever worker is free
    const nparts = Math.max(1, Math.round(nframes / (fps * PART_SECONDS)));
    const bounds = Array.from({ length: nparts + 1 }, (_, i) => Math.round((i * nframes) / nparts));
    let nextPart = 0;
    let nextJoin = 0;
    const finished = new Set<number>();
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

    const draw = async (py: Py) => {
      await py.call("encoder", { config });
      while (nextPart < nparts) {
        this.check();
        const k = nextPart++;
        await py.call("part", { part: k, f0: bounds[k], f1: bounds[k + 1], fps });
        finished.add(k);
        join();
      }
    };

    tDraw = performance.now();
    onProgress({ stage: "drawing", done: 0, total: nframes });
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
            if (this.stopped) throw e;
            console.warn("flipbook: a worker dropped out:", e);
          }),
      );
    }
    await Promise.all(runs);
    if (nextJoin < nparts) {
      // parts a dropped worker had taken: draw them on the builder
      for (let k = 0; k < nparts; k++) {
        if (finished.has(k)) continue;
        chunks.delete(k);
        await builder.call("part", { part: k, f0: bounds[k], f1: bounds[k + 1], fps });
        finished.add(k);
        join();
      }
    }
    await join();
    this.check();

    onProgress({ stage: "joining" });
    video.close();
    await output.finalize();
    this.stop();
    onProgress({ stage: "done" });
    return new Blob([(output.target as MB.BufferTarget).buffer!], { type: "video/mp4" });
  }
}

function hex(b: ArrayBuffer): string {
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}
