import React, { createContext, useContext } from "react";
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { Desktop } from "./Desktop";
import { BODY, NOTCH, PANEL, R, Rect, Tab, W, center } from "./geo";
import { Header, Meters, Workspace } from "./NotchUI";
import { C, FONT, MONO } from "./theme";
import { Arrow, Box, ClickRing, Companion, NotchBody, clamp } from "./ui";

// One self-contained scene per feature. The promo plays them after its opening; the website shows each one on its card.

/** On in the promo: the camera moves in on the notch and device scenes sit lower. Off in the cropped website clips. */
export const Camera = createContext(false);

const ease = (f: number, a: number, b: number) => interpolate(f, [a, b], [0, 1], { ...clamp, easing: (t) => t * t * (3 - 2 * t) });
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const OFF: [number, number] = [1600, 800]; // where the cursor waits, just outside the website crop

// ---------- cursor ----------

type Stop = [frame: number, x: number, y: number];
const to = (f: number, r: Rect): Stop => [f, center(r).x, center(r).y];
const along = (stops: Stop[], f: number) => {
  let i = 0;
  while (i < stops.length - 2 && f > stops[i + 1][0]) i++;
  const [a, b] = [stops[i], stops[i + 1]];
  const t = ease(f, a[0], b[0]);
  return { x: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t) };
};
const Mouse: React.FC<{ stops: Stop[]; clicks?: number[]; held?: [number, number] }> = ({ stops, clicks = [], held }) => {
  const f = useCurrentFrame();
  const press = Math.max(0, ...clicks.map((c) => interpolate(f, [c - 1, c + 2, c + 8], [0, 1, 0], clamp)), held && f >= held[0] && f < held[1] ? 1 : 0);
  return (
    <>
      {clicks.map((c) => <ClickRing key={c} at={c} {...along(stops, c)} />)}
      <Arrow {...along(stops, f)} press={press} />
    </>
  );
};

// ---------- the notch: closed, showing an alert, or open ----------

const ALERT_W = 440;
type NotchProps = { p?: number; tab?: Tab; a?: number; alertH?: number; alert?: React.ReactNode; face?: React.ReactNode; children?: React.ReactNode };
const Notch: React.FC<NotchProps> = ({ p = 0, tab = "", a = 0, alertH = 0, alert, face, children }) => {
  const w = lerp(lerp(NOTCH.w, ALERT_W, a), PANEL.w, p), h = lerp(lerp(NOTCH.h, alertH, a), PANEL.h, p);
  const layer = (opacity: number, node: React.ReactNode) => opacity > 0.01 && <div style={{ position: "absolute", left: w / 2 - W / 2, top: 0, width: W, height: 1080, opacity }}>{node}</div>;
  return (
    <NotchBody w={w} h={h} radius={lerp(lerp(14, 28, a), 34, p)}>
      {layer(1 - Math.min(1, 3 * Math.max(a, p)), <div style={{ position: "absolute", left: W / 2 - 11, top: 6 }}>{face ?? <Companion size={22} />}</div>)}
      {layer(ease(a, 0.5, 1) * (1 - Math.min(1, 3 * p)), alert)}
      {layer(ease(p, 0.5, 1), <><Header tab={tab} />{children}</>)}
    </NotchBody>
  );
};

const NotchScene: React.FC<NotchProps & { over?: React.ReactNode; under?: React.ReactNode }> = ({ over, under, ...n }) => {
  const zoom = 1 + 0.4 * (n.a ?? 0) * (1 - (n.p ?? 0)) + (useContext(Camera) ? 0.24 * (n.p ?? 0) : 0);
  return (
    <AbsoluteFill style={{ transformOrigin: "960px 0px", scale: String(zoom) }}>
      <Desktop />{under}<Notch {...n} />{over}
    </AbsoluteFill>
  );
};

const pill = (on: boolean, extra: React.CSSProperties = {}): React.CSSProperties => ({ borderRadius: 999, background: on ? C.accent : "rgba(255,255,255,0.12)", color: on ? C.ink : C.text, fontFamily: FONT, fontWeight: 600, fontSize: 14, display: "grid", placeItems: "center", ...extra });

// ---------- Claude Code ----------

const CLAUDE = { ask: 16, allow: 90, done: 126, open: 186, allow2: 254, frames: 306 };
const ALLOW = R(W / 2 - ALERT_W / 2 + 18, 150, 76, 36);
const ALLOW2 = R(BODY.x + BODY.w - 314, BODY.y + 102, 70, 34);

const Answers: React.FC<{ x: number; y: number; h: number }> = ({ x, y, h }) => (
  <>
    <Box r={R(x, y, h * 2.1, h)} style={pill(true)}>Allow</Box>
    <Box r={R(x + h * 2.1 + 10, y, h * 3.4, h)} style={pill(false)}>Always allow</Box>
    <Box r={R(x + h * 5.5 + 20, y, h * 1.9, h)} style={pill(false)}>Deny</Box>
  </>
);
const What: React.FC<{ r: Rect; verb: string; what: string }> = ({ r, verb, what }) => (
  <Box r={r} style={{ borderRadius: 10, background: "rgba(255,255,255,0.07)", fontFamily: MONO, fontSize: 15, color: C.text, display: "flex", alignItems: "center", gap: 10, paddingLeft: 12, boxSizing: "border-box" }}><span style={{ color: C.text2 }}>{verb}</span>{what}</Box>
);

const ClaudeAlert: React.FC<{ ask: boolean }> = ({ ask }) => {
  const x = W / 2 - ALERT_W / 2 + 18;
  return (
    <div style={{ fontFamily: FONT }}>
      <div style={{ position: "absolute", left: x, top: 46 }}><Companion size={36} /></div>
      <div style={{ position: "absolute", left: x + 50, top: 43, color: C.text, fontWeight: 700, fontSize: 17 }}>{ask ? "Claude needs your permission" : "Claude is done"}</div>
      <div style={{ position: "absolute", left: x + 50, top: 66, color: C.text2, fontSize: 14 }}>acme-app · Fix the cart total</div>
      {ask ? <><What r={R(x, 98, ALERT_W - 36, 40)} verb="Run" what="npm test" /><Answers x={ALLOW.x} y={ALLOW.y} h={ALLOW.h} /></>
        : <div style={{ position: "absolute", left: x, top: 98, color: C.text, fontSize: 15 }}>The discount is applied once now, and I added a test.</div>}
    </div>
  );
};

const ClaudeRow: React.FC<{ y: number; h?: number; color: string; title: string; folder: string; state: string; children?: React.ReactNode }> = ({ y, h = 50, color, title, folder, state, children }) => (
  <Box r={R(BODY.x + 16, y, BODY.w - 32, h)} style={{ borderRadius: 14, background: "rgba(255,255,255,0.05)", fontFamily: FONT, overflow: "hidden" }}>
    <div style={{ height: 50, display: "flex", alignItems: "center", gap: 12, padding: "0 18px", fontSize: 17, color: C.text }}>
      <div style={{ width: 11, height: 11, borderRadius: 6, background: color }} />{title}
      <span style={{ fontFamily: MONO, fontSize: 13, color: C.text2 }}>{folder}</span>
      <span style={{ marginLeft: "auto", fontSize: 15, color: state === "Needs you" ? C.warning : C.text2 }}>{state}</span>
    </div>
    {children}
  </Box>
);

export const ClaudeScene: React.FC = () => {
  const f = useCurrentFrame();
  const ask = f < CLAUDE.done - 6;
  const a = ask ? Math.min(ease(f, CLAUDE.ask, CLAUDE.ask + 18), 1 - ease(f, CLAUDE.allow + 5, CLAUDE.allow + 18)) : ease(f, CLAUDE.done, CLAUDE.done + 18);
  const p = ease(f, CLAUDE.open + 3, CLAUDE.open + 27);
  const answered = f >= CLAUDE.allow2 + 3;
  const first = lerp(102, 50, ease(f, CLAUDE.allow2 + 3, CLAUDE.allow2 + 15));
  const top = BODY.y + 48;
  return (
    <NotchScene p={p} tab="claude" a={a} alertH={ask ? 206 : 136} alert={<ClaudeAlert ask={ask} />}
      over={<Mouse clicks={[CLAUDE.allow, CLAUDE.open, CLAUDE.allow2]} stops={[[0, ...OFF], [40, ...OFF], to(CLAUDE.allow - 8, ALLOW), to(CLAUDE.allow + 14, ALLOW), [CLAUDE.open - 12, 1090, 58], [CLAUDE.open + 24, 1090, 58], to(CLAUDE.allow2 - 8, ALLOW2), to(CLAUDE.allow2 + 14, ALLOW2), [CLAUDE.frames, ...OFF]]} />}>
      <Box r={BODY} style={{ borderRadius: 18, background: "rgba(0,0,0,0.3)" }} />
      <div style={{ position: "absolute", left: BODY.x + 18, top: BODY.y + 16, width: BODY.w - 36, display: "flex", justifyContent: "space-between", fontFamily: FONT, fontSize: 14, color: C.text2 }}><span>Claude Code tasks</span><span style={{ color: C.accent }}>Disconnect</span></div>
      <ClaudeRow y={top} h={first} color={answered ? C.accent : C.warning} title="Write the release notes" folder="acme-app" state={answered ? "Working" : "Needs you"}>
        {!answered && <div style={{ position: "absolute", left: -(BODY.x + 16), top: -top }}><What r={R(BODY.x + 32, ALLOW2.y, 740, 34)} verb="Edit" what="CHANGELOG.md" /><Answers x={ALLOW2.x} y={ALLOW2.y} h={ALLOW2.h} /></div>}
      </ClaudeRow>
      <ClaudeRow y={top + first + 8} color={C.accent} title="Speed up the build" folder="acme-api" state="Working · 4 min" />
      <ClaudeRow y={top + first + 66} color={C.success} title="Fix the cart total" folder="acme-app" state="Done" />
      <Meters />
    </NotchScene>
  );
};

// ---------- usage limits ----------

const LIMITS = { open: 14, frames: 150 };
export const LimitsScene: React.FC = () => {
  const f = useCurrentFrame();
  const z = ease(f, LIMITS.open + 22, LIMITS.open + 50);
  const promo = useContext(Camera);
  return (
    <AbsoluteFill style={{ transformOrigin: "781px 512px", scale: String(lerp(1, promo ? 2 : 1.55, z)), translate: `${179 * z}px ${(promo ? 60 : -40) * z}px` }}>
      <Camera.Provider value={false}>
        <NotchScene p={ease(f, LIMITS.open, LIMITS.open + 24)}><Workspace /><Meters grow={ease(f, LIMITS.open + 34, LIMITS.open + 80)} /></NotchScene>
      </Camera.Provider>
    </AbsoluteFill>
  );
};

// ---------- files ----------

const FILES = { grab: 28, open: 62, drop: 116, send: 164, frames: 224 };
const AIR = R(BODY.x, BODY.y, 234, BODY.h);
const SHELF = R(BODY.x + 246, BODY.y, BODY.w - 246, BODY.h);
const SEND = R(AIR.x + 42, AIR.y + 224, 150, 36);
const FILE_HOME: [number, number] = [1470, 600];
const SHEET = R(W / 2 - 170, 596, 340, 116);

const FileIcon: React.FC<{ name: string; kind: string; color: string; dim?: boolean }> = ({ name, kind, color, dim }) => (
  <div style={{ width: 120, display: "grid", justifyItems: "center", gap: 8, fontFamily: FONT, fontSize: 14, color: "#fff", opacity: dim ? 0.35 : 1 }}>
    <svg width="62" height="74" viewBox="0 0 62 74"><path d="M6 0h34l22 22v46a6 6 0 01-6 6H6a6 6 0 01-6-6V6a6 6 0 016-6z" fill="#F4F2EF" /><path d="M40 0l22 22H46a6 6 0 01-6-6z" fill="#CFCBD6" /><rect x="8" y="42" width="46" height="20" rx="5" fill={color} /><text x="31" y="56.500" textAnchor="middle" fontSize="12" fontWeight="800" fontFamily={FONT} fill="#fff">{kind}</text></svg>
    {name}
  </div>
);

export const FilesScene: React.FC = () => {
  const f = useCurrentFrame();
  const stops: Stop[] = [[0, ...OFF], [FILES.grab - 6, FILE_HOME[0], FILE_HOME[1] + 30], [FILES.grab + 4, FILE_HOME[0], FILE_HOME[1] + 30], [FILES.open + 8, W / 2 + 40, 60], to(FILES.drop - 6, R(SHELF.x + 400, SHELF.y + 130, 0, 0)), to(FILES.drop + 6, R(SHELF.x + 400, SHELF.y + 130, 0, 0)), to(FILES.send - 8, SEND), to(FILES.send + 16, SEND), [FILES.frames, ...OFF]];
  const c = along(stops, f);
  const dragging = f >= FILES.grab && f < FILES.drop;
  const dropped = f >= FILES.drop;
  const over = dragging && f > FILES.drop - 24;
  const sent = ease(f, FILES.send + 24, FILES.send + 46);
  const zone = (r: Rect, hot: boolean): React.ReactNode => <Box r={r} style={{ borderRadius: 20, background: `rgba(0,0,0,${hot ? 0.55 : 0.3})`, border: `2px dashed ${hot ? C.accent : "rgba(255,255,255,0.3)"}`, boxSizing: "border-box" }} />;
  const shelf: [string, string, string][] = [["Boarding.pdf", "PDF", "#D9534F"], ["Logo.svg", "SVG", "#7A9ED1"], ...(dropped ? [["Invoice.pdf", "PDF", "#D9534F"] as [string, string, string]] : [])];
  const pop = interpolate(f, [FILES.drop, FILES.drop + 6, FILES.drop + 12], [0.7, 1.08, 1], clamp);
  return (
    <NotchScene p={ease(f, FILES.open, FILES.open + 22)} tab="files"
      under={<div style={{ position: "absolute", left: FILE_HOME[0] - 60, top: FILE_HOME[1] - 10, opacity: dropped ? 0 : 1 }}><FileIcon name="Invoice.pdf" kind="PDF" color="#D9534F" dim={dragging} /></div>}
      over={<>
        <Box r={SHEET} style={{ borderRadius: 18, background: "rgba(44,42,50,0.97)", boxShadow: "0 24px 60px rgba(0,0,0,0.5)", opacity: ease(f, FILES.send + 6, FILES.send + 16), fontFamily: FONT, color: "#fff", display: "flex", alignItems: "center", gap: 18, padding: "0 22px", boxSizing: "border-box" }}>
          <svg width="60" height="60" viewBox="0 0 60 60" style={{ flexShrink: 0 }}><circle cx="30" cy="30" r="26" fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="4" /><circle cx="30" cy="30" r="26" fill="none" stroke="#4C9BF5" strokeWidth="4" strokeLinecap="round" pathLength={1} strokeDasharray={`${sent} 1`} transform="rotate(-90 30 30)" /><rect x="21" y="14" width="18" height="32" rx="4" fill="none" stroke="#fff" strokeWidth="2.500" /></svg>
          <div><div style={{ fontWeight: 700, fontSize: 18 }}>iPhone</div><div style={{ fontSize: 15, color: "rgba(255,255,255,0.65)" }}>{sent >= 1 ? "3 files sent" : "Sending 3 files"}</div></div>
        </Box>
        {dragging && <div style={{ position: "absolute", left: c.x - 60, top: c.y - 40, opacity: 0.85 }}><FileIcon name="Invoice.pdf" kind="PDF" color="#D9534F" /></div>}
        <Mouse stops={stops} clicks={[FILES.send]} held={[FILES.grab, FILES.drop]} />
      </>}>
      {zone(AIR, false)}{zone(SHELF, over)}
      <Box r={AIR} style={{ fontFamily: FONT, color: C.text, textAlign: "center" }}>
        <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke={C.text} strokeWidth="1.600" strokeLinecap="round" style={{ marginTop: 106 }}><path d="M12 21l-3.500-4h7zM7 15.500a7 7 0 1110 0M4 18a11 11 0 1116 0" /></svg>
        <div style={{ fontWeight: 700, fontSize: 18, marginTop: 8 }}>AirDrop</div>
      </Box>
      <Box r={SEND} style={pill(false, { background: "rgba(255,255,255,0.18)" })}>Send shelf ({shelf.length})</Box>
      <div style={{ position: "absolute", left: SHELF.x + 20, top: SHELF.y + 18, width: SHELF.w - 40, display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 14, color: C.text2 }}><span>{shelf.length} on the shelf — drag them out anywhere</span><span style={{ color: C.accent }}>Clear</span></div>
      <div style={{ position: "absolute", left: SHELF.x + 24, top: SHELF.y + 76, display: "flex", gap: 24 }}>{shelf.map(([n, k, col], i) => <div key={n} style={{ scale: String(i === 2 ? pop : 1) }}><FileIcon name={n} kind={k} color={col} /></div>)}</div>
      <Meters />
    </NotchScene>
  );
};

// ---------- make it yours: features and companions ----------

const YOURS = { balanced: 48, claude: 94, page: 134, pick: 182, pick2: 226, frames: 276 };
const WIN = R(420, 62, 1080, 640);
const SIDE_W = 214;
const PAGE = R(WIN.x + SIDE_W + 32, WIN.y + 26, WIN.w - SIDE_W - 64, WIN.h - 50);
const SECTIONS = ["General", "Features", "Focus", "Tasks", "Calendar", "Reminders", "Companion", "Buddy Pass", "Provider Accounts", "Sync with PC", "Keep Awake", "Privacy", "What's New"];
const section = (i: number) => R(WIN.x + 12, WIN.y + 52 + i * 43, SIDE_W - 24, 36);
const FEATURES: [string, boolean][] = [["Tasks", true], ["Focus timer", true], ["Reminders", false], ["Notepad", true], ["Calendar & meetings", true], ["Companion", true], ["Buddy Pass", false], ["Insights", false], ["Usage meters", false], ["Keep Awake", false], ["Files & AirDrop", true], ["Claude Code", false], ["Global shortcut", true], ["Music player", true]]; // on in the Balanced preset
const feature = (i: number) => R(PAGE.x + (i % 2) * (PAGE.w / 2 + 6), PAGE.y + 134 + Math.floor(i / 2) * 60, PAGE.w / 2 - 6, 52);
const toggle = (i: number) => { const r = feature(i); return R(r.x + r.w - 62, r.y + 13, 46, 26); };
const PRESETS: [string, number, number][] = [["Minimal", 0, 104], ["Balanced", 114, 112], ["Everything", 236, 122]];
const preset = (i: number) => R(PAGE.x + PRESETS[i][1], PAGE.y + 74, PRESETS[i][2], 38);

type Pet = { title: string; tile: number; hover: [tile: number, ms: number][] }; // tiles and timings from BOO/Resources/Companions.json
const blink = (title: string, t: number): Pet => ({ title, tile: t, hover: [[t + 2, 110], [t, 80], [t + 2, 110], [t, 700]] });
const jump = (title: string, t: number): Pet => ({ title, tile: t, hover: [[t + 2, 70], [t + 3, 150], [t + 2, 70], [t, 90], [t + 2, 60], [t, 700]] });
const wiggle = (title: string, t: number, a = 2): Pet => ({ title, tile: t, hover: [[t + a, 80], [t + a + 1, 80], [t + a, 80], [t + a + 1, 80], [t, 680]] });
const flap = (title: string, t: number, a = 2): Pet => ({ title, tile: t, hover: [[t + a, 320], [t, 320]] });
const PETS = [blink("Astronaut", 99), flap("Ghost", 573), blink("Robot", 960), jump("Ninja", 805), blink("Wizard", 1347), jump("Pirate", 862), blink("Cat", 283), blink("Fox", 553), blink("Panda", 822), jump("Dog", 424), wiggle("Owl", 815), jump("Penguin", 841), wiggle("Rabbit", 934), blink("Dinosaur", 408), blink("Bear", 164), flap("Bee", 170), wiggle("Avocado", 107), jump("Taco", 1133)];
PETS[2].hover = [[961, 110], [960, 80], [961, 110], [960, 700]];
const petTile = (i: number) => R(PAGE.x + 196 + (i % 6) * 98, PAGE.y + 116 + Math.floor(i / 6) * 128, 90, 118);

const Sprite: React.FC<{ pet: Pet; size: number; live?: boolean }> = ({ pet, size, live }) => {
  const f = useCurrentFrame();
  const total = pet.hover.reduce((n, s) => n + s[1], 0);
  let t = ((f / 30) * 1000) % total, tile = pet.tile;
  if (live) for (const [id, ms] of pet.hover) { if (t < ms) { tile = id; break; } t -= ms; }
  const k = size / 16;
  return <div style={{ width: size, height: size, overflow: "hidden", position: "relative" }}><Img src={staticFile("companions.png")} style={{ position: "absolute", left: -(tile % 64) * size, top: -Math.floor(tile / 64) * size, width: 1024 * k, height: 352 * k, maxWidth: "none", imageRendering: "pixelated" }} /></div>;
};

export const YoursScene: React.FC = () => {
  const f = useCurrentFrame();
  const zoom = useContext(Camera) ? 1.2 : 1;
  const companions = f >= YOURS.page + 2;
  const pet = f >= YOURS.pick2 ? PETS[0] : f >= YOURS.pick ? PETS[7] : null;
  const isOn = (i: number) => (i === 11 && f >= YOURS.claude ? ease(f, YOURS.claude, YOURS.claude + 6) : FEATURES[i][1] ? 1 : 1 - ease(f, YOURS.balanced + i, YOURS.balanced + i + 6));
  const face = pet ? <Sprite pet={pet} size={24} live /> : undefined;
  return (
    <AbsoluteFill style={{ transformOrigin: "960px 0px", scale: String(zoom) }}>
      <Desktop />
      <Box r={WIN} style={{ borderRadius: 16, background: "#1F1D24", boxShadow: "0 40px 100px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(255,255,255,0.08)" }} />
      <Box r={R(WIN.x, WIN.y, SIDE_W, WIN.h)} style={{ borderRadius: "16px 0 0 16px", background: "#29262F" }} />
      {["#ff5f57", "#febc2e", "#28c840"].map((c, i) => <Box key={c} r={R(WIN.x + 18 + i * 21, WIN.y + 18, 13, 13)} style={{ borderRadius: 7, background: c }} />)}
      {SECTIONS.map((s, i) => <Box key={s} r={section(i)} style={{ borderRadius: 8, background: i === (companions ? 6 : 1) ? "rgba(184,173,235,0.25)" : "transparent", color: C.text, fontFamily: FONT, fontSize: 16, fontWeight: 500, display: "flex", alignItems: "center", paddingLeft: 14, boxSizing: "border-box" }}>{s}</Box>)}
      <div style={{ position: "absolute", left: PAGE.x, top: PAGE.y, fontFamily: FONT, fontWeight: 800, fontSize: 34, color: C.text }}>{companions ? "Companion" : "Features"}</div>
      {companions ? (
        <>
          <Box r={R(PAGE.x, PAGE.y + 64, 176, 232)} style={{ borderRadius: 16, background: "rgba(184,173,235,0.16)", display: "grid", placeItems: "center", alignContent: "center", gap: 14, fontFamily: FONT, fontSize: 18, fontWeight: 700, color: C.text }}>{pet ? <Sprite pet={pet} size={128} live /> : <Companion size={104} />}{pet?.title ?? "Boo"}</Box>
          <Box r={R(PAGE.x + 196, PAGE.y + 64, 580, 40)} style={{ borderRadius: 10, background: "rgba(255,255,255,0.07)", color: C.text2, fontFamily: FONT, fontSize: 16, display: "flex", alignItems: "center", paddingLeft: 14, boxSizing: "border-box" }}>Search 442 companions</Box>
          {PETS.map((q, i) => <Box key={q.title} r={petTile(i)} style={{ borderRadius: 12, background: `rgba(255,255,255,${q === pet ? 0.12 : 0.05})`, boxShadow: q === pet ? `inset 0 0 0 2.5px ${C.accent}` : "none", display: "grid", placeItems: "center", alignContent: "center", gap: 8, fontFamily: FONT, fontSize: 13, fontWeight: q === pet ? 700 : 500, color: C.text }}><Sprite pet={q} size={64} live={q === pet} />{q.title}</Box>)}
        </>
      ) : (
        <>
          {PRESETS.map(([l], i) => <Box key={l} r={preset(i)} style={{ borderRadius: 10, background: i === 1 && f >= YOURS.balanced ? C.accent : "rgba(255,255,255,0.12)", color: i === 1 && f >= YOURS.balanced ? C.ink : C.text, fontFamily: FONT, fontSize: 16, fontWeight: 600, display: "grid", placeItems: "center" }}>{l}</Box>)}
          {FEATURES.map(([l], i) => {
            const on = isOn(i);
            return (
              <React.Fragment key={l}>
                <Box r={feature(i)} style={{ borderRadius: 12, background: "rgba(255,255,255,0.05)", color: C.text, fontFamily: FONT, fontSize: 17, fontWeight: 500, display: "flex", alignItems: "center", paddingLeft: 16, boxSizing: "border-box", opacity: 0.6 + 0.4 * on }}>{l}</Box>
                <Box r={toggle(i)} style={{ borderRadius: 13, background: on > 0.5 ? C.accent : "rgba(255,255,255,0.18)" }}><div style={{ position: "absolute", top: 3, left: 3 + 20 * on, width: 20, height: 20, borderRadius: 10, background: "#fff" }} /></Box>
              </React.Fragment>
            );
          })}
        </>
      )}
      <Notch face={face} />
      <Mouse clicks={[YOURS.balanced, YOURS.claude, YOURS.page, YOURS.pick, YOURS.pick2]} stops={[[0, ...OFF], to(YOURS.balanced - 8, preset(1)), to(YOURS.balanced + 12, preset(1)), to(YOURS.claude - 8, toggle(11)), to(YOURS.claude + 10, toggle(11)), to(YOURS.page - 6, section(6)), to(YOURS.page + 12, section(6)), to(YOURS.pick - 8, petTile(7)), to(YOURS.pick + 12, petTile(7)), to(YOURS.pick2 - 8, petTile(0)), to(YOURS.pick2 + 18, petTile(0)), [YOURS.frames, ...OFF]]} />
    </AbsoluteFill>
  );
};

// ---------- two devices ----------

const Devices: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const promo = useContext(Camera);
  return (
    <AbsoluteFill style={{ background: "linear-gradient(165deg,#141a24,#232c3d)" }}>
      <AbsoluteFill style={{ transformOrigin: "960px 378px", scale: promo ? "1.25" : "1", translate: promo ? "0 90px" : "0 46px" }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

/** A computer: bezel, wallpaper and stand. Children use stage coordinates. */
const Computer: React.FC<{ r: Rect; name: string; pc?: boolean; children: React.ReactNode }> = ({ r, name, pc, children }) => (
  <>
    <Box r={R(r.x + r.w / 2 - 60, r.y + r.h, 120, 46)} style={{ background: "#565B66" }} />
    <Box r={R(r.x + r.w / 2 - 110, r.y + r.h + 44, 220, 10)} style={{ background: "#7A808C", borderRadius: 5 }} />
    <Box r={R(r.x - 12, r.y - 12, r.w + 24, r.h + 24)} style={{ borderRadius: pc ? 12 : 22, background: "#0B0C10", boxShadow: "0 30px 80px rgba(0,0,0,0.45)" }} />
    <Box r={r} style={{ borderRadius: pc ? 4 : 12, overflow: "hidden", background: pc ? "linear-gradient(160deg,#16365f,#2d6a9f)" : "linear-gradient(165deg,#1d3550,#3a5573)" }}>
      {pc && <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 26, background: "rgba(10,16,28,0.7)" }} />}
      <div style={{ position: "absolute", left: -r.x, top: -r.y, width: W, height: 1080 }}>{children}</div>
    </Box>
    <div style={{ position: "absolute", left: r.x, top: r.y + r.h + 68, width: r.w, textAlign: "center", fontFamily: FONT, fontWeight: 600, fontSize: 22, color: "rgba(255,255,255,0.8)" }}>{name}</div>
  </>
);

const Phone: React.FC<{ r: Rect; children: React.ReactNode }> = ({ r, children }) => (
  <>
    <Box r={R(r.x - 9, r.y - 9, r.w + 18, r.h + 18)} style={{ borderRadius: 42, background: "#0B0C10", boxShadow: "0 30px 80px rgba(0,0,0,0.45)" }} />
    <Box r={r} style={{ borderRadius: 34, overflow: "hidden", background: "linear-gradient(170deg,#3b3357,#1d2740)" }}><div style={{ position: "absolute", left: r.w / 2 - 34, top: 10, width: 68, height: 20, borderRadius: 10, background: "#0B0C10" }} /><div style={{ position: "absolute", left: -r.x, top: -r.y, width: W, height: 1080 }}>{children}</div></Box>
    <div style={{ position: "absolute", left: r.x - 40, top: r.y + r.h + 26, width: r.w + 80, textAlign: "center", fontFamily: FONT, fontWeight: 600, fontSize: 22, color: "rgba(255,255,255,0.8)" }}>iPhone</div>
  </>
);

/** A line between two devices with a dot that carries a change across. */
const Link: React.FC<{ x1: number; x2: number; y: number; label: string; on: number; trips: [start: number, end: number, back?: boolean][] }> = ({ x1, x2, y, label, on, trips }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ opacity: on }}>
      <div style={{ position: "absolute", left: x1, top: y, width: x2 - x1, borderTop: "3px dashed rgba(255,255,255,0.3)" }} />
      <div style={{ position: "absolute", left: x1 - 60, top: y - 38, width: x2 - x1 + 120, textAlign: "center", fontFamily: FONT, fontSize: 16, fontWeight: 600, color: "rgba(255,255,255,0.7)" }}>{label}</div>
      {trips.map(([a, b, back]) => f >= a && f <= b && <div key={a} style={{ position: "absolute", left: lerp(back ? x2 : x1, back ? x1 : x2, ease(f, a, b)) - 8, top: y - 7, width: 16, height: 16, borderRadius: 8, background: C.success }} />)}
    </div>
  );
};

const Check: React.FC<{ r: Rect; done: boolean; text: string; note?: string; size?: number; light?: boolean }> = ({ r, done, text, note, size = 17, light }) => {
  const ink = light ? "#fff" : C.ink;
  return (
    <Box r={r} style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: FONT, fontSize: size, fontWeight: 600, color: ink, opacity: done ? 0.55 : 1 }}>
      <div style={{ width: 20, height: 20, borderRadius: 10, flexShrink: 0, border: `2.5px solid ${ink}`, background: done ? ink : "transparent", color: light ? "#1d2740" : "#fff", boxSizing: "border-box", display: "grid", placeItems: "center", fontSize: 12 }}>{done ? "✓" : ""}</div>
      <span style={{ flex: 1, textDecoration: done ? "line-through" : "none" }}>{text}</span>{note && <span style={{ fontSize: size - 4, opacity: 0.6 }}>{note}</span>}
    </Box>
  );
};
const tick = (row: Rect) => R(row.x, row.y + row.h / 2 - 10, 20, 20);

/** The open panel, small, hanging from the top of a device's screen. */
const MiniPanel: React.FC<{ r: Rect; children: React.ReactNode; opacity?: number }> = ({ r, children, opacity = 1 }) => (
  <div style={{ opacity }}><Box r={r} style={{ background: C.panel, borderRadius: "0 0 20px 20px", boxShadow: "0 14px 40px rgba(0,0,0,0.35)" }} /><div style={{ position: "absolute", left: r.x + 16, top: r.y + 12 }}><Companion size={24} /></div><div style={{ position: "absolute", left: r.x + 50, top: r.y + 14, fontFamily: FONT, fontWeight: 800, fontSize: 16, color: C.text }}>BOO</div>{children}</div>
);
const Paper: React.FC<{ r: Rect; bg: string; title: string }> = ({ r, bg, title }) => <Box r={r} style={{ borderRadius: 14, background: bg, fontFamily: FONT, fontWeight: 800, fontSize: 17, color: C.ink, padding: "12px 14px", boxSizing: "border-box" }}>{title}</Box>;

// Mac and PC: pair with a code, then a tick on one shows on the other.
const PAIR = { type: 30, connected: 92, show: 104, tick: 150, tock: 206, frames: 262 };
const CODE = "7K2M-9QXD-4HTR-W3BN";
const MAC = R(330, 90, 560, 370), PC = R(1030, 90, 560, 370);
const rowsOf = (s: Rect) => { const p = R(s.x + 30, s.y, 500, 290); return { panel: p, tasks: R(p.x + 14, p.y + 50, 230, 226), rem: R(p.x + 256, p.y + 50, 230, 226), task: (i: number) => R(p.x + 28, p.y + 92 + i * 42, 206, 34), due: (i: number) => R(p.x + 270, p.y + 92 + i * 42, 204, 34) }; };

const PairScreen: React.FC<{ s: Rect; pc?: boolean }> = ({ s, pc }) => {
  const f = useCurrentFrame();
  const g = rowsOf(s);
  const lag = pc ? 20 : 0; // the change arrives on the other side when the dot does
  const task = f >= PAIR.tick + lag, due = f >= PAIR.tock + 20 - lag;
  const code = ease(f, 6, 18) * (1 - ease(f, PAIR.show - 6, PAIR.show + 4));
  const typed = CODE.slice(0, Math.floor(interpolate(f, [PAIR.type, PAIR.connected - 12], [0, CODE.length], clamp)));
  return (
    <>
      <MiniPanel r={g.panel} opacity={ease(f, PAIR.show, PAIR.show + 12)}>
        <Paper r={g.tasks} bg={C.tasks} title="Today's tasks" /><Paper r={g.rem} bg="#EDE8E0" title="Reminders" />
        {["Write launch post", "Call mom", "Book the hotel"].map((t, i) => <Check key={t} r={g.task(i)} done={i === 0 && task} text={t} size={16} />)}
        {[["Pay rent", "Today"], ["Pick up parcel", "5 PM"], ["Water plants", "Fri"]].map(([t, d], i) => <Check key={t} r={g.due(i)} done={i === 0 && due} text={t} note={d} size={16} />)}
      </MiniPanel>
      <Box r={R(s.x + 60, s.y + 96, s.w - 120, 160)} style={{ borderRadius: 18, background: "rgba(31,29,36,0.97)", opacity: code, fontFamily: FONT, color: C.text, display: "grid", placeItems: "center", alignContent: "center", gap: 16 }}>
        <div style={{ fontSize: 18, fontWeight: 600 }}>{f >= PAIR.connected ? "Connected" : pc ? "Sync with Mac" : "Type this code on your PC"}</div>
        <div style={{ fontFamily: MONO, fontSize: 25, fontWeight: 600, letterSpacing: 0.5, padding: "10px 16px", borderRadius: 10, background: pc ? "rgba(255,255,255,0.08)" : "transparent", color: f >= PAIR.connected ? C.success : C.text, minWidth: 330, minHeight: 32, textAlign: "center" }}>{pc ? typed : CODE}</div>
      </Box>
    </>
  );
};

export const PairScene: React.FC = () => {
  const f = useCurrentFrame();
  const a = tick(rowsOf(MAC).task(0)), b = tick(rowsOf(PC).due(0));
  return (
    <Devices>
      <Computer r={MAC} name="Mac"><PairScreen s={MAC} /></Computer>
      <Computer r={PC} name="Windows PC" pc><PairScreen s={PC} pc /></Computer>
      <Link x1={MAC.x + MAC.w + 20} x2={PC.x - 20} y={280} label="Your Wi-Fi" on={ease(f, PAIR.connected - 6, PAIR.connected + 6)} trips={[[PAIR.connected, PAIR.show + 6], [PAIR.tick + 2, PAIR.tick + 20], [PAIR.tock + 2, PAIR.tock + 20, true]]} />
      <Mouse clicks={[PAIR.tick, PAIR.tock]} stops={[[0, ...OFF], [PAIR.show, ...OFF], to(PAIR.tick - 8, a), to(PAIR.tick + 14, a), to(PAIR.tock - 8, b), to(PAIR.tock + 18, b), [PAIR.frames, ...OFF]]} />
    </Devices>
  );
};

// Mac and iPhone: the big screen, the phone, and what they share.
const BIG = R(340, 84, 800, 420), PHONE = R(1330, 74, 220, 450);
const MOON = "M20 14.500A8.500 8.500 0 119.500 4a7 7 0 0010.500 10.500z";
const Moon: React.FC<{ x: number; y: number; size: number; o: number }> = ({ x, y, size, o }) => <svg width={size} height={size} viewBox="0 0 24 24" fill={C.accent} style={{ position: "absolute", left: x, top: y, opacity: o, scale: String(0.7 + 0.3 * o) }}><path d={MOON} /></svg>;

const QUIET = { start: 48, phone: 74, message: 100, end: 166, frames: 216 };
const GO = R(BIG.x + 325, 268, 150, 42);
export const QuietScene: React.FC = () => {
  const f = useCurrentFrame();
  const running = f >= QUIET.start && f < QUIET.end;
  const left = Math.round(running ? interpolate(f, [QUIET.start, QUIET.message + 14, QUIET.end - 6, QUIET.end], [1500, 1488, 6, 0], clamp) : f < QUIET.start ? 1500 : 300);
  const mac = ease(f, QUIET.start + 4, QUIET.start + 14) * (1 - ease(f, QUIET.end + 2, QUIET.end + 12));
  const phone = ease(f, QUIET.phone, QUIET.phone + 10) * (1 - ease(f, QUIET.end + 16, QUIET.end + 26));
  const msg = ease(f, QUIET.message, QUIET.message + 10);
  const loud = ease(f, QUIET.end + 18, QUIET.end + 28);
  const card = R(BIG.x + 220, 134, 360, 196);
  return (
    <Devices>
      <Computer r={BIG} name="Mac">
        <MiniPanel r={R(BIG.x + 200, BIG.y, 400, 262)}>
          <Box r={card} style={{ borderRadius: 16, background: C.focus, color: "#fff", fontFamily: FONT, textAlign: "center" }}>
            <div style={{ position: "absolute", left: 16, top: 12, fontWeight: 800, fontSize: 18 }}>{f < QUIET.end ? "Focus" : "Break"}</div>
            <div style={{ position: "absolute", left: 0, right: 0, top: 42, fontFamily: MONO, fontSize: 60, fontWeight: 500, letterSpacing: -2 }}>{`${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`}</div>
          </Box>
          <Box r={GO} style={{ borderRadius: 999, background: running ? "rgba(255,255,255,0.26)" : "#fff", color: running ? "#fff" : C.focus, fontFamily: FONT, fontWeight: 800, fontSize: 18, display: "grid", placeItems: "center" }}>{running ? "Pause" : "▶ Start"}</Box>
        </MiniPanel>
        <Box r={R(BIG.x + BIG.w - 190, BIG.y + 14, 176, 40)} style={{ borderRadius: 12, background: "rgba(31,29,36,0.9)", color: C.text, fontFamily: FONT, fontWeight: 600, fontSize: 15, display: "flex", alignItems: "center", paddingLeft: 40, boxSizing: "border-box", opacity: mac }}>Do Not Disturb</Box>
        <Moon x={BIG.x + BIG.w - 180} y={BIG.y + 24} size={20} o={mac} />
      </Computer>
      <Link x1={BIG.x + BIG.w + 26} x2={PHONE.x - 24} y={270} label="Focus" on={mac} trips={[[QUIET.start + 8, QUIET.phone]]} />
      <Phone r={PHONE}>
        <div style={{ position: "absolute", left: PHONE.x, top: PHONE.y + 62, width: PHONE.w, textAlign: "center", fontFamily: FONT, fontWeight: 600, fontSize: 56, color: "#fff" }}>4:25</div>
        <div style={{ position: "absolute", left: PHONE.x, top: PHONE.y + 136, width: PHONE.w, height: 30, opacity: phone, fontFamily: FONT, fontSize: 14, fontWeight: 600, color: C.accent, textAlign: "center", lineHeight: "30px", textIndent: 22 }}>Do Not Disturb</div>
        <Moon x={PHONE.x + 42} y={PHONE.y + 141} size={18} o={phone} />
        <Box r={R(PHONE.x + 12, PHONE.y + 300, PHONE.w - 24, 76)} style={{ borderRadius: 18, background: `rgba(255,255,255,${0.1 + 0.8 * loud})`, color: loud > 0.5 ? C.ink : "#fff", opacity: msg * (0.6 + 0.4 * loud), translate: `0 ${(1 - msg) * 16 - loud * 90}px`, fontFamily: FONT, fontSize: 14, padding: "12px 14px", boxSizing: "border-box", lineHeight: 1.5 }}><b>Mum</b><br />{loud > 0.5 ? "Dinner on Sunday?" : "Silenced"}</Box>
      </Phone>
      <Mouse clicks={[QUIET.start]} stops={[[0, ...OFF], to(QUIET.start - 8, GO), to(QUIET.start + 20, GO), [QUIET.phone + 20, 1000, 640], [QUIET.frames, ...OFF]]} />
    </Devices>
  );
};

const CLOUD = { tick: 48, tap: 112, frames: 176 };
const DUE = [["Pay rent", "Today"], ["Pick up parcel", "5 PM"], ["Call mom", "Fri"]];
const macDue = (i: number) => R(BIG.x + 240, 178 + i * 44, 320, 36);
const phoneDue = (i: number) => R(PHONE.x + 18, PHONE.y + 118 + i * 48, PHONE.w - 34, 36);
export const RemindersScene: React.FC = () => {
  const f = useCurrentFrame();
  const done = (i: number, phone: boolean) => (i === 0 && f >= CLOUD.tick + (phone ? 22 : 0)) || (i === 1 && f >= CLOUD.tap + (phone ? 0 : 22));
  const tap = tick(phoneDue(1));
  return (
    <Devices>
      <Computer r={BIG} name="Mac">
        <MiniPanel r={R(BIG.x + 200, BIG.y, 400, 262)}>
          <Paper r={R(BIG.x + 220, 134, 360, 196)} bg="#EDE8E0" title="Reminders" />
          {DUE.map(([t, d], i) => <Check key={t} r={macDue(i)} done={done(i, false)} text={t} note={d} size={19} />)}
        </MiniPanel>
      </Computer>
      <Link x1={BIG.x + BIG.w + 26} x2={PHONE.x - 24} y={270} label="iCloud" on={1} trips={[[CLOUD.tick + 2, CLOUD.tick + 22], [CLOUD.tap + 2, CLOUD.tap + 22, true]]} />
      <Phone r={PHONE}>
        <div style={{ position: "absolute", left: PHONE.x + 18, top: PHONE.y + 62, fontFamily: FONT, fontWeight: 800, fontSize: 26, color: "#fff" }}>Reminders</div>
        {DUE.map(([t], i) => <Check key={t} r={phoneDue(i)} done={done(i, true)} text={t} size={16} light />)}
        <div style={{ position: "absolute", left: tap.x - 12, top: tap.y - 12, width: 44, height: 44, borderRadius: 22, background: "rgba(255,255,255,0.35)", opacity: interpolate(f, [CLOUD.tap - 14, CLOUD.tap - 4, CLOUD.tap + 4, CLOUD.tap + 14], [0, 1, 1, 0], clamp), scale: String(interpolate(f, [CLOUD.tap - 14, CLOUD.tap], [1.5, 0.9], clamp)) }} />
      </Phone>
      <Mouse clicks={[CLOUD.tick]} stops={[[0, ...OFF], to(CLOUD.tick - 8, tick(macDue(0))), to(CLOUD.tick + 16, tick(macDue(0))), [CLOUD.tap - 20, 1000, 660], [CLOUD.frames, ...OFF]]} />
    </Devices>
  );
};

/** [frame, sound, volume], from the same beats as the visuals. */
export type Cue = [number, string, number];
const click = (...at: number[]): Cue[] => at.map((f) => [f, "click", 0.5]);
export const CUES = {
  claude: [...click(CLAUDE.allow, CLAUDE.open, CLAUDE.allow2), [CLAUDE.ask, "whoosh", 0.25], [CLAUDE.done, "pop", 0.35], [CLAUDE.open + 3, "whoosh", 0.25]] as Cue[],
  limits: [[LIMITS.open, "whoosh", 0.25]] as Cue[],
  files: [...click(FILES.grab, FILES.send), [FILES.open, "whoosh", 0.25], [FILES.drop, "pop", 0.35], [FILES.send + 46, "pop", 0.25]] as Cue[],
  yours: click(YOURS.balanced, YOURS.claude, YOURS.page, YOURS.pick, YOURS.pick2),
  pair: [...click(PAIR.tick, PAIR.tock), [PAIR.connected, "pop", 0.35], [PAIR.tick + 20, "pop", 0.3], [PAIR.tock + 20, "pop", 0.3]] as Cue[],
  quiet: [...click(QUIET.start), [QUIET.end, "pop", 0.35]] as Cue[],
};
export const FRAMES = { claude: CLAUDE.frames, limits: LIMITS.frames, files: FILES.frames, yours: YOURS.frames, pair: PAIR.frames, quiet: QUIET.frames, reminders: CLOUD.frames };
