import type { CSSProperties, ReactNode } from "react";

/** An iPhone 16 Pro in natural titanium, drawn in CSS (globals.css .iphone*). Everything scales with
 *  its width. `children` fill the screen, under the status bar and the Dynamic Island. */
export function IPhone({
  children,
  className = "",
  style,
  time = "9:41",
  dark = false,
}: {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  time?: string;
  /** white status bar and home indicator, for a dark screen */
  dark?: boolean;
}) {
  return (
    <div className={`iphone ${dark ? "iphone-dark" : ""} ${className}`} style={style}>
      {/* left: action button, volume up, volume down; right: side button, camera control */}
      <span className="iphone-btn" style={{ left: "-0.75cqw", top: "18.5%", height: "5.4%" }} />
      <span className="iphone-btn" style={{ left: "-0.75cqw", top: "26.8%", height: "9.2%" }} />
      <span className="iphone-btn" style={{ left: "-0.75cqw", top: "38%", height: "9.2%" }} />
      <span className="iphone-btn" style={{ right: "-0.75cqw", top: "29%", height: "14%" }} />
      <span className="iphone-btn" style={{ right: "-0.45cqw", top: "57%", height: "8.6%", opacity: 0.85 }} />
      <div className="iphone-frame" />
      <div className="iphone-bezel" />
      <div className="iphone-screen">
        {children}
        <div className="iphone-status">
          <span>{time}</span>
          <span className="flex items-center" style={{ gap: "1.4cqw" }}>
            <Signal />
            <Wifi />
            <Battery />
          </span>
        </div>
        <div className="iphone-island" />
        <div className="iphone-home" />
        <div className="iphone-sheen" />
      </div>
    </div>
  );
}

const Signal = () => (
  <svg viewBox="0 0 18 12" style={{ width: "4.6cqw" }} aria-hidden>
    {[0, 1, 2, 3].map((i) => (
      <rect key={i} x={i * 4.7} y={9 - i * 2.8} width="3.2" height={3 + i * 2.8} rx="0.9" fill="currentColor" />
    ))}
  </svg>
);

const Wifi = () => (
  <svg viewBox="0 0 16 12" style={{ width: "4.2cqw" }} aria-hidden>
    <path d="M8 11.2 5.6 8.6a3.4 3.4 0 0 1 4.8 0z" fill="currentColor" />
    <path d="M3.5 6.4a6.4 6.4 0 0 1 9 0l-1.4 1.5a4.4 4.4 0 0 0-6.2 0z" fill="currentColor" />
    <path d="M1.2 4.1a9.6 9.6 0 0 1 13.6 0L13.4 5.6a7.6 7.6 0 0 0-10.8 0z" fill="currentColor" />
  </svg>
);

const Battery = () => (
  <svg viewBox="0 0 27 12" style={{ width: "6.6cqw" }} aria-hidden>
    <rect x="0.6" y="0.6" width="23" height="10.8" rx="3.2" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.1" />
    <rect x="2.3" y="2.3" width="17" height="7.4" rx="1.8" fill="currentColor" />
    <path d="M25 4v4a2.2 2.2 0 0 0 0-4z" fill="currentColor" fillOpacity="0.45" />
  </svg>
);
