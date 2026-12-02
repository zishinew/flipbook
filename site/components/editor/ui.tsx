"use client";
/* The editor's controls, in the site's look: white, soft grey fields, pills, pink for what's on. */
import { useEffect, useRef, useState } from "react";

export const pill =
  "inline-flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-semibold tracking-[0.01em] transition-colors";
export const dark = `${pill} bg-ink text-white hover:bg-[#333] disabled:opacity-40`;
export const light = `${pill} bg-black/[0.06] text-ink hover:bg-black/[0.1]`;
export const textButton = "text-[13px] font-medium text-pink hover:text-pink-deep disabled:text-faint";

/** a labelled row: the label on the left on wide screens, above on narrow ones */
export function Field({ label, help, children }: { label: string; help?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-2 sm:grid-cols-[150px_minmax(0,1fr)]">
      <div className="pt-2.5 text-[14px] font-medium text-muted">{label}</div>
      <div className="min-w-0">
        {children}
        {help && <p className="mt-2 text-[13px] leading-[1.45] text-muted">{help}</p>}
      </div>
    </div>
  );
}

export function Section({ title, aside, children }: { title?: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-5">
      {(title || aside) && (
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
          {aside && <div className="text-[13px] text-muted">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Segments<T extends string | number | boolean>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex w-fit max-w-full flex-wrap gap-1 rounded-[22px] bg-field p-1">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => onChange(v)}
          className={`h-9 rounded-full px-4 text-[14px] font-medium transition-colors ${
            v === value ? "bg-white text-ink shadow-[0_1px_3px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Check({
  checked,
  onChange,
  disabled,
  children,
  dim,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children?: React.ReactNode;
  dim?: boolean;
}) {
  return (
    <label className={`inline-flex min-w-0 cursor-pointer items-center gap-2.5 text-[14px] ${disabled ? "cursor-default opacity-40" : ""}`}>
      <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span
        className={`grid size-[18px] shrink-0 place-items-center rounded-[5px] border-[1.5px] transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-pink/40 ${
          checked ? "border-pink bg-pink" : "border-black/20 bg-white"
        }`}
      >
        {checked && (
          <svg viewBox="0 0 12 12" className="size-2.5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 6.3l2.3 2.2 4.7-5" />
          </svg>
        )}
      </span>
      {children !== undefined && <span className={`truncate ${dim ? "text-faint" : "text-ink"}`}>{children}</span>}
    </label>
  );
}

const field =
  "h-10 w-full rounded-full bg-field px-4 text-[14px] text-ink outline-none placeholder:text-faint focus:shadow-[inset_0_0_0_2px_var(--color-pink)]";

export function TextInput({
  value,
  onChange,
  placeholder,
  className = "",
  list,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  list?: string;
}) {
  return (
    <input
      className={`${field} ${className}`}
      value={value}
      placeholder={placeholder}
      list={list}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  className = "",
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <select
      className={`${field} max-w-[340px] cursor-pointer appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2012%2012'%3E%3Cpath%20d='M3%204.5l3%203%203-3'%20fill='none'%20stroke='%23707070'%20stroke-width='1.6'%20stroke-linecap='round'/%3E%3C/svg%3E")] bg-[length:12px] bg-[right_14px_center] bg-no-repeat pr-9 ${className}`}
      value={String(value)}
      onChange={(e) => {
        const o = options.find(([v]) => String(v) === e.target.value);
        if (o) onChange(o[0]);
      }}
    >
      {options.map(([v, label]) => (
        <option key={String(v)} value={String(v)}>
          {label}
        </option>
      ))}
    </select>
  );
}

/** a number you can type or step: bars, seconds */
export function NumberInput({
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  step = 1,
  unit,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const show = (v: number) => String(Math.round(v * 1000) / 1000);
  return (
    <div className="inline-flex h-10 items-center rounded-full bg-field pr-1 pl-1">
      <button type="button" className="grid size-8 place-items-center rounded-full text-muted hover:bg-white hover:text-ink" onClick={() => onChange(clamp(value - step))} aria-label="Less">
        −
      </button>
      <input
        className="w-12 bg-transparent text-center text-[14px] text-ink tabular-nums outline-none"
        value={text ?? show(value)}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const v = parseFloat(text ?? "");
          if (!Number.isNaN(v)) onChange(clamp(v));
          setText(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      <button type="button" className="grid size-8 place-items-center rounded-full text-muted hover:bg-white hover:text-ink" onClick={() => onChange(clamp(value + step))} aria-label="More">
        +
      </button>
      {unit && <span className="pr-3 pl-0.5 text-[13px] text-muted">{unit}</span>}
    </div>
  );
}

/** a slider with its value, and a reset back to the default once moved */
export function Slider({
  value,
  onChange,
  min,
  max,
  step = 0.01,
  def,
  unit = "",
  format,
}: {
  value: number;
  onChange: (v: number | undefined) => void;
  min: number;
  max: number;
  step?: number;
  def?: number;
  unit?: string;
  format?: (v: number) => string;
}) {
  const label = format ? format(value) : `${Math.round(value * 100) / 100}${unit ? ` ${unit}` : ""}`;
  return (
    <div className="flex h-10 max-w-[420px] items-center gap-4">
      <Range value={value} min={min} max={max} step={step} onChange={onChange} className="flex-1" />
      <span className="w-[86px] shrink-0 text-[13px] text-ink tabular-nums">{label}</span>
      {def !== undefined && (
        <button type="button" className={`w-10 shrink-0 text-left ${textButton} ${value === def ? "invisible" : ""}`} onClick={() => onChange(undefined)}>
          Reset
        </button>
      )}
    </div>
  );
}

/** the pink track and thumb every slider here uses */
export function Range({ value, min, max, step = 0.01, onChange, className = "w-full" }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; className?: string }) {
  const pct = ((value - min) / (max - min || 1)) * 100;
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className={`h-1.5 min-w-0 cursor-pointer appearance-none rounded-full outline-none [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-[0_0_0_1.5px_var(--color-pink),0_1px_3px_rgba(0,0,0,0.15)] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-[0_0_0_1.5px_var(--color-pink),0_1px_3px_rgba(0,0,0,0.15)] ${className}`}
      style={{ background: `linear-gradient(to right, var(--color-pink) ${pct}%, #e6e6e6 ${pct}%)` }}
    />
  );
}

export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: [T, string][]; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-hair">
      {tabs.map(([t, label]) => (
        <button
          key={t}
          type="button"
          onClick={() => onChange(t)}
          className={`-mb-px shrink-0 border-b-2 px-3 pb-3 text-[14px] font-semibold transition-colors ${
            t === value ? "border-pink text-ink" : "border-transparent text-muted hover:text-ink"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Eye({ open, className = "size-[18px]" }: { open: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  );
}

export function Spinner({ className = "size-7" }: { className?: string }) {
  return <span className={`block animate-spin rounded-full border-[2.5px] border-black/10 border-t-ink ${className}`} />;
}

/** a value kept in this browser between visits (a tab, a fold left open) */
export function useStored<T>(key: string, def: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(def);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`flipbook.${key}`);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once, after hydration
      if (raw !== null) setV(JSON.parse(raw) as T);
    } catch {
      /* none kept */
    }
  }, [key]);
  const store = (x: T) => {
    setV(x);
    try {
      localStorage.setItem(`flipbook.${key}`, JSON.stringify(x));
    } catch {
      /* private mode */
    }
  };
  return [v, store];
}

/** settings few people need, folded away: a pink dot says one of them was changed */
export function Folded({ title, open, onOpen, changed = false, children }: { title: string; open: boolean; onOpen: (v: boolean) => void; changed?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      <button type="button" className="flex h-8 items-center gap-2 self-start text-[14px] font-semibold text-muted hover:text-ink" onClick={() => onOpen(!open)} aria-expanded={open}>
        <svg viewBox="0 0 12 12" className={`size-3 transition-transform ${open ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 2.5 8 6l-3.5 3.5" />
        </svg>
        {title}
        {changed && !open && <span className="size-1.5 rounded-full bg-pink" title="Changed" />}
      </button>
      {open && <div className="flex flex-col gap-6">{children}</div>}
    </div>
  );
}

/** a ⋯ button with a short list of actions under it */
export function Menu({ items, label = "More" }: { items: ([string, () => void, boolean?] | null)[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        className="grid size-8 place-items-center rounded-full text-muted hover:bg-field hover:text-ink"
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 16 16" className="size-4" fill="currentColor">
          <circle cx="3" cy="8" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="13" cy="8" r="1.4" />
        </svg>
      </button>
      {open && (
        <div className="absolute top-9 right-0 z-30 flex min-w-[190px] flex-col rounded-[14px] bg-white p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.12),0_0_0_1px_rgba(0,0,0,0.05)]">
          {items.map((it, i) =>
            it === null ? (
              <span key={i} className="mx-2 my-1 h-px bg-hair" />
            ) : (
              <button
                key={it[0]}
                type="button"
                disabled={it[2]}
                className={`h-9 rounded-[9px] px-3 text-left text-[14px] hover:bg-field disabled:opacity-40 ${it[0].startsWith("Delete") ? "text-pink-deep" : "text-ink"}`}
                onClick={() => {
                  setOpen(false);
                  it[1]();
                }}
              >
                {it[0]}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
