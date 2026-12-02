"use client";
/* Which part of the song the scenes come from: the song bar by bar (how many tracks play), a pink
   window over the section. Planning from it replaces the scenes, as starting a new project does. */
import { useRef, useState } from "react";
import type { Info } from "@/lib/web-render";
import { Section, dark, textButton } from "./ui";

const MIN_BARS = 4;

export function SectionPane({
  info,
  section,
  planning,
  onReplan,
}: {
  info: Info;
  section: [number, number];
  planning: boolean;
  onReplan: (s: [number, number]) => void;
}) {
  const [win, setWin] = useState(section);
  const [given, setGiven] = useState(section);
  if (given[0] !== section[0] || given[1] !== section[1]) {
    setGiven(section);
    setWin(section);
  }
  const changed = win[0] !== section[0] || win[1] !== section[1];
  const drop = info.suggested_section;
  return (
    <div className="flex flex-col gap-8">
      <div>
        <span className="text-[11px] font-semibold tracking-[0.12em] text-pink uppercase">Part of the song</span>
        <h3 className="mt-3 text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] text-ink">Which part has everything playing?</h3>
        <p className="mt-2 text-[16px] text-muted">The scenes are planned from these bars. Usually the drop.</p>
      </div>
      <Section
        title={`Bars ${win[0] + 1}–${win[1]}`}
        aside={
          (win[0] !== drop[0] || win[1] !== drop[1]) && (
            <button type="button" className={textButton} onClick={() => setWin(drop)}>
              Back to the drop
            </button>
          )
        }
      >
        <SectionBars busy={info.busy} value={win} onChange={setWin} />
      </Section>
      <div className="flex flex-wrap items-center gap-4">
        <button className={dark} disabled={!changed || planning} onClick={() => onReplan(win)}>
          {planning ? "Planning…" : "Plan the scenes from these bars"}
        </button>
        {changed && !planning && <span className="text-[14px] text-muted">Replaces the scenes. The intro and settings stay.</span>}
      </div>
    </div>
  );
}

/** The song, bar by bar, with a pink window over the section. Drag the window or its edges, or
 *  click somewhere to move it there. */
export function SectionBars({ busy, value, onChange }: { busy: number[]; value: [number, number]; onChange: (s: [number, number]) => void }) {
  const n = Math.max(1, busy.length);
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: "move" | "a" | "b"; x0: number; w0: [number, number] } | null>(null);
  const top = Math.max(1, ...busy);
  const perPx = () => n / (area.current?.getBoundingClientRect().width || 1);

  const start = (e: React.PointerEvent, mode: "move" | "a" | "b", jump = false) => {
    e.stopPropagation();
    let w0 = value;
    if (jump && area.current) {
      const r = area.current.getBoundingClientRect();
      const len = value[1] - value[0];
      const at = Math.floor(((e.clientX - r.left) / r.width) * n);
      const a = Math.min(Math.max(0, at - Math.floor(len / 2)), n - len);
      w0 = [a, a + len];
      onChange(w0);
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
    } else if (d.mode === "a") a = Math.min(Math.max(0, a + db), b - MIN_BARS);
    else b = Math.max(Math.min(n, b + db), a + MIN_BARS);
    if (a !== value[0] || b !== value[1]) onChange([a, b]);
  };
  const up = () => {
    drag.current = null;
  };

  const [a, b] = value;
  return (
    <div>
      <div
        ref={area}
        className="relative h-24 cursor-pointer touch-none rounded-[16px] bg-field select-none"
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
        <span className="text-muted">{b - a} bars</span>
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
