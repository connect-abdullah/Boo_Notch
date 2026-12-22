import type { FocusSessionRecord, PauseReason, Preferences, TimerState, TimerView } from '../shared/types';
import { uuid } from './store';

/**
 * Port of FocusTimerEngine.swift. Owns the session list it is given (by reference through `host`) and
 * reports changes through callbacks; it never touches disk or UI itself, so it runs unchanged in tests.
 */
export interface FocusHost {
  now(): number;
  prefs(): Preferences;
  sessions(): FocusSessionRecord[];
  setSessions(s: FocusSessionRecord[]): void;
  /** Credit focus seconds to a task (a flush delta, never an absolute). */
  addFocusSeconds(taskID: string, seconds: number): void;
  setActiveFocus(taskID: string | null): void;
  activeTaskID(): string | null;
  onChange(): void;
  onFocusCompleted(): void;
  onBreakCompleted(): void;
}

export class FocusEngine {
  state: TimerState = { kind: 'idle' };
  secondsRemaining = 0;
  elapsed = 0;
  completedFocusCount = 0;
  activeTaskID: string | null = null;
  private currentID: string | null = null;

  constructor(private host: FocusHost) {
    this.secondsRemaining = host.prefs().focusMinutes * 60;
  }

  private get current(): FocusSessionRecord | null {
    if (!this.currentID) return null;
    return this.host.sessions().find((s) => s.id === this.currentID) ?? null;
  }

  private update(id: string, p: Partial<FocusSessionRecord>) {
    this.host.setSessions(this.host.sessions().map((s) => (s.id === id ? { ...s, ...p } : s)));
  }

  private insert(s: FocusSessionRecord) {
    this.host.setSessions([...this.host.sessions(), s]);
  }

  private newSession(type: FocusSessionRecord['sessionType'], planned: number, taskID: string | null): FocusSessionRecord {
    const now = this.host.now();
    return {
      id: uuid(), taskID, startedAt: now, endedAt: null, plannedDurationSeconds: planned,
      actualFocusSeconds: 0, status: 'running', sessionType: type, pauseReason: null,
      accumulatedBeforePause: 0, runningSince: now,
    };
  }

  view(): TimerView {
    return {
      state: this.state,
      secondsRemaining: this.secondsRemaining,
      elapsed: this.elapsed,
      activeTaskID: this.activeTaskID,
      completedFocusCount: this.completedFocusCount,
    };
  }

  /** Picks up a session that was running or paused when the app last quit. */
  restoreIfNeeded() {
    const live = this.host.sessions()
      .filter((s) => s.status === 'running' || s.status === 'paused')
      .sort((a, b) => b.startedAt - a.startedAt);
    const now = this.host.now();
    // Any older live sessions are leftovers: close them.
    for (const s of live.slice(1)) this.update(s.id, { status: 'interrupted', endedAt: now });
    const session = live[0];
    if (!session) return;
    // A session that never accumulated any time, or is over half a day old, is a leftover, not a timer to resume.
    if (now - session.startedAt > 12 * 3600_000 || (session.status === 'paused' && session.accumulatedBeforePause === 0)) {
      this.update(session.id, { status: 'interrupted', endedAt: now });
      return;
    }
    this.currentID = session.id;
    this.activeTaskID = session.taskID ?? null;
    this.recalculate();
    this.state = session.status === 'running'
      ? session.sessionType === 'focus' ? { kind: 'runningFocus' } : { kind: 'timedBreak', isLong: session.sessionType === 'longBreak' }
      : { kind: 'pausedManual' };
    this.host.onChange();
  }

  persist() {
    this.flushAccumulated();
  }

  /** Start a Pomodoro session. The task is optional: the timer and tasks are independent. */
  startFocus(taskID: string | null = null) {
    const old = this.current;
    if (old) {
      this.flushAccumulated();
      this.update(old.id, { status: 'interrupted', endedAt: this.host.now() });
      this.currentID = null;
    }
    this.activeTaskID = taskID;
    if (taskID) this.host.setActiveFocus(taskID);
    const s = this.newSession('focus', this.host.prefs().focusMinutes * 60, taskID);
    this.insert(s);
    this.currentID = s.id;
    this.state = { kind: 'runningFocus' };
    this.recalculate();
    this.host.onChange();
  }

  pause(reason: PauseReason) {
    const s = this.current;
    if (!s || s.status !== 'running') return;
    this.flushAccumulated();
    this.update(s.id, { status: 'paused', pauseReason: reason, runningSince: null });
    this.state = { kind: 'pausedManual' };
    this.recalculate();
    this.host.onChange();
  }

  resume() {
    const s = this.current;
    if (!s || s.status !== 'paused') return;
    this.update(s.id, { status: 'running', runningSince: this.host.now(), pauseReason: null });
    this.state = s.sessionType === 'focus' ? { kind: 'runningFocus' } : { kind: 'timedBreak', isLong: s.sessionType === 'longBreak' };
    this.host.onChange();
  }

  skip() {
    const s = this.current;
    if (!s) return;
    this.flushAccumulated();
    this.update(s.id, { status: 'interrupted', endedAt: this.host.now() });
    this.currentID = null;
    this.state = { kind: 'idle' };
    this.secondsRemaining = this.host.prefs().focusMinutes * 60;
    this.elapsed = 0;
    this.host.onChange();
  }

  reset() {
    this.skip();
  }

  startBreak(long: boolean) {
    this.flushAccumulated();
    const s = this.current;
    if (s && s.sessionType === 'focus' && (s.status === 'running' || s.status === 'paused')) {
      this.update(s.id, { status: 'paused', pauseReason: 'breakTime', runningSince: null });
    } else if (s && s.sessionType !== 'focus') {
      this.update(s.id, { status: 'interrupted', endedAt: this.host.now() });
    }
    const p = this.host.prefs();
    const minutes = long ? p.longBreakMinutes : p.shortBreakMinutes;
    const b = this.newSession(long ? 'longBreak' : 'shortBreak', minutes * 60, this.activeTaskID);
    this.insert(b);
    this.currentID = b.id;
    this.state = { kind: 'timedBreak', isLong: long };
    this.recalculate();
    this.host.onChange();
  }

  handleSystemPause(reason: PauseReason) {
    if (!this.host.prefs().pauseOnLockSleep) return;
    if (this.state.kind === 'runningFocus' || this.state.kind === 'timedBreak') this.pause(reason);
  }

  handleMeetingPause() {
    if (this.state.kind === 'runningFocus') this.pause('meeting');
  }

  private flushAccumulated() {
    const s = this.current;
    if (!s || s.sessionType !== 'focus' || s.status !== 'running' || s.runningSince == null) return;
    const now = this.host.now();
    const raw = Math.max(0, Math.floor((now - s.runningSince) / 1000));
    // A late tick (e.g. after the PC wakes) must not credit time past the planned length.
    const delta = Math.min(raw, Math.max(0, s.plannedDurationSeconds - s.accumulatedBeforePause));
    // Advance runningSince by whole seconds only, so sub-second remainders are never lost.
    const acc = s.accumulatedBeforePause + delta;
    this.update(s.id, { accumulatedBeforePause: acc, actualFocusSeconds: acc, runningSince: s.runningSince + raw * 1000 });
    if (s.taskID && delta > 0) this.host.addFocusSeconds(s.taskID, delta);
  }

  /** Called by a ticker (every 500ms in the app). Returns true when the displayed time changed. */
  tick(): boolean {
    const before = `${this.secondsRemaining}|${this.state.kind}`;
    this.recalculate();
    return before !== `${this.secondsRemaining}|${this.state.kind}`;
  }

  private recalculate() {
    const s = this.current;
    if (!s) {
      if (this.state.kind === 'idle') {
        this.secondsRemaining = this.host.prefs().focusMinutes * 60;
        this.elapsed = 0;
      }
      return;
    }
    let elapsed = s.accumulatedBeforePause;
    if (s.status === 'running' && s.runningSince != null) {
      elapsed += Math.max(0, Math.floor((this.host.now() - s.runningSince) / 1000));
    }
    this.elapsed = elapsed;
    this.secondsRemaining = Math.max(0, s.plannedDurationSeconds - elapsed);
    if (s.status === 'running' && elapsed >= s.plannedDurationSeconds) {
      if (s.sessionType === 'focus') this.completeFocus();
      else this.completeBreak();
    }
  }

  private completeFocus() {
    const s = this.current;
    if (!s) return;
    this.flushAccumulated();
    const fresh = this.current!;
    this.update(s.id, { status: 'completed', endedAt: this.host.now(), actualFocusSeconds: fresh.accumulatedBeforePause });
    this.completedFocusCount += 1;
    this.currentID = null;
    this.state = { kind: 'idle' }; // never leave a finished timer looking paused with no session behind it
    this.secondsRemaining = this.host.prefs().focusMinutes * 60;
    this.elapsed = 0;
    this.host.onFocusCompleted();
    const p = this.host.prefs();
    if (p.autoStartBreak) {
      this.startBreak(this.completedFocusCount % Math.max(1, p.longBreakAfter) === 0);
    } else {
      this.host.onChange();
    }
  }

  private completeBreak() {
    const s = this.current;
    if (!s) return;
    this.update(s.id, { status: 'completed', endedAt: this.host.now() });
    // A focus session that was set aside for the break is closed, not left dangling as "paused".
    for (const o of this.host.sessions()) {
      if (o.sessionType === 'focus' && o.status === 'paused' && o.pauseReason === 'breakTime') {
        this.update(o.id, { status: 'interrupted', endedAt: this.host.now() });
      }
    }
    this.currentID = null;
    this.state = { kind: 'idle' };
    this.secondsRemaining = this.host.prefs().focusMinutes * 60;
    this.elapsed = 0;
    this.host.onBreakCompleted();
    if (this.host.prefs().autoStartNextFocus) this.startFocus(this.host.activeTaskID());
    else this.host.onChange();
  }
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Only a timer that has actually been started: running, in a break, or paused after it ran. */
export function timerIsVisible(v: TimerView): boolean {
  switch (v.state.kind) {
    case 'runningFocus':
    case 'timedBreak':
      return true;
    case 'pausedManual':
      return v.elapsed > 0;
    default:
      return false;
  }
}
