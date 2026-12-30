import type { PersistedData, Preferences, CompanionProfile, SyncData } from '../shared/types';

export const DEFAULT_PREFERENCES: Preferences = {
  launchAtLogin: false,
  openOnHover: true,
  hoverDelayMs: 100,
  reduceMotion: false,
  soundEffects: true,
  taskDoneSound: 'Pop',
  timerDoneSound: 'Glass',
  breakDoneSound: 'Glass',
  hideFromScreenCapture: true,
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakAfter: 4,
  autoStartBreak: false,
  autoStartNextFocus: false,
  pauseOnLockSleep: true,
  meetingLeadMinutes: 5,
  showEventTitles: true,
  holidayOutfits: false,
  keepAwakeDuringFocus: false,
  keepScreenOn: true,
  // Meters stay off until the user turns them on in Settings → Provider Accounts.
  showCodexMeter: false,
  showClaudeMeter: false,
  showCursorMeter: false,
  showCompanionCollapsed: true,
  showTrayIcon: true,
  showPill: true,
  musicEnabled: true,
  musicAllPlayers: false,
  focusDNDSync: true,
  focusDNDOwned: false,
  welcomed: false,
  showCompletedTasks: true,
  meetingNotifications: true,
  followActiveDisplay: false,
  attemptLidClosedAwake: false,
  remindersTodayOnly: false,
  enabledReminderListIDs: [],
  showMicrosoftCalendar: true,
  microsoftClientID: '',
  lidRestore: null,
  // Ctrl+Alt+B mirrors the Mac's ⌃⌥B.
  hotkey: 'Control+Alt+B',
  disabledFeatures: [],
  pillTheme: 'midnight',
  pillWidth: 240,
  musicPillWidth: 240,
  lastSeenVersion: null,
};

export function uuid(): string {
  // crypto.randomUUID is available in both Node 19+ and Chromium.
  return globalThis.crypto.randomUUID();
}

export function newCompanion(now: number, random: () => number = Math.random): CompanionProfile {
  return {
    id: uuid(),
    name: 'BOO',
    buddyNumber: 1 + Math.floor(random() * 9999),
    adoptedAt: now,
    appearanceID: 'default',
    mood: 'idle',
    outfit: 'none',
    lastFedAt: null,
    hungerQuietUntil: null,
  };
}

export const emptySync = (): SyncData => ({
  mac: null, lastSync: null, deleted: {}, feedStamps: {}, noteBase: {}, reminders: [], doneReminders: {}, autoMeters: [],
});

export function emptyData(): PersistedData {
  return {
    schemaVersion: 1,
    tasks: [],
    fed: {},
    sessions: [],
    companion: null,
    notes: [],
    meetings: [],
    cachedEvents: [],
    reminders: [],
    sync: emptySync(),
    preferences: { ...DEFAULT_PREFERENCES },
  };
}

/** Accepts whatever was on disk (possibly partial or from an older build) and fills the gaps. */
export function normalizeData(raw: unknown): PersistedData {
  const base = emptyData();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<PersistedData>;
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const preferences = { ...DEFAULT_PREFERENCES, ...(r.preferences ?? {}) };
  return {
    schemaVersion: 1,
    tasks: arr(r.tasks),
    fed: r.fed && typeof r.fed === 'object' ? r.fed : {},
    sessions: arr(r.sessions),
    companion: r.companion && typeof r.companion === 'object' ? (r.companion as CompanionProfile) : null,
    notes: arr(r.notes),
    meetings: arr(r.meetings),
    cachedEvents: arr(r.cachedEvents),
    reminders: arr(r.reminders),
    sync: { ...emptySync(), ...(r.sync ?? {}) },
    preferences: { ...preferences, disabledFeatures: arr(preferences.disabledFeatures) },
  };
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function isSameDay(a: number, b: number): boolean {
  return dayKey(a) === dayKey(b);
}

export function addDays(ts: number, days: number): number {
  const d = new Date(ts);
  d.setDate(d.getDate() + days);
  return d.getTime();
}
