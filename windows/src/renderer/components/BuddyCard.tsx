import { useRef, useState } from 'react';
import type { AppState } from '../../shared/types';
import { achievement, buddySnapshot, formatDuration, look, mix } from '../../core/companion';
import { CompanionFace } from './Companion';
import { act } from '../api';
import './buddy.css';

/** Fixed 640×400 composition, used for both the on-screen card and the exported PNG (port of AchievementCardView). */
export function AchievementCard({ state, animated }: { state: AppState; animated: boolean }) {
  const c = state.companion;
  const snap = buddySnapshot(c, c.mood, state.tasks, state.sessions, [], Date.now(), state.fed);
  snap.meetingsSurvived = state.meetingsSurvived;
  const a = achievement(snap);
  const accent = look(c.appearanceID).color;
  return (
    <div className="achievement" style={{ background: `radial-gradient(260px circle at 25% 42%, ${accent}73, transparent), linear-gradient(135deg, #211a33, #0d0d17)` }}>
      <div className="ach-top">
        <span>BOO · BUDDY PASS</span>
        <b style={{ color: mix(accent, '#ffffff', 0.3) }}>{snap.buddyNumber}</b>
      </div>
      <div className="ach-mid">
        <div className="ach-face"><CompanionFace lookID={c.appearanceID} size={150} outfit={c.outfit} blinks={animated} /></div>
        <div className="ach-text">
          <div className="ach-unlocked" style={{ color: mix(accent, '#ffffff', 0.35) }}>ACHIEVEMENT UNLOCKED</div>
          <div className="ach-title">{a.title}</div>
          <div className="ach-detail">{a.detail}</div>
          <div className="ach-name">
            <b>{snap.name}</b>
            <span className="ach-status" style={{ background: mix(accent, '#ffffff', 0.25) }}>{snap.status}</span>
          </div>
        </div>
      </div>
      <div className="ach-metrics">
        <Metric t="Together" v={`${snap.daysTogether}d`} />
        <Metric t="Tasks Fed" v={`${snap.tasksFed}`} />
        <Metric t="Focused" v={formatDuration(snap.focusedSeconds)} />
        <Metric t="Meetings" v={`${snap.meetingsSurvived}`} />
      </div>
    </div>
  );
}

function Metric({ t, v }: { t: string; v: string }) {
  return <div className="ach-metric"><span>{t.toUpperCase()}</span><b>{v}</b></div>;
}

/**
 * The card with a subtle pointer-driven tilt, plus Save / Copy. Export renders the card unscaled at full size
 * for a moment and captures exactly its rectangle, so the image matches what is on screen.
 */
export function BuddyPass({ state, width, onClose }: { state: AppState; width: number; onClose?: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const scale = width / 640;

  async function capture(kind: 'save' | 'copy') {
    setExporting(true);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const r = exportRef.current!.getBoundingClientRect();
    const rect = { x: r.left, y: r.top, width: r.width, height: r.height };
    const res = kind === 'save' ? await act.saveBuddyPass(rect) : await act.copyBuddyPass(rect);
    setExporting(false);
    setMsg(res);
  }

  return (
    <div className="buddy-pass" style={{ width }}>
      <div className="buddy-tilt-wrap" style={{ width, height: 400 * scale }}
        onMouseMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          setTilt({ x: ((e.clientX - b.left) / b.width - 0.5) * 2, y: ((e.clientY - b.top) / b.height - 0.5) * 2 });
        }}
        onMouseLeave={() => setTilt({ x: 0, y: 0 })}>
        <div className="buddy-tilt" style={{
          width, height: 400 * scale, borderRadius: 28 * scale,
          transform: `perspective(900px) rotateX(${-tilt.y * 6}deg) rotateY(${tilt.x * 8}deg) translate(${tilt.x * 3}px, ${tilt.y * 2}px)`,
        }}>
          <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: 640, height: 400 }}>
            <AchievementCard state={state} animated />
          </div>
          <div className="buddy-sheen" style={{ borderRadius: 28 * scale, background: `linear-gradient(${135 + tilt.x * 20}deg, rgba(255,255,255,0.14), transparent 60%)` }} />
        </div>
      </div>
      <div className="buddy-actions">
        <button className="buddy-btn" onClick={() => void capture('save')}>Save Image</button>
        <button className="buddy-btn" onClick={() => void capture('copy')}>Copy</button>
        {msg && <span className="buddy-msg">{msg}</span>}
        <span className="buddy-spacer" />
        {onClose && <button className="buddy-btn" onClick={onClose}>Close</button>}
      </div>
      {exporting && (
        <div className="buddy-export" ref={exportRef}>
          <AchievementCard state={state} animated={false} />
        </div>
      )}
    </div>
  );
}
