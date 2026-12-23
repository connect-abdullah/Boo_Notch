import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { C, FONT } from "./theme";
import { Rect } from "./geo";
import { cursorAt, hoverAt } from "./timeline";

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Absolutely positioned box from a shared rect. */
export const Box: React.FC<{ r: Rect; style?: React.CSSProperties; children?: React.ReactNode }> = ({ r, style, children }) => (
  <div style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, ...style }}>{children}</div>
);

/** A control: lifts on hover, dips while pressed. The press frame comes from the same cursor script. */
export const useControl = (r: Rect) => {
  const f = useCurrentFrame();
  const c = cursorAt(f);
  const hover = hoverAt(r, f);
  return { hover, press: hover ? c.press : 0 };
};

export const Companion: React.FC<{ size: number; glow?: boolean }> = ({ size, glow }) => {
  const f = useCurrentFrame();
  const eye = f % 120 > 112 ? 1.5 : 12;
  return (
    <div style={{ width: size, height: size, borderRadius: size * 0.24, background: "linear-gradient(160deg,#f1dba6,#c9aa6a)", boxShadow: glow ? "0 0 0 2px rgba(255,255,255,0.16), 0 8px 24px rgba(0,0,0,0.35)" : "inset 0 0 0 1.5px rgba(255,255,255,0.3)", position: "relative", flexShrink: 0 }}>
      <svg viewBox="0 0 100 100" width={size} height={size} style={{ position: "absolute", inset: 0 }}>
        <ellipse cx="33" cy="44" rx="6" ry={eye / 2} fill="#2a2520" />
        <ellipse cx="67" cy="44" rx="6" ry={eye / 2} fill="#2a2520" />
        <rect x="41" y="63" width="18" height="5" rx="2.5" fill="#2a2520" />
      </svg>
    </div>
  );
};

/** Notch body: flat top flush with the screen, rounded bottom, no border, fine grain. */
export const NotchBody: React.FC<{ w: number; h: number; radius: number; children?: React.ReactNode }> = ({ w, h, radius, children }) => (
  <div style={{ position: "absolute", top: 0, left: "50%", marginLeft: -w / 2, width: w, height: h, borderRadius: `0 0 ${radius}px ${radius}px`, background: C.panel, overflow: "hidden", boxShadow: "0 18px 50px rgba(0,0,0,0.35)" }}>
    <div style={{ position: "absolute", inset: 0, opacity: 0.45, backgroundImage: "radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1.2px)", backgroundSize: "5px 5px" }} />
    {children}
  </div>
);

/** macOS arrow. The path's tip is the origin, so (x, y) is exactly where the click lands. */
export const Arrow: React.FC<{ x: number; y: number; press: number }> = ({ x, y, press }) => (
  <svg width="36" height="43.2" viewBox="0 0 20 24" style={{ position: "absolute", left: x, top: y, overflow: "visible", zIndex: 100, filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.45))", scale: String(1 - press * 0.1), transformOrigin: "0 0" }}>
    <path d="M0 0 L0 17 L4.2 13.2 L7 19.6 L9.6 18.5 L6.8 12.2 L12.6 12.2 Z" fill="#fff" stroke="#000" strokeWidth="1.1" strokeLinejoin="round" />
  </svg>
);

export const Cursor: React.FC = () => <Arrow {...cursorAt(useCurrentFrame())} />;

/** Expanding ring at the click point. */
export const ClickRing: React.FC<{ at: number; x: number; y: number }> = ({ at, x, y }) => {
  const f = useCurrentFrame();
  const p = interpolate(f, [at, at + 14], [0, 1], clamp);
  if (f < at || f > at + 14) return null;
  return <div style={{ position: "absolute", left: x - 22, top: y - 22, width: 44, height: 44, borderRadius: 22, border: "2px solid rgba(255,255,255,0.7)", opacity: 1 - p, scale: String(0.4 + p * 0.8), zIndex: 90 }} />;
};

export const Caption: React.FC<{ text: string; from: number; to: number }> = ({ text, from, to }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [from, from + 14, to - 12, to], [0, 1, 1, 0], clamp);
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 84, textAlign: "center", fontFamily: FONT, fontWeight: 600, fontSize: 46, letterSpacing: -0.5, color: "#fff", opacity: o, translate: `0 ${(1 - o) * 10}px`, textShadow: "0 2px 24px rgba(0,0,0,0.55)" }}>{text}</div>
  );
};
