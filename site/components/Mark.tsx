/** Flipbook's mark: a pink page with a sound wave and its mirror image in white
 *  (the same curve the app draws: Home.swift MirrorWave). */
export function wavePath(phase = 0, amp = 1): string {
  const parts: string[] = [];
  for (const sign of [1, -1]) {
    const pts: string[] = [];
    for (let i = 0; i <= 64; i++) {
      const u = i / 64;
      const y =
        0.5 + sign * 0.19 * amp * Math.pow(Math.sin(Math.PI * u), 1.1) * Math.sin(3 * Math.PI * u + phase);
      const x = 0.22 + 0.56 * u;
      pts.push(`${(x * 100).toFixed(2)} ${(y * 100).toFixed(2)}`);
    }
    parts.push("M" + pts.join(" L"));
  }
  return parts.join(" ");
}

const LOGO = wavePath();

/** one page of the mark. Frame 0 is the logo; the riffle's other frames slide the wave along. */
export function MarkPage({ frame = 0, size = 24, className = "" }: { frame?: number; size?: number; className?: string }) {
  const d =
    frame === 0 ? LOGO : wavePath(frame * 0.55, 0.72 + 0.28 * Math.abs(Math.sin(frame * 0.9)));
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={className} aria-hidden>
      <rect width="100" height="100" className="fill-pink" />
      <path
        d={d}
        fill="none"
        stroke="#fff"
        strokeWidth={Math.max(6.2, 130 / size)}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const Mark = MarkPage;

export function Wordmark({ size = 18 }: { size?: number }) {
  return (
    <span className="inline-flex items-center" style={{ gap: size * 0.4 }}>
      <MarkPage size={Math.round(size * 1.15)} />
      <span className="font-semibold text-ink" style={{ fontSize: size, letterSpacing: -size * 0.03 }}>
        flipbook
      </span>
    </span>
  );
}
