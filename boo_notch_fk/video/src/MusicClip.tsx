import React, { useContext } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Desktop } from "./Desktop";
import { BODY, NOTCH, PANEL, R, Rect, W } from "./geo";
import { C, FONT, MONO } from "./theme";
import { Arrow, NotchBody, clamp } from "./ui";
import { Header } from "./NotchUI";
import { Camera } from "./Scenes";

// The music feature, self-contained: closed notch with waves, hover to pause, open the player, drag the progress bar.
// Song and lyrics are made up for the demo; no real track is shown.
export const MUSIC_FRAMES = 270;
const OPEN = 96; // frame the panel starts opening
const PILL = { w: NOTCH.w + 120, h: 34 };
const WAVES = R(W / 2 + PILL.w / 2 - 50, 4, 30, 26);
const BAR = R(BODY.x + 262, BODY.y + 246, 300, 6);
const NOTCH_HOVER = { x: W / 2, y: 17 };
const LYRICS = ["A made-up song for this demo", "Lyrics follow along", "One line at a time", "Click the bar to jump", "Or drag it anywhere", "Spotify and Apple Music", "Both just work", "Pause from the closed notch", "Then back to your work"];
const TOTAL = 214; // seconds, shown as 3:34

const ease = (f: number, a: number, b: number) => interpolate(f, [a, b], [0, 1], { ...clamp, easing: (t) => t * t * (3 - 2 * t) });
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Cursor script: wave over the pause button, up to the notch, down to the bar, press, drag, release, rest. */
const cursor = (f: number) => {
  const pts: [number, number, number][] = [ // frame, x, y
    [0, 1600, 800], [26, WAVES.x + 15, 17], [78, WAVES.x + 15, 17], [92, NOTCH_HOVER.x, 17],
    [132, BAR.x + BAR.w * 0.2, BAR.y + 3], [150, BAR.x + BAR.w * 0.2, BAR.y + 3], [200, BAR.x + BAR.w * 0.78, BAR.y + 3],
    [214, BAR.x + BAR.w * 0.78, BAR.y + 3], [250, 1600, 800], [MUSIC_FRAMES, 1600, 800],
  ];
  let i = 0; while (i < pts.length - 2 && f > pts[i + 1][0]) i++;
  const [a, b] = [pts[i], pts[i + 1]];
  const t = ease(f, a[0], b[0]);
  const pressed = f >= 150 && f < 214;
  return { x: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t), pressed };
};

const progress = (f: number) => {
  const c = cursor(f);
  if (f < 150) return 0.1 + (f - OPEN) * 0.0004;
  if (f < 214) return Math.min(1, Math.max(0, (c.x - BAR.x) / BAR.w)); // follows the pointer while dragging
  return 0.78 + (f - 214) * 0.0004;
};

const Waves: React.FC<{ paused: boolean }> = ({ paused }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ display: "flex", gap: 3, alignItems: "center", height: 24 }}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} style={{ width: 3, borderRadius: 2, background: "#CCA8B3", height: paused ? 5 : 6 + 14 * Math.abs(Math.sin(f / 4.5 + i * 1.3)) }} />
      ))}
    </div>
  );
};

const Art: React.FC<{ size: number }> = ({ size }) => (
  <div style={{ width: size, height: size, borderRadius: size * 0.2, flexShrink: 0, background: "linear-gradient(145deg,#d99a5b,#8a5a63 55%,#5b4660)", position: "relative", overflow: "hidden" }}>
    <div style={{ position: "absolute", left: "30%", top: "30%", width: "40%", height: "40%", borderRadius: "50%", background: "rgba(255,200,170,0.75)" }} />
  </div>
);

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const Player: React.FC<{ f: number }> = ({ f }) => {
  const p = progress(f);
  const line = Math.min(LYRICS.length - 1, Math.floor(p * LYRICS.length * 1.05));
  const px = (r: Rect) => ({ position: "absolute" as const, left: r.x, top: r.y, width: r.w, height: r.h });
  return (
    <div style={{ fontFamily: FONT }}>
      <div style={{ position: "absolute", left: BODY.x + 24, top: BODY.y + 92 }}>
        <Art size={190} />
        <div style={{ position: "absolute", right: -8, bottom: -8, width: 26, height: 26, borderRadius: 13, background: "#1ED760", border: "3px solid #120F17" }} />
      </div>
      <div style={{ ...px(R(BODY.x + 262, BODY.y + 84, 300, 40)), textAlign: "center", color: C.text, fontWeight: 800, fontSize: 24 }}>Night Drive</div>
      <div style={{ ...px(R(BODY.x + 262, BODY.y + 122, 300, 26)), textAlign: "center", color: C.warning, fontWeight: 600, fontSize: 18 }}>Sample Artist</div>
      <div style={{ ...px(BAR), borderRadius: 3, background: "rgba(255,255,255,0.14)" }} />
      <div style={{ ...px(R(BAR.x, BAR.y, BAR.w * p, BAR.h)), borderRadius: 3, background: C.warning }} />
      <div style={{ position: "absolute", left: BAR.x + BAR.w * p - 7, top: BAR.y - 4, width: 14, height: 14, borderRadius: 7, background: "#fff", opacity: f >= 132 && f < 224 ? 1 : 0 }} />
      <div style={{ position: "absolute", left: BAR.x, top: BAR.y + 14, width: BAR.w, display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 13, color: C.text2 }}><span>{mmss(p * TOTAL)}</span><span>{mmss(TOTAL)}</span></div>
      <svg width="300" height="44" viewBox="0 0 300 44" style={{ position: "absolute", left: BODY.x + 262, top: BODY.y + 296 }} fill={C.text}>
        <path d="M82 22l22-14v28zM78 8h4v28h-4z" /><rect x="136" y="6" width="9" height="32" rx="2" /><rect x="155" y="6" width="9" height="32" rx="2" /><path d="M218 22l-22-14v28zM218 8h4v28h-4z" />
      </svg>
      <div style={{ position: "absolute", left: BODY.x + 596, top: BODY.y + 40, width: 1, height: 320, background: C.panelBorder }} />
      <div style={{ position: "absolute", left: BODY.x + 628, top: BODY.y + 40, width: 480, height: 320, overflow: "hidden" }}>
        <div style={{ translate: `0 ${160 - line * 44 - 14}px` }}>
          {LYRICS.map((t, i) => (
            <div key={t} style={{ height: 44, display: "flex", alignItems: "center", fontWeight: i === line ? 800 : 500, fontSize: i === line ? 26 : 20, color: i === line ? C.text : "rgba(158,153,168,0.75)" }}>{t}</div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const MusicScene: React.FC = () => {
  const f = useCurrentFrame();
  const p = ease(f, OPEN, OPEN + 26);
  const c = cursor(f);
  const overWaves = f > 20 && f < 86;
  const paused = f > 52 && f < 86;
  const w = lerp(PILL.w, PANEL.w, p), h = lerp(PILL.h, PANEL.h, p);
  const zoom = useContext(Camera) ? 1 + 0.24 * p : 1;
  return (
    <AbsoluteFill style={{ transformOrigin: "960px 0px", scale: String(zoom) }}>
      <Desktop />
      <NotchBody w={w} h={h} radius={lerp(14, 34, p)}>
        <div style={{ position: "absolute", left: w / 2 - W / 2, top: 0, width: W, height: 1080 }}>
          {p < 0.35 && (
            <div style={{ position: "absolute", left: W / 2 - PILL.w / 2, top: 0, width: PILL.w, height: PILL.h, opacity: 1 - p * 3, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 16px" }}>
              <Art size={22} />
              <div style={{ width: 30, display: "grid", placeItems: "center" }}>
                {overWaves ? <svg width="14" height="16" viewBox="0 0 14 16" fill="#fff">{paused ? <path d="M2 1l11 7-11 7z" /> : <><rect x="1" y="1" width="4" height="14" rx="1" /><rect x="9" y="1" width="4" height="14" rx="1" /></>}</svg> : <Waves paused={false} />}
              </div>
            </div>
          )}
          <div style={{ opacity: ease(f, OPEN + 12, OPEN + 30) }}><Header tab="music" /><Player f={f} /></div>
        </div>
      </NotchBody>
      <Arrow x={c.x} y={c.y} press={c.pressed ? 1 : 0} />
    </AbsoluteFill>
  );
};
