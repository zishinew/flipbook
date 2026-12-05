/* Flipbook's renderer in a browser tab. Pyodide runs the same Python the Mac app runs (fltut, entry
   point fltut/web.py); this worker hands it the project's files, then draws its share of the video's
   frames and encodes them with WebCodecs. The page (lib/web-render.ts) runs several of these, as
   module workers. */

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";

let py = null;
let api = null;     // the Python side, below
let encoder = null;
let encodeError = null;
let scaler = null;  // frames drawn at another size than the encoder's are resized on this
let encodeSize = null;
let currentPart = -1;

const PY = `
import json, os
from fltut import web

def open_project(args):
    a = json.loads(args)
    return json.dumps({"info": web.project_info(a["project"]),
                       "plan": web.plan_project(a["project"], fps=int(a.get("fps") or 60),
                                                kind=a.get("type") or "tutorial")})

def plan(args):
    a = json.loads(args)
    return json.dumps(web.plan_project(a["project"], fps=int(a.get("fps") or 60), section=a.get("section"),
                                       kind=a.get("type") or "tutorial", keep=a.get("keep")))

def needs(plan_json):
    web.reset()
    return json.dumps(web.needs(json.loads(plan_json)))

JOB = None

def build(plan_json, memo_path, keep=False):
    global JOB
    JOB = None
    p = json.loads(plan_json)
    memo = None
    if memo_path:
        with open(memo_path, "rb") as f:
            memo = f.read()
        os.remove(memo_path)
    elif not keep:
        web.needs(p)                            # which stretches of the song were decoded
    # keep: a quick clip, from the audio the preview has decoded already
    JOB = web.Job(p, memo, shared=keep)
    out = {"nframes": JOB.nframes, "fps": JOB.fps, "total": JOB.total,
           "warnings": JOB.warnings, "seconds": round(JOB.build_seconds, 1)}
    if memo is None:
        with open("/tmp/memo.bin", "wb") as f:
            f.write(JOB.memo())
        JOB._memo = None
        JOB.track.tofile("/tmp/track.f32")
        JOB.track = None
    return json.dumps(out)

def free():
    global JOB
    JOB = None
    web.reset()

def drop():
    global JOB
    JOB = None

def prepare(plan_json):
    return json.dumps(web.prepare(json.loads(plan_json)))

def missing(paths_json):
    return json.dumps(web.missing(json.loads(paths_json)))

def still(req_json):
    return json.dumps(web.still(json.loads(req_json)))

def soundtrack(plan_json):
    return json.dumps(web.soundtrack(json.loads(plan_json), "/tmp/listen.wav"))

def sound(plan_json, ch, bar):
    web.sound(json.loads(plan_json), int(ch), float(bar), "/tmp/sound.wav")

def section(plan_json, a, b):
    web.section(json.loads(plan_json), float(a), float(b), "/tmp/section.wav")

def voice(plan_json):
    web.voice(json.loads(plan_json), "/tmp/voice.wav")

def voice_spectrum(plan_json):
    return web.voice(json.loads(plan_json), None, True)

def voice_file(plan_json):
    return json.dumps(web.voice_file(json.loads(plan_json)))

def mascot_dir():
    return web.mascot_dir()

def warm(f):
    JOB.warm(int(f))

def frame(f):
    return JOB.frame(int(f))
`;

function write(path, data, mtime) {
  const dir = path.slice(0, path.lastIndexOf("/"));
  if (dir) py.FS.mkdirTree(dir);
  py.FS.writeFile(path, data);
  if (mtime) py.FS.utime(path, mtime, mtime);
}

function take(path) {
  const data = py.FS.readFile(path);
  py.FS.unlink(path);
  return data;
}

const handlers = {
  async boot({ zip }) {
    const { loadPyodide } = await import(PYODIDE + "pyodide.mjs");
    py = await loadPyodide({ indexURL: PYODIDE });
    py.setStdout({ batched: (text) => postMessage({ type: "log", text }) });
    py.setStderr({ batched: (text) => postMessage({ type: "log", text }) });
    await py.loadPackage(["numpy", "pillow"], { messageCallback: () => {} });
    py.unpackArchive(zip, "zip", { extractDir: "/flipbook" });
    py.runPython("import sys; sys.path.insert(0, '/flipbook')");
    py.runPython(PY, { globals: (api = py.toPy({})) });
    py.runPython("from fltut import web; web.install()");
    return {};
  },

  // the project's files: real bytes, or empty stand-ins for audio the browser decodes instead
  files({ files }) {
    for (const f of files) write(f.path, f.data ? new Uint8Array(f.data) : new Uint8Array(0), f.mtime);
    return {};
  },

  // a file's bytes (the voice lines in the bundle, for the page to decode)
  read({ path }) {
    const data = py.FS.readFile(path);
    return { result: { data: data.buffer }, transfer: [data.buffer] };
  },

  // audio the page decoded: float32 stereo at 48 kHz, next to where fltut looks for it
  decoded({ items }) {
    for (const it of items) write("/decoded" + it.path + ".f32", new Uint8Array(it.data));
    return {};
  },

  // the project's sounds, tracks, patterns and voice lines, and the plan it suggests
  open({ project, fps, kind }) {
    return { result: JSON.parse(api.get("open_project")(JSON.stringify({ project, fps, type: kind }))) };
  },

  // the suggested plan, with its scenes from `section` ([first bar, end bar)); keep: the scenes you have
  // ({section, scenes}), kept as you made them
  plan({ project, section, fps, kind, keep }) {
    return { result: JSON.parse(api.get("plan")(JSON.stringify({ project, section, fps, type: kind, keep }))) };
  },

  // the audio a plan plays (forgetting the last render's)
  needs({ plan }) {
    return { result: JSON.parse(api.get("needs")(JSON.stringify(plan))) };
  },

  // files the page adds (a voice line, pictures), where the plan points at them
  upload({ files }) {
    for (const f of files) write(f.path, new Uint8Array(f.data));
    return {};
  },

  // your own mascot (for every project), or Ziova again (name null)
  mascot({ name, data }) {
    const dir = api.get("mascot_dir")();
    py.FS.mkdirTree(dir);
    for (const f of py.FS.readdir(dir)) if (f !== "." && f !== "..") py.FS.unlink(dir + "/" + f);
    if (name && data) py.FS.writeFile(dir + "/" + name, new Uint8Array(data));
    return {};
  },

  // done with a render: free the scenes, keep Flipbook loaded for the next one
  free() {
    api.get("free")();
    return {};
  },

  // ---- the editor's preview (fltut/web.py): what to decode first, then a still, a listen, a sound
  prepare({ plan }) {
    return { result: JSON.parse(api.get("prepare")(JSON.stringify(plan))) };
  },

  missing({ paths }) {
    return { result: JSON.parse(api.get("missing")(JSON.stringify(paths))) };
  },

  still({ req }) {
    const meta = JSON.parse(api.get("still")(JSON.stringify(req)));
    const data = take(meta.path);
    return { result: { ...meta, data: data.buffer }, transfer: [data.buffer] };
  },

  soundtrack({ plan }) {
    const meta = JSON.parse(api.get("soundtrack")(JSON.stringify(plan)));
    const data = take("/tmp/listen.wav");
    return { result: { ...meta, data: data.buffer }, transfer: [data.buffer] };
  },

  section({ plan, a, b }) {
    api.get("section")(JSON.stringify(plan), a, b);
    const data = take("/tmp/section.wav");
    return { result: { data: data.buffer }, transfer: [data.buffer] };
  },

  sound({ plan, channel, bar }) {
    api.get("sound")(JSON.stringify(plan), channel, bar);
    const data = take("/tmp/sound.wav");
    return { result: { data: data.buffer }, transfer: [data.buffer] };
  },

  voice({ plan }) {
    api.get("voice")(JSON.stringify(plan));
    const data = take("/tmp/voice.wav");
    return { result: { data: data.buffer }, transfer: [data.buffer] };
  },

  voiceSpectrum({ plan }) {
    return { result: JSON.parse(api.get("voice_spectrum")(JSON.stringify(plan))) };
  },

  voiceFile({ plan }) {
    return { result: JSON.parse(api.get("voice_file")(JSON.stringify(plan))) };
  },

  build({ plan, memo, keep }) {
    if (memo) write("/tmp/memo_in.bin", new Uint8Array(memo));
    const info = JSON.parse(api.get("build")(JSON.stringify(plan), memo ? "/tmp/memo_in.bin" : "", !!keep));
    if (memo) return { result: info };
    const m = take("/tmp/memo.bin");
    const t = take("/tmp/track.f32");
    return { result: { ...info, memo: m.buffer, track: t.buffer }, transfer: [m.buffer, t.buffer] };
  },

  drop() {
    api.get("drop")();
    return {};
  },

  async encoder({ config }) {
    if (encoder && encoder.state !== "closed") encoder.close();
    encodeError = null;
    scaler = null;
    encodeSize = { width: config.width, height: config.height };
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        const desc = meta && meta.decoderConfig && meta.decoderConfig.description;
        postMessage(
          {
            type: "chunk",
            part: currentPart,
            key: chunk.type === "key",
            timestamp: chunk.timestamp,
            duration: chunk.duration,
            data: data.buffer,
            config: meta && meta.decoderConfig
              ? { ...meta.decoderConfig, description: desc ? copyBytes(desc) : undefined }
              : undefined,
          },
          [data.buffer],
        );
      },
      error: (e) => {
        encodeError = e;
      },
    });
    encoder.configure(config);
    return {};
  },

  // frames f0..f1-1 of the video, encoded; the first is a keyframe, so parts join end to end.
  // `endKey`: the last too (a clip played while it's drawn: the player gets a part as soon as it's
  // done, as its piece of the MP4 closes at a keyframe)
  async part({ part, f0, f1, fps, endKey }) {
    currentPart = part;
    api.get("warm")(f0);
    const frameFn = api.get("frame");
    const step = 1e6 / fps;
    let sent = 0;
    for (let f = f0; f < f1; f++) {
      if (encodeError) throw encodeError;
      const arr = frameFn(f);
      const buf = arr.getBuffer("u8");
      try {
        const timing = { timestamp: Math.round(f * step), duration: Math.round(step) };
        const [fh, fw] = buf.shape;                 // (a quick clip is drawn at 720p, the video at 1080p)
        let vf = new VideoFrame(buf.data, { format: "RGBX", codedWidth: fw, codedHeight: fh, ...timing });
        if (fw !== encodeSize.width || fh !== encodeSize.height) {
          scaler ??= new OffscreenCanvas(encodeSize.width, encodeSize.height);
          scaler.getContext("2d", { alpha: false }).drawImage(vf, 0, 0, scaler.width, scaler.height);
          vf.close();
          vf = new VideoFrame(scaler, timing);
        }
        encoder.encode(vf, { keyFrame: f === f0 || (!!endKey && f === f1 - 1) });
        vf.close();
      } finally {
        buf.release();
        arr.destroy();
      }
      while (encoder.encodeQueueSize > 3) await new Promise((r) => encoder.addEventListener("dequeue", r, { once: true }));
      if (++sent === 10) {
        postMessage({ type: "progress", frames: sent });
        sent = 0;
      }
    }
    await encoder.flush();
    if (encodeError) throw encodeError;
    if (sent) postMessage({ type: "progress", frames: sent });
    return {};
  },
};

// a Python error's last line, without its type: "It doesn't play near these bars."
function shortError(err) {
  const text = String((err && err.message) || (err && err.errno !== undefined ? `A file went missing (${err.errno}).` : err)).trim();
  if (!text.includes("Traceback")) return text;
  const last = text.split("\n").filter((l) => l.trim()).pop() || text;
  return last.replace(/^[A-Za-z_.]*(Error|Exception): /, "");
}

function copyBytes(src) {
  const view = ArrayBuffer.isView(src) ? new Uint8Array(src.buffer, src.byteOffset, src.byteLength) : new Uint8Array(src);
  return view.slice().buffer;
}

// one request at a time, in order
let queue = Promise.resolve();
onmessage = (e) => {
  const { id, type, ...args } = e.data;
  queue = queue.then(async () => {
    try {
      const out = (await handlers[type](args)) || {};
      postMessage({ id, ok: true, result: out.result }, out.transfer || []);
    } catch (err) {
      postMessage({ id, ok: false, error: shortError(err) });
    }
  });
};
