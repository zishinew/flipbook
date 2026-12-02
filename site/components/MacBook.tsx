import { motion, type MotionStyle } from "motion/react";
import type { ReactNode } from "react";

/** A silver MacBook Pro, front on, drawn in CSS (globals.css .macbook*). Everything scales with its
 *  width. `children` fill the screen under the menu bar; `lid` and `glow` let the lid open and the
 *  screen wake as you scroll to it. */
export function MacBook({
  children,
  app = "Flipbook",
  className = "",
  lid,
  glow,
}: {
  children?: ReactNode;
  app?: string;
  className?: string;
  lid?: MotionStyle;
  glow?: MotionStyle;
}) {
  return (
    <div className={`macbook ${className}`}>
      <div className="macbook-hinge-wrap">
        <motion.div className="macbook-lid" style={lid}>
          <div className="macbook-screen">
            <div className="macbook-menubar">
              <span className="flex items-center" style={{ gap: "1.5cqw" }}>
                <span className="font-semibold">{app}</span>
                {["File", "Edit", "View", "Window", "Help"].map((m) => (
                  <span key={m}>{m}</span>
                ))}
              </span>
              <span className="flex items-center" style={{ gap: "1.1cqw" }}>
                <Wifi />
                <Battery />
                <span>Tue 9:41</span>
              </span>
            </div>
            <div className="macbook-desk">{children}</div>
            <motion.div className="macbook-dark" style={glow} />
          </div>
          <div className="macbook-notch" />
        </motion.div>
      </div>
      <div className="macbook-hinge" />
      <div className="macbook-base" />
    </div>
  );
}

const Wifi = () => (
  <svg viewBox="0 0 16 12" style={{ width: "1.05cqw" }} aria-hidden>
    <path d="M8 11.2 5.6 8.6a3.4 3.4 0 0 1 4.8 0z" fill="currentColor" />
    <path d="M3.5 6.4a6.4 6.4 0 0 1 9 0l-1.4 1.5a4.4 4.4 0 0 0-6.2 0z" fill="currentColor" />
    <path d="M1.2 4.1a9.6 9.6 0 0 1 13.6 0L13.4 5.6a7.6 7.6 0 0 0-10.8 0z" fill="currentColor" />
  </svg>
);

const Battery = () => (
  <svg viewBox="0 0 27 12" style={{ width: "1.6cqw" }} aria-hidden>
    <rect x="0.6" y="0.6" width="23" height="10.8" rx="3.2" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.1" />
    <rect x="2.3" y="2.3" width="15" height="7.4" rx="1.8" fill="currentColor" />
    <path d="M25 4v4a2.2 2.2 0 0 0 0-4z" fill="currentColor" fillOpacity="0.45" />
  </svg>
);
