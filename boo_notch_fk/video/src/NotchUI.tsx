import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { C, FONT, MONO } from "./theme";
import { BLOB, BODY, CAL, FOCUS, ICON, JOIN, KA_BUTTON, MAIN, MEET, MEET_CLOSE, NOTCH, NOTEPAD, PANEL, REMINDERS, SIDE, START, Rect, TASKS, Tab, preset, taskCheck, taskRow, W } from "./geo";
import { T, blobAt, meetAt, panelAt } from "./timeline";
import { Box, Companion, NotchBody, clamp, useControl } from "./ui";

const sec = (f: number) => (f - T.start) / 30;
const timerText = (f: number) => {
  const s = Math.max(0, 1500 - Math.floor(sec(f)));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const card = (r: Rect, bg: string, extra: React.CSSProperties = {}): React.CSSProperties => ({ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, background: bg, borderRadius: 18, color: C.ink, fontFamily: FONT, overflow: "hidden", ...extra });
const title = (t: string, extra: React.CSSProperties = {}) => <div style={{ position: "absolute", left: 16, top: 14, fontWeight: 800, fontSize: 19, ...extra }}>{t}</div>;

const Ico: React.FC<{ r: Rect; d: string; on?: boolean }> = ({ r, d, on }) => {
  const { hover } = useControl(r);
  return (
    <svg width={r.w} height={r.h} viewBox="0 0 24 24" fill="none" stroke={on ? C.accent : hover ? "#fff" : C.text2} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ position: "absolute", left: r.x, top: r.y }}><path d={d} /></svg>
  );
};

// ---------- views ----------

export const Workspace: React.FC = () => {
  const f = useCurrentFrame();
  const checked = f >= T.check;
  const running = f >= T.start;
  const tasks = ["Finish launch deck", "Check in for Lisbon", "Call mom"];
  const startCtl = useControl(START);
  const ck = useControl(taskCheck(0));
  const checkPop = interpolate(f, [T.check, T.check + 5, T.check + 10], [1, 1.18, 1], clamp);
  return (
    <>
      <div style={card(TASKS, C.tasks)}>{title("Today's tasks")}</div>
      {tasks.map((t, i) => {
        const r = taskRow(i);
        const done = i === 0 && checked;
        const c = taskCheck(i);
        return (
          <React.Fragment key={t}>
            <Box r={r} style={{ background: i === 0 && ck.hover && !done ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.45)", borderRadius: 12, fontFamily: FONT, color: C.ink, fontWeight: 600, fontSize: 18, display: "flex", alignItems: "center", paddingLeft: 46, textDecoration: done ? "line-through" : "none", opacity: done ? 0.55 : 1 }}>{t}</Box>
            <Box r={c} style={{ borderRadius: 11, border: `2.5px solid ${C.ink}`, boxSizing: "border-box", background: done ? C.ink : "transparent", color: "#fff", fontSize: 14, display: "grid", placeItems: "center", scale: String(i === 0 ? checkPop : 1) }}>{done ? "✓" : ""}</Box>
          </React.Fragment>
        );
      })}
      <div style={card(FOCUS, C.focus, { color: "#fff", textAlign: "center" })}>
        {title("Focus", { color: "#fff" })}
        <div style={{ position: "absolute", left: 0, right: 0, top: 56, fontFamily: MONO, fontSize: 60, fontWeight: 500, letterSpacing: -2 }}>{running ? timerText(f) : "25:00"}</div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 130, fontSize: 17, opacity: 0.7 }}>{running ? "Focusing" : "Ready"}</div>
      </div>
      <Box r={START} style={{ borderRadius: 999, background: running ? "rgba(255,255,255,0.26)" : startCtl.hover ? "#fff" : "rgba(255,255,255,0.92)", color: running ? "#fff" : C.focus, fontFamily: FONT, fontWeight: 800, fontSize: 19, display: "grid", placeItems: "center", scale: String(1 - startCtl.press * 0.06) }}>{running ? "Pause" : "▶ Start"}</Box>
      <div style={card(REMINDERS, "#EDE8E0")}>
        {title("Reminders", { fontSize: 18 })}
        {[["Pay rent", "Today"], ["Pick up parcel", "5:00 PM"]].map(([t, d], i) => (
          <div key={t} style={{ position: "absolute", left: 16, right: 16, top: 52 + i * 38, display: "flex", alignItems: "center", gap: 10, fontWeight: 600, fontSize: 16 }}>
            <div style={{ width: 18, height: 18, borderRadius: 9, border: `2.5px solid ${C.ink}`, boxSizing: "border-box" }} />
            <span style={{ flex: 1 }}>{t}</span><span style={{ fontSize: 13, color: C.ink3 }}>{d}</span>
          </div>
        ))}
      </div>
      <div style={card(NOTEPAD, C.notepad)}>
        {title("Notepad")}
        <div style={{ position: "absolute", left: 16, right: 16, top: 52, fontSize: 17, lineHeight: 1.5, fontWeight: 500 }}>Lisbon trip. Gate B14, boarding 18:05. Pack the charger and passport.</div>
      </div>
      <div style={card(CAL, C.calendar)}>
        {title("December 2026")}
        <div style={{ position: "absolute", left: 14, right: 14, top: 50, display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, fontSize: 14, textAlign: "center", fontWeight: 600 }}>
          {Array.from({ length: 21 }, (_, i) => i + 1).map((d) => (
            <div key={d} style={{ height: 26, borderRadius: 13, display: "grid", placeItems: "center", background: d === 17 ? C.ink : "transparent", color: d === 17 ? "#fff" : C.ink }}>{d}</div>
          ))}
        </div>
        <div style={{ position: "absolute", left: 14, right: 14, top: 250, background: C.ink, color: "#fff", borderRadius: 12, padding: "10px 12px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 15, fontWeight: 600 }}>
          <span>4:30 Design review</span>
          <span style={{ background: "#fff", color: C.ink, borderRadius: 999, padding: "3px 10px", fontSize: 12, fontWeight: 800 }}>Join</span>
        </div>
      </div>
    </>
  );
};

const days = [["Thu", 5, 5, 3], ["Fri", 6, 6, 5], ["Sat", 7, 4, 3], ["Sun", 8, 7, 6], ["Mon", 9, 6, 5], ["Tue", 10, 8, 7], ["Wed", 11, 6, 3]] as const;
const Insights: React.FC = () => {
  const f = useCurrentFrame();
  const n = Math.round(interpolate(f, [T.insights + 6, T.insights + 40], [0, 33], clamp));
  const stat = (i: number, l: string, v: string) => (
    <div style={{ position: "absolute", left: 20, right: 20, top: 232 + i * 30, display: "flex", justifyContent: "space-between", fontSize: 17, fontWeight: 600 }}><span>{l}</span><span style={{ fontWeight: 800 }}>{v}</span></div>
  );
  return (
    <>
      <div style={card(SIDE, C.tasks)}>
        <div style={{ position: "absolute", left: 20, top: 18, fontWeight: 800, fontSize: 21 }}>Momentum is building</div>
        <div style={{ position: "absolute", left: 20, top: 58, fontWeight: 600, fontSize: 15 }}>Last 7 days</div>
        <div style={{ position: "absolute", left: 20, top: 78, fontWeight: 800, fontSize: 60, lineHeight: 1 }}>{n}</div>
        <div style={{ position: "absolute", left: 20, top: 144, fontWeight: 600, fontSize: 15 }}>Tasks completed</div>
        <div style={{ position: "absolute", left: 20, right: 20, top: 172, height: 8, borderRadius: 8, background: "rgba(0,0,0,0.15)" }}><div style={{ width: `${interpolate(f, [T.insights + 6, T.insights + 50], [0, 78], clamp)}%`, height: "100%", borderRadius: 8, background: C.ink }} /></div>
        <div style={{ position: "absolute", left: 20, top: 188, fontSize: 13, color: C.ink2 }}>of 42 planned</div>
        {stat(0, "Focus time", "7h 50m")}{stat(1, "Active days", "7 of 7")}{stat(2, "Streak", "12 days")}{stat(3, "Best hours", "10 AM – 12 PM")}
      </div>
      <div style={card(MAIN, "#B3A8D9")}>
        <div style={{ position: "absolute", left: 16, top: 14, display: "flex", gap: 4, background: "rgba(0,0,0,0.12)", borderRadius: 10, padding: 3, fontWeight: 700, fontSize: 15 }}>
          <span style={{ background: "#fff", borderRadius: 8, padding: "4px 18px" }}>Tasks</span><span style={{ padding: "4px 18px" }}>Focus</span>
        </div>
        <div style={{ position: "absolute", right: 18, top: 20, fontWeight: 700, fontSize: 15 }}>5 Dec – 11 Dec</div>
        <div style={{ position: "absolute", left: 28, right: 28, top: 70, height: 300, display: "flex", gap: 26 }}>
          {days.map(([d, num, planned, done], i) => {
            const g = interpolate(f, [T.insights + 10 + i * 4, T.insights + 36 + i * 4], [0, 1], { ...clamp });
            return (
              <div key={d} style={{ flex: 1, textAlign: "center", fontWeight: 700, fontSize: 15 }}>
                <div style={{ height: 230, position: "relative" }}>
                  <div style={{ position: "absolute", bottom: 0, width: "100%", height: (planned / 8) * 230 * g, borderRadius: 7, background: "rgba(23,25,28,0.22)" }} />
                  <div style={{ position: "absolute", bottom: 0, width: "100%", height: (done / 8) * 230 * g, borderRadius: 7, background: C.ink }} />
                </div>
                <div style={{ marginTop: 8 }}>{d}</div><div style={{ fontSize: 13, color: C.ink3 }}>{num}</div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};

const Toggle: React.FC<{ y: number; label: string; on: boolean }> = ({ y, label, on }) => (
  <div style={{ position: "absolute", left: 16, right: 16, top: y, display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 15, fontWeight: 600 }}>
    <span>{label}</span>
    <div style={{ width: 38, height: 22, borderRadius: 11, background: on ? C.ink : "rgba(0,0,0,0.2)", position: "relative" }}><div style={{ position: "absolute", top: 2, left: on ? 18 : 2, width: 18, height: 18, borderRadius: 9, background: "#fff" }} /></div>
  </div>
);

const KeepAwake: React.FC = () => {
  const f = useCurrentFrame();
  const started = f >= T.kaStart;
  const hours = f >= T.preset ? 4 : 1;
  const left = Math.max(0, hours * 3600 - Math.floor((f - T.kaStart) / 30));
  const btn = useControl(KA_BUTTON);
  const labels = ["30m", "1h", "2h", "4h", "8h"];
  const selected = f >= T.preset ? 3 : 1;
  return (
    <>
      <div style={card(SIDE, C.tasks)}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={C.ink} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ position: "absolute", left: 16, top: 16, opacity: started ? 1 : 0.55 }}><path d="M4 8h12v6a4 4 0 01-4 4H8a4 4 0 01-4-4zM16 9h2a2 2 0 010 4h-2M7 3v2M11 3v2" /></svg>
        <div style={{ position: "absolute", left: 16, top: 64, fontWeight: 800, fontSize: 18 }}>Keep Awake</div>
        <div style={{ position: "absolute", left: 16, top: 94, fontWeight: 800, fontSize: 38, fontVariantNumeric: "tabular-nums" }}>{started ? `${Math.floor(left / 3600)}:${String(Math.floor((left % 3600) / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}` : "Off"}</div>
        <div style={{ position: "absolute", left: 16, right: 16, top: 148, fontSize: 14, color: C.ink2, lineHeight: 1.4 }}>{started ? "Your Mac stays awake until 8:25 PM." : "Your Mac sleeps as usual"}</div>
      </div>
      <Box r={KA_BUTTON} style={{ borderRadius: 999, background: C.ink, color: "#fff", display: "grid", placeItems: "center", fontFamily: FONT, fontWeight: 800, fontSize: 17, opacity: btn.hover ? 0.88 : 1, scale: String(1 - btn.press * 0.05) }}>{started ? "Stop" : "Start"}</Box>
      <div style={card(MAIN, C.notepad)}>
        <div style={{ position: "absolute", left: 16, top: 14, fontWeight: 800, fontSize: 19 }}>Duration</div>
        <div style={{ position: "absolute", left: 16, top: 98, right: 16, height: 6, borderRadius: 3, background: "rgba(0,0,0,0.15)" }}><div style={{ width: `${(hours / 12) * 100}%`, height: "100%", borderRadius: 3, background: C.ink }} /></div>
        <div style={{ position: "absolute", left: 16, top: 116, fontSize: 13, color: C.ink2 }}>Custom: {hours} h for the next session</div>
        <div style={{ position: "absolute", left: 16, top: 160, fontWeight: 800, fontSize: 19 }}>Behavior</div>
        <Toggle y={204} label="Keep awake during focus sessions" on />
        <Toggle y={244} label="Keep the screen on" on={false} />
      </div>
      {labels.map((l, i) => <Chip key={l} r={preset(i)} label={l} on={i === selected} />)}
    </>
  );
};
const Chip: React.FC<{ r: Rect; label: string; on: boolean }> = ({ r, label, on }) => {
  const c = useControl(r);
  return <Box r={r} style={{ borderRadius: 999, background: on ? C.ink : c.hover ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.5)", color: on ? "#fff" : C.ink, fontFamily: FONT, fontWeight: 700, fontSize: 15, display: "grid", placeItems: "center", scale: String(1 - c.press * 0.06) }}>{label}</Box>;
};

const Meter: React.FC<{ x: number; name: string; label: string; bars: [number, string][] }> = ({ x, name, label, bars }) => (
  <div style={{ position: "absolute", left: x, top: 494, width: 230, fontFamily: MONO }}>
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: C.text2, marginBottom: 6 }}><b>{name}</b><span>{label}</span></div>
    {bars.map(([p, col], i) => <div key={i} style={{ height: 7, borderRadius: 7, background: "rgba(255,255,255,0.08)", marginBottom: 5 }}><div style={{ width: `${p}%`, height: "100%", borderRadius: 7, background: col }} /></div>)}
  </div>
);

/** `grow` 0-1 fills the bars; the figures count up with them. */
export const Meters: React.FC<{ grow?: number }> = ({ grow = 1 }) => {
  const n = (v: number) => Math.round(v * grow);
  return (
    <>
      <Meter x={BODY.x + 4} name="CLAUDE" label={`${n(42)}% · ${n(18)}%`} bars={[[42 * grow, "#5CCCA0"], [18 * grow, "#F7B547"]]} />
      <Meter x={BODY.x + 270} name="CODEX" label={`${n(27)}%`} bars={[[27 * grow, C.accent]]} />
      <Meter x={BODY.x + 536} name="CURSOR" label={`${n(9)}%`} bars={[[9 * grow, C.accent]]} />
    </>
  );
};

/** Companion, name and the app's icon row. */
export const Header: React.FC<{ tab: Tab }> = ({ tab }) => (
  <>
    <div style={{ position: "absolute", left: PANEL.x + 24, top: 22, display: "flex", alignItems: "center", gap: 14, fontFamily: FONT }}>
      <Companion size={40} />
      <div><div style={{ color: C.text, fontWeight: 800, fontSize: 22 }}>BOO</div><div style={{ color: C.text2, fontFamily: MONO, fontSize: 13 }}>BUDDY #0042</div></div>
    </div>
    <Ico r={ICON.chart} on={tab === "chart"} d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    <Ico r={ICON.files} on={tab === "files"} d="M3 13v6h18v-6h-5l-1.500 2.500h-5L8 13zM12 3v8M8.500 7.500L12 11l3.500-3.500" />
    <Ico r={ICON.music} on={tab === "music"} d="M9 18V5l12-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM21 16a3 3 0 11-6 0 3 3 0 016 0z" />
    <Ico r={ICON.claude} on={tab === "claude"} d="M3 4h18v16H3zM7 9l3 3-3 3M13 15h4" />
    <Ico r={ICON.cup} on={tab === "cup"} d="M4 8h12v6a4 4 0 01-4 4H8a4 4 0 01-4-4zM16 9h2a2 2 0 010 4h-2M7 3v2M11 3v2" />
    <Ico r={ICON.pass} d="M3 6h18v12H3zM3 10h18" />
    <Ico r={ICON.speaker} d="M11 5L6 9H3v6h3l5 4zM15.500 8.500a5 5 0 010 7" />
    <Ico r={ICON.gear} d="M12.220 2h-.440a2 2 0 0 0-2 2v.180a2 2 0 0 1-1 1.730l-.430.250a2 2 0 0 1-2 0l-.150-.080a2 2 0 0 0-2.730.730l-.220.380a2 2 0 0 0 .730 2.730l.150.100a2 2 0 0 1 1 1.720v.510a2 2 0 0 1-1 1.740l-.150.090a2 2 0 0 0-.730 2.730l.220.380a2 2 0 0 0 2.730.730l.150-.080a2 2 0 0 1 2 0l.430.250a2 2 0 0 1 1 1.730V20a2 2 0 0 0 2 2h.440a2 2 0 0 0 2-2v-.180a2 2 0 0 1 1-1.730l.430-.250a2 2 0 0 1 2 0l.150.080a2 2 0 0 0 2.730-.730l.220-.390a2 2 0 0 0-.730-2.730l-.150-.080a2 2 0 0 1-1-1.740v-.500a2 2 0 0 1 1-1.740l.150-.090a2 2 0 0 0 .730-2.730l-.220-.380a2 2 0 0 0-2.730-.730l-.150.080a2 2 0 0 1-2 0l-.430-.250a2 2 0 0 1-1-1.730V4a2 2 0 0 0-2-2zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" />
    <Ico r={ICON.close} d="M6 6l12 12M18 6L6 18" />
  </>
);

// ---------- notch states ----------

export const Notch: React.FC = () => {
  const f = useCurrentFrame();
  const p = panelAt(f);
  const b = blobAt(f);
  const view = f < T.insights ? 0 : f < T.cup ? 1 : 2;
  const content = interpolate(p, [0.55, 1], [0, 1], clamp);
  const w = interpolate(p, [0, 1], [NOTCH.w, PANEL.w]);
  const h = interpolate(p, [0, 1], [NOTCH.h, PANEL.h]);
  const showMeetText = f >= T.meet && f < T.meetClose + 10;
  const running = f >= T.start;
  return (
    <>
      {p <= 0.001 && b <= 0.001 && (
        <NotchBody w={NOTCH.w + (running || showMeetText ? 30 : 0)} h={NOTCH.h} radius={14}>
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontFamily: MONO }}>
            <Companion size={22} />
            {showMeetText ? (
              <>
                <span style={{ color: C.text, fontSize: 14, fontWeight: 700 }}>Meeting</span>
                <span style={{ color: C.warning, fontSize: 14, fontWeight: 700 }}>{f < T.join ? "5m" : "NOW"}</span>
              </>
            ) : running ? <span style={{ color: C.success, fontSize: 15, fontWeight: 700 }}>{timerText(f)}</span> : null}
          </div>
        </NotchBody>
      )}
      {p > 0.001 && (
        <NotchBody w={w} h={h} radius={interpolate(p, [0, 1], [14, 34])}>
          <div style={{ position: "absolute", left: w / 2 - W / 2, top: 0, width: W, height: 1080, opacity: content }}>
            <Header tab={view === 1 ? "chart" : view === 2 ? "cup" : ""} />
            {view === 0 && <Workspace />}
            {view === 1 && <Insights />}
            {view === 2 && <KeepAwake />}
            <Meters />
          </div>
        </NotchBody>
      )}
      {b > 0.001 && p <= 0.001 && <Blob p={b} />}
    </>
  );
};

const Blob: React.FC<{ p: number }> = ({ p }) => {
  const join = useControl(JOIN);
  const w = interpolate(p, [0, 1], [NOTCH.w, BLOB.w]);
  const h = interpolate(p, [0, 1], [NOTCH.h, BLOB.h]);
  const inner = interpolate(p, [0.6, 1], [0, 1], clamp);
  return (
    <NotchBody w={w} h={h} radius={interpolate(p, [0, 1], [14, 30])}>
      <div style={{ position: "absolute", left: w / 2 - W / 2, top: 0, width: W, height: 400, opacity: inner, fontFamily: FONT }}>
        <div style={{ position: "absolute", left: BLOB.x + 26, top: 56 }}><Companion size={80} glow /></div>
        <div style={{ position: "absolute", left: JOIN.x, top: 52, color: "#fff", fontWeight: 800, fontSize: 26 }}>Design review</div>
        <div style={{ position: "absolute", left: JOIN.x, top: 86, color: C.text2, fontWeight: 500, fontSize: 17 }}>Starts in 5 min · 4:30 PM</div>
        <Box r={JOIN} style={{ borderRadius: 999, background: join.hover ? "#EDAE66" : "#E09E57", color: C.ink, fontWeight: 800, fontSize: 17, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, scale: String(1 - join.press * 0.06) }}>
          <svg width="22" height="16" viewBox="0 0 22 16"><rect x="0" y="1" width="14" height="14" rx="3" fill={C.ink} /><path d="M15 6l6-3v10l-6-3z" fill={C.ink} /></svg>Join Meet
        </Box>
        
      </div>
    </NotchBody>
  );
};

export const MeetWindow: React.FC = () => {
  const f = useCurrentFrame();
  const m = meetAt(f);
  const close = useControl(MEET_CLOSE);
  if (m <= 0.001) return null;
  const tiles = [["#4d6fa8", "AK"], ["#a8794d", "MR"], ["#5f9a7b", "JL"], ["#8a63a8", "You"]];
  return (
    <Box r={MEET} style={{ borderRadius: 16, background: "#202124", boxShadow: "0 40px 100px rgba(0,0,0,0.5)", overflow: "hidden", opacity: m, scale: String(0.97 + 0.03 * m), fontFamily: FONT }}>
      <div style={{ height: 42, background: "#2b2d31", display: "flex", alignItems: "center", padding: "0 16px", gap: 8 }}>
        <div style={{ width: 14, height: 14, borderRadius: 7, background: close.hover ? "#ff5f57" : "#ff5f57", boxShadow: close.hover ? "0 0 0 3px rgba(255,95,87,0.3)" : "none" }} />
        <div style={{ width: 14, height: 14, borderRadius: 7, background: "#febc2e" }} /><div style={{ width: 14, height: 14, borderRadius: 7, background: "#28c840" }} />
        <span style={{ marginLeft: 18, color: "#9aa0a6", fontSize: 15 }}>meet.google.com/design-review</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, padding: 16 }}>
        {tiles.map(([c, n]) => <div key={n} style={{ height: 170, borderRadius: 14, background: c, display: "grid", placeItems: "center", color: "#fff", fontWeight: 700, fontSize: 38 }}>{n}</div>)}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 56, background: "#171819", display: "flex", justifyContent: "center", alignItems: "center", gap: 14 }}>
        {[0, 1, 2].map((e) => <div key={e} style={{ width: 40, height: 40, borderRadius: 20, background: "#3c4043" }} />)}
        <div style={{ width: 56, height: 40, borderRadius: 20, background: "#ea4335" }} />
      </div>
    </Box>
  );
};
