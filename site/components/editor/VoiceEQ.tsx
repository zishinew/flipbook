"use client";
/* The voice's graph EQ: seven bands on a frequency/gain plot (as VoiceEQ.swift). The curve uses the
   same filters the renderer does (fltut/audio.py eq_band), so what you see is what plays. Drag a
   point: left and right is its frequency, up and down its gain. */
import { useRef, useState } from "react";
import type { Dict } from "@/lib/web-render";
import { set } from "@/lib/plan";
import { Check, Section, Segments, textButton } from "./ui";

const SR = 48000;
type Kind = "lowcut" | "lowshelf" | "bell" | "highshelf" | "highcut";
type Band = { type: Kind; hz: number; db: number; q: number; on: boolean };
const LABEL: Record<Kind, string> = { lowcut: "Low cut", lowshelf: "Low shelf", bell: "Bell", highshelf: "High shelf", highcut: "High cut" };
const isCut = (b: Band) => b.type === "lowcut" || b.type === "highcut";
const defQ = (k: Kind) => (k === "bell" ? 1 : 0.7071);

const DEFAULTS: Band[] = [
  { type: "lowcut", hz: 40, db: 0, q: 0.7071, on: false },
  { type: "lowshelf", hz: 150, db: 0, q: 0.7071, on: true },
  { type: "bell", hz: 400, db: 0, q: 1, on: true },
  { type: "bell", hz: 1000, db: 0, q: 1, on: true },
  { type: "bell", hz: 2500, db: 0, q: 1, on: true },
  { type: "highshelf", hz: 7000, db: 0, q: 0.7071, on: true },
  { type: "highcut", hz: 16000, db: 0, q: 0.7071, on: false },
];
const OLD_KEYS = ["voice_low_cut", "voice_high_cut", "voice_low_db", "voice_mid_db", "voice_mid_hz", "voice_high_db"];

/** the EQ was moved off flat */
export function eqChanged(d: Dict) {
  return Array.isArray(d.voice_eq) || OLD_KEYS.some((k) => d[k] !== undefined);
}

function bands(d: Dict): Band[] {
  if (Array.isArray(d.voice_eq)) {
    const bs = (d.voice_eq as Dict[]).map((o) => {
      const type = (o.type as Kind) ?? "bell";
      return { type, hz: (o.hz as number) ?? 1000, db: (o.db as number) ?? 0, q: (o.q as number) ?? defQ(type), on: o.on !== false };
    });
    return [...bs, ...DEFAULTS.slice(bs.length)];
  }
  const b = DEFAULTS.map((x) => ({ ...x }));
  const n = (k: string) => (typeof d[k] === "number" ? (d[k] as number) : undefined);
  if ((n("voice_low_cut") ?? 0) > 20) Object.assign(b[0], { hz: n("voice_low_cut"), on: true });
  if ((n("voice_high_cut") ?? 1e9) < 20000) Object.assign(b[6], { hz: n("voice_high_cut"), on: true });
  if (n("voice_low_db") !== undefined) Object.assign(b[1], { db: n("voice_low_db"), hz: 180 });
  if (n("voice_mid_db") !== undefined) Object.assign(b[3], { db: n("voice_mid_db"), hz: n("voice_mid_hz") ?? 1500 });
  if (n("voice_high_db") !== undefined) Object.assign(b[5], { db: n("voice_high_db"), hz: 7000 });
  return b;
}

function write(d: Dict, bs: Band[]): Dict {
  let out = { ...d };
  for (const k of OLD_KEYS) delete out[k];
  const same = bs.every((b, i) => JSON.stringify(b) === JSON.stringify(DEFAULTS[i]));
  out = set(
    out,
    "voice_eq",
    same
      ? undefined
      : bs.map((b) => {
          const o: Dict = { type: b.type, hz: Math.round(b.hz), q: Math.round(b.q * 1000) / 1000 };
          if (!isCut(b)) o.db = Math.round(b.db * 10) / 10;
          if (!b.on) o.on = false;
          return o;
        }),
  );
  return out;
}

// RBJ-cookbook biquads, as audio.py's _biquad
function biquad(kind: string, f0: number, q = 0.7071, db = 0) {
  const w0 = (2 * Math.PI * Math.min(f0, SR * 0.49)) / SR;
  const c = Math.cos(w0);
  const sn = Math.sin(w0);
  const A = Math.pow(10, db / 40);
  const al = sn / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (kind === "lowshelf" || kind === "highshelf") {
    const r = 2 * Math.sqrt(A) * al;
    const sg = kind === "lowshelf" ? 1 : -1;
    b0 = A * (A + 1 - sg * (A - 1) * c + r);
    b1 = sg * 2 * A * (A - 1 - sg * (A + 1) * c);
    b2 = A * (A + 1 - sg * (A - 1) * c - r);
    a0 = A + 1 + sg * (A - 1) * c + r;
    a1 = -sg * 2 * (A - 1 + sg * (A + 1) * c);
    a2 = A + 1 + sg * (A - 1) * c - r;
  } else if (kind === "lowpass") [b0, b1, b2, a0, a1, a2] = [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al];
  else if (kind === "highpass") [b0, b1, b2, a0, a1, a2] = [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al];
  else [b0, b1, b2, a0, a1, a2] = [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
  return (f: number) => {
    const w = (2 * Math.PI * f) / SR;
    const [c1, s1, c2, s2] = [Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)];
    const nr = b0 + b1 * c1 + b2 * c2;
    const ni = b1 * s1 + b2 * s2;
    const dr = a0 + a1 * c1 + a2 * c2;
    const di = a1 * s1 + a2 * s2;
    return 10 * Math.log10(Math.max(1e-30, nr * nr + ni * ni) / Math.max(1e-30, dr * dr + di * di));
  };
}

function filters(b: Band) {
  if (!b.on) return [];
  if (isCut(b)) {
    const k = b.type === "lowcut" ? "highpass" : "lowpass";
    return [biquad(k, b.hz, 0.5412), biquad(k, b.hz, (1.3066 * b.q) / 0.7071)];
  }
  if (!b.db) return [];
  return [biquad(b.type === "bell" ? "peak" : b.type, b.hz, b.q, b.db)];
}

const W = 640;
const H = 200;
const LO = Math.log10(20);
const HI = Math.log10(20000);
const DB = 18;
const xOf = (f: number) => ((Math.log10(f) - LO) / (HI - LO)) * W;
const fOf = (x: number) => Math.pow(10, LO + (x / W) * (HI - LO));
const yOf = (db: number) => H / 2 - (db / DB) * (H / 2);
const dbOf = (y: number) => ((H / 2 - y) / (H / 2)) * DB;

export function VoiceEQ({ d, onChange, spectrum }: { d: Dict; onChange: (d: Dict) => void; spectrum?: number[] }) {
  const bs = bands(d);
  const [sel, setSel] = useState(3);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const update = (i: number, b: Partial<Band>) => onChange(write(d, bs.map((x, k) => (k === i ? { ...x, ...b } : x))));
  const fs = bs.flatMap(filters);
  const path = Array.from({ length: 161 }, (_, i) => {
    const f = fOf((i / 160) * W);
    const g = fs.reduce((s, fn) => s + fn(f), 0);
    return `${i ? "L" : "M"}${((i / 160) * W).toFixed(1)},${Math.min(H, Math.max(0, yOf(g))).toFixed(1)}`;
  }).join("");
  // the voice's spectrum as it comes out of the EQ (as VoiceEQ.swift draws it)
  const shape =
    spectrum && spectrum.length > 1
      ? `M0,${H}` +
        spectrum
          .map((v, k) => {
            const f = 20 * Math.pow(1000, k / (spectrum.length - 1));
            const lv = v + fs.reduce((s, fn) => s + fn(f), 0);
            return `L${xOf(f).toFixed(1)},${(H - Math.max(0, Math.min(1, (lv + 72) / 90)) * H * 0.96).toFixed(1)}`;
          })
          .join("") +
        `L${W},${H}Z`
      : null;
  const at = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  const b = bs[sel];
  const flat = !eqChanged(d);
  return (
    <Section
      aside={
        !flat && (
          <button type="button" className={textButton} onClick={() => onChange(write(d, DEFAULTS))}>
            Flat
          </button>
        )
      }
    >
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full max-w-[720px] touch-none rounded-[16px] bg-field select-none"
        onPointerMove={(e) => {
          if (drag.current === null) return;
          const [x, y] = at(e);
          const k = drag.current;
          const hz = Math.round(Math.min(20000, Math.max(20, fOf(Math.min(W, Math.max(0, x))))));
          update(k, isCut(bs[k]) ? { hz, on: true } : { hz, db: Math.round(Math.max(-DB, Math.min(DB, dbOf(y))) * 2) / 2 });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {[100, 1000, 10000].map((f) => (
          <g key={f}>
            <line x1={xOf(f)} x2={xOf(f)} y1={0} y2={H} stroke="#e2e2e2" />
            <text x={xOf(f) + 4} y={H - 6} fontSize="10" fill="#adadad">
              {f >= 1000 ? `${f / 1000}k` : f}
            </text>
          </g>
        ))}
        {[-12, -6, 6, 12].map((g) => (
          <line key={g} x1={0} x2={W} y1={yOf(g)} y2={yOf(g)} stroke="#ececec" />
        ))}
        {shape && <path d={shape} fill="var(--color-pink)" fillOpacity="0.1" />}
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="#d6d6d6" />
        <path d={path} fill="none" stroke="var(--color-pink)" strokeWidth="2.2" />
        {bs.map((x, i) => (
          <circle
            key={i}
            cx={xOf(x.hz)}
            cy={isCut(x) ? H / 2 : yOf(x.db)}
            r={i === sel ? 8 : 6}
            className="cursor-grab"
            fill={x.on ? (i === sel ? "var(--color-pink)" : "white") : "#f4f4f4"}
            stroke={x.on ? "var(--color-pink)" : "#adadad"}
            strokeWidth="2"
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
              drag.current = i;
              setSel(i);
            }}
          />
        ))}
      </svg>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Segments value={sel} onChange={setSel} options={bs.map((x, i) => [i, LABEL[x.type]] as [number, string])} />
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-[14px] text-muted">
        <Check checked={b.on} onChange={(on) => update(sel, { on })}>
          On
        </Check>
        <Num label="Hz" value={b.hz} min={20} max={20000} onChange={(hz) => update(sel, { hz })} />
        {!isCut(b) && <Num label="dB" value={b.db} min={-DB} max={DB} step={0.5} onChange={(db) => update(sel, { db })} />}
        <Num label="Q" value={b.q} min={isCut(b) ? 0.3 : 0.1} max={isCut(b) ? 8 : 18} step={0.05} onChange={(q) => update(sel, { q })} />
      </div>
    </Section>
  );
}

function Num({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="flex items-center gap-2">
      <input
        className="h-9 w-20 rounded-full bg-field px-3 text-right text-[14px] text-ink tabular-nums outline-none focus:shadow-[inset_0_0_0_2px_var(--color-pink)]"
        value={text ?? String(Math.round(value * 100) / 100)}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const v = parseFloat(text ?? "");
          if (!Number.isNaN(v)) onChange(Math.min(max, Math.max(min, Math.round(v / step) * step)));
          setText(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      {label}
    </label>
  );
}
