import { Easing, interpolate } from "remotion";
import { Rect, center, ICON, KA_BUTTON, JOIN, MEET_CLOSE, NOTCH, START, preset, taskCheck } from "./geo";

export const FPS = 30;

/** Named beats (frames). UI state, cursor clicks, camera and sound cues all read from here. */
export const T = {
  openA: 150, check: 243, start: 318, collapseA: 392,
  meet: 462, blob: 470, join: 556, meetClose: 676,
  openB: 722, insights: 790, cup: 884, preset: 936, kaStart: 986, collapseB: 1062,
  outro: 1096, // the opening ends here; the feature acts in BooPromo.tsx follow
};

export type Waypoint = { at: number; x: number; y: number; click?: number };
const wp = (at: number, r: Rect | { x: number; y: number }, click?: number): Waypoint => {
  const p = "w" in r ? center(r) : r;
  return { at, x: p.x, y: p.y, click };
};

const NOTCH_HOVER = { x: NOTCH.x + NOTCH.w / 2, y: 18 };
const REST_A = { x: 1500, y: 760 };

/** The cursor script. Each waypoint is an arrival; a click lands 8 frames after arrival (a deliberate beat). */
export const WAYPOINTS: Waypoint[] = [
  wp(0, { x: 1380, y: 820 }),
  wp(T.openA - 10, NOTCH_HOVER),
  wp(T.check - 8, taskCheck(0), T.check),
  wp(T.start - 8, START, T.start),
  wp(T.start + 52, REST_A),
  wp(T.blob + 30, REST_A),
  wp(T.join - 8, JOIN, T.join),
  wp(T.meetClose - 8, MEET_CLOSE, T.meetClose),
  wp(T.openB - 12, NOTCH_HOVER),
  wp(T.insights - 8, ICON.chart, T.insights),
  wp(T.cup - 8, ICON.cup, T.cup),
  wp(T.preset - 8, preset(3), T.preset),
  wp(T.kaStart - 8, KA_BUTTON, T.kaStart),
  wp(T.collapseB - 14, { x: 1600, y: 800 }),
  wp(T.outro + 20, { x: 1600, y: 800 }),
];

const ease = Easing.bezier(0.45, 0, 0.15, 1);

export const cursorAt = (f: number) => {
  const w = WAYPOINTS;
  let x = w[0].x, y = w[0].y;
  for (let i = 0; i < w.length - 1; i++) {
    const a = w[i], b = w[i + 1];
    const depart = a.click !== undefined ? a.click + 12 : a.at + 6;
    if (f >= b.at) { x = b.x; y = b.y; continue; }
    if (f <= depart) { x = a.x; y = a.y; break; }
    const p = ease((f - depart) / Math.max(1, b.at - depart));
    const dx = b.x - a.x, dy = b.y - a.y;
    const arc = Math.sin(Math.PI * p) * Math.hypot(dx, dy) * 0.05; // a hand never moves in a perfect line
    const len = Math.hypot(dx, dy) || 1;
    x = a.x + dx * p - (dy / len) * arc;
    y = a.y + dy * p + (dx / len) * arc;
    break;
  }
  const click = w.find((k) => k.click !== undefined && f >= k.click - 1 && f <= k.click + 9);
  const press = click ? interpolate(f, [click.click!, click.click! + 3, click.click! + 9], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 0;
  return { x, y, press };
};

export const CLICKS = WAYPOINTS.filter((k) => k.click !== undefined).map((k) => k.click!);

// Camera: zoom about the top centre so the notch never moves. [frame, scale]
const ZOOM: [number, number][] = [
  [0, 1], [T.openA - 4, 1], [T.openA + 30, 1.24], [T.collapseA - 4, 1.24], [T.collapseA + 26, 1],
  [T.blob - 6, 1], [T.blob + 30, 1.34], [T.join + 6, 1.34], [T.join + 34, 1],
  [T.openB - 4, 1], [T.openB + 30, 1.24], [T.collapseB - 4, 1.24], [T.collapseB + 26, 1],
];
export const zoomAt = (f: number) => interpolate(f, ZOOM.map((z) => z[0]), ZOOM.map((z) => z[1]), { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.4, 0, 0.2, 1) });

const lerpIn = (f: number, a: number, d: number) => interpolate(f, [a, a + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.22, 1, 0.36, 1) });
const lerpOut = (f: number, a: number, d: number) => interpolate(f, [a, a + d], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.4, 0, 0.2, 1) });

/** 0 = collapsed notch, 1 = fully open panel. */
export const panelAt = (f: number) => {
  if (f < T.openB - 30) return f < T.collapseA ? lerpIn(f, T.openA, 24) : lerpOut(f, T.collapseA, 20);
  return f < T.collapseB ? lerpIn(f, T.openB, 24) : lerpOut(f, T.collapseB, 20);
};
export const blobAt = (f: number) => Math.min(lerpIn(f, T.blob, 22), lerpOut(f, T.join + 4, 12));
export const meetAt = (f: number) => Math.min(lerpIn(f, T.join + 8, 22), lerpOut(f, T.meetClose, 10));
export const hoverAt = (a: Rect, f: number) => {
  const c = cursorAt(f);
  return c.x >= a.x && c.x <= a.x + a.w && c.y >= a.y && c.y <= a.y + a.h;
};
