// Shared data model for the Windows build. Mirrors the SwiftData models in BOO/Persistence/Models.
// Dates are stored as epoch milliseconds so the store round-trips through JSON unchanged.

export type TaskSource = 'local';

export interface TaskItem {
  id: string;
  title: string;
  notes?: string | null;
  urlString?: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt?: number | null;
  dueAt?: number | null;
  isCompleted: boolean;
  sortOrder: number;
  totalFocusSeconds: number;
  source: TaskSource;
  isActiveFocus: boolean;
}

export type FocusSessionStatus = 'running' | 'paused' | 'completed' | 'interrupted';
export type FocusSessionType = 'focus' | 'shortBreak' | 'longBreak';
export type PauseReason = 'manual' | 'breakTime' | 'meeting' | 'systemLock' | 'sleep';

export interface FocusSessionRecord {
  id: string;
  taskID?: string | null;
  startedAt: number;
  endedAt?: number | null;
  plannedDurationSeconds: number;
  actualFocusSeconds: number;
  status: FocusSessionStatus;
  sessionType: FocusSessionType;
  pauseReason?: PauseReason | null;
  accumulatedBeforePause: number;
  runningSince?: number | null;
}

export type TimerState =
  | { kind: 'idle' }
  | { kind: 'runningFocus' }
  | { kind: 'pausedManual' }
  | { kind: 'timedBreak'; isLong: boolean }
  | { kind: 'completed' };

export type CompanionMood =
  | 'idle' | 'focusing' | 'resting' | 'timedBreak' | 'fed' | 'meeting' | 'stretch' | 'hungry' | 'offline';

export type HolidayOutfit = 'none' | 'halloween' | 'winter' | 'newYear' | 'eid' | 'crown' | 'shades' | 'bow';

export type CompanionLookID =
  | 'default' | 'mint' | 'amber' | 'rose' | 'sky'
  | 'pumpkin' | 'witch' | 'slime' | 'ghost' | 'crimson' | 'midnight';

export interface CompanionProfile {
  id: string;
  name: string;
  buddyNumber: number;
  adoptedAt: number;
  appearanceID: CompanionLookID;
  mood: CompanionMood;
  outfit: HolidayOutfit;
  lastFedAt?: number | null;
  hungerQuietUntil?: number | null;
}

export interface DailyNote {
  dayKey: string; // yyyy-MM-dd, local time
  content: string;
  updatedAt: number;
}

export interface MeetingAttendanceRecord {
  id: string;
  eventDedupeKey: string;
  joinedAt: number;
  endedAt?: number | null;
  countedTowardSurvived: boolean;
}

export interface CalendarEvent {
  dedupeKey: string;
  eventID: string;
  calendarID: string;
  source: string;
  title: string;
  startAt: number;
  endAt: number;
  isAllDay: boolean;
  meetingURL?: string | null;
  location?: string | null;
}

export type ICSSlot = 'google' | 'outlook' | 'apple' | 'other';

// ---- Reminders: Microsoft To Do (the Windows counterpart of Apple Reminders) or BOO's own ----

export interface ReminderItem {
  id: string;
  listID: string;
  title: string;
  isCompleted: boolean;
  dueAt: number | null;
  source: 'local' | 'microsoft';
  /** Local reminders only: the due notification has been shown. */
  notified?: boolean;
  completedAt?: number | null;
}

export interface ReminderList { id: string; title: string; isDefault: boolean }

export interface MicrosoftView {
  configured: boolean;
  connected: boolean;
  account: string | null;
  pending: { code: string; url: string; expiresAt: number } | null;
  error: string | null;
  syncing: boolean;
  lists: ReminderList[];
}

export interface Preferences {
  launchAtLogin: boolean;
  openOnHover: boolean;
  hoverDelayMs: number;
  reduceMotion: boolean;
  soundEffects: boolean;
  taskDoneSound: SoundName;
  timerDoneSound: SoundName;
  breakDoneSound: SoundName;
  hideFromScreenCapture: boolean;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  longBreakAfter: number;
  autoStartBreak: boolean;
  autoStartNextFocus: boolean;
  pauseOnLockSleep: boolean;
  meetingLeadMinutes: number;
  showEventTitles: boolean;
  holidayOutfits: boolean;
  keepAwakeDuringFocus: boolean;
  keepScreenOn: boolean;
  showCodexMeter: boolean;
  showClaudeMeter: boolean;
  showCursorMeter: boolean;
  showCompanionCollapsed: boolean;
  showTrayIcon: boolean;
  /** The pill at the top of the screen. Off hides BOO until it is shown again from the tray or the hotkey. */
  showPill: boolean;
  /** The now-playing player (panel tab and waves in the pill). On by default, as on the Mac. */
  musicEnabled: boolean;
  /** Also show browsers and other players, not only Spotify, Apple Music and Media Player. */
  musicAllPlayers: boolean;
  /** Turn on Windows Focus (Do Not Disturb) during focus sessions. */
  focusDNDSync: boolean;
  /** BOO turned Focus on and has not turned it off yet; undone after a crash. */
  focusDNDOwned?: boolean;
  /** The one-time notice that says where BOO lives and how to hide it. */
  welcomed: boolean;
  showCompletedTasks: boolean;
  meetingNotifications: boolean;
  followActiveDisplay: boolean;
  attemptLidClosedAwake: boolean;
  remindersTodayOnly: boolean;
  enabledReminderListIDs: string[];
  showMicrosoftCalendar: boolean;
  /** Microsoft app registration (public client) used for To Do and Outlook calendar sign-in. */
  microsoftClientID: string;
  /** Lid action values to put back if BOO quit while holding the lid open. */
  lidRestore?: { ac: number; dc: number } | null;
  hotkey: string; // Electron accelerator
  lastSeenVersion?: string | null;
}

export type SoundName = 'Pop' | 'Glass' | 'Chime' | 'Ping' | 'Bloop' | 'None';
export const SOUND_NAMES: SoundName[] = ['Pop', 'Glass', 'Chime', 'Ping', 'Bloop', 'None'];

export interface PersistedData {
  schemaVersion: 1;
  tasks: TaskItem[];
  sessions: FocusSessionRecord[];
  companion: CompanionProfile | null;
  notes: DailyNote[];
  meetings: MeetingAttendanceRecord[];
  cachedEvents: CalendarEvent[];
  reminders: ReminderItem[];
  preferences: Preferences;
}

// ---- Usage ----

export type UsageProviderID = 'codex' | 'claude' | 'cursor';
export type UsageFreshness = 'fresh' | 'stale' | 'loading' | 'error' | 'unavailable' | 'setupRequired';
export type UsageSourceKind = 'subscriptionQuota' | 'apiSpend' | 'tokenCount' | 'localEstimate' | 'unavailable';

export interface UsageWindow {
  name: string;
  usedPercent: number | null;
  remainingPercent: number | null;
  resetsAt: number | null;
  periodMinutes?: number | null;
}

export interface UsageSnapshot {
  provider: UsageProviderID;
  planLabel: string | null;
  windows: UsageWindow[];
  refreshedAt: number;
  sourceKind: UsageSourceKind;
  freshness: UsageFreshness;
  statusMessage: string | null;
}

export type ProviderConnectState = 'unknown' | 'notInstalled' | 'signedOut' | 'connected' | 'waiting' | 'failed';
/** One provider's sign-in: its state, and while Connect works, what it is waiting for. */
export interface ProviderView { state: ProviderConnectState; detail: string }

// ---- Music (Windows media sessions: Spotify, Apple Music and others) ----

export interface MusicView {
  active: boolean;
  playing: boolean;
  key: string | null;
  source: string | null;
  title: string;
  artist: string;
  album: string;
  duration: number;
  /** Seconds at `positionAt` (epoch ms); while playing, the position moves on from there. */
  position: number;
  positionAt: number;
  lastPlayingAt: number;
}

export type LyricsView =
  | { kind: 'loading' }
  | { kind: 'synced'; lines: { time: number; text: string }[] }
  | { kind: 'plain'; text: string }
  | { kind: 'none' }
  | { kind: 'unavailable' };

// ---- Meeting ----

export type MeetingUIState =
  | { kind: 'none' }
  | { kind: 'upcoming'; event: CalendarEvent; minutes: number }
  | { kind: 'starting'; event: CalendarEvent }
  | { kind: 'onCall'; event: CalendarEvent };

// ---- What the renderer sees ----

export interface TimerView {
  state: TimerState;
  secondsRemaining: number;
  elapsed: number;
  activeTaskID: string | null;
  completedFocusCount: number;
}

export interface KeepAwakeView {
  isActive: boolean;
  endsAt: number | null;
  selectedHours: number;
  statusText: string;
  /** This PC has a lid (Windows reports a lid-close action). */
  hasLid: boolean;
  lidHeld: boolean;
}

export interface CalendarFeedView {
  slot: ICSSlot;
  configured: boolean;
  /** Shortened, never the full secret link. */
  hint: string | null;
  lastError: string | null;
}

export interface AppState {
  version: string;
  platform: string;
  tasks: TaskItem[];
  sessions: FocusSessionRecord[];
  companion: CompanionProfile;
  noteToday: DailyNote;
  meetingsSurvived: number;
  events: CalendarEvent[];
  calendarFeeds: CalendarFeedView[];
  calendarSyncing: boolean;
  calendarLastSync: number | null;
  reminders: ReminderItem[];
  microsoft: MicrosoftView;
  meeting: MeetingUIState;
  collapsedMeeting: CalendarEvent | null;
  timer: TimerView;
  keepAwake: KeepAwakeView;
  usage: UsageSnapshot[];
  providers: Record<UsageProviderID, ProviderView>;
  music: MusicView;
  lyrics: LyricsView;
  /** Windows Focus (Do Not Disturb) can be driven by this build. */
  focusSupported: boolean;
  preferences: Preferences;
  expanded: boolean;
}

/** Every action the renderer may ask the main process to perform. */
export interface Actions {
  // tasks
  addTask(title: string, url?: string | null): void;
  updateTaskTitle(id: string, title: string): void;
  setTaskURL(id: string, url: string | null): void;
  completeTask(id: string): void;
  reopenTask(id: string): void;
  deleteTask(id: string): void;
  moveTask(id: string, toIndex: number): void;
  clearCompletedTasks(): void;
  openTaskLink(id: string): void;
  // focus
  startFocus(taskID?: string | null): void;
  pauseFocus(): void;
  resumeFocus(): void;
  resetFocus(): void;
  startBreak(long: boolean): void;
  // notes
  setNote(content: string): void;
  // companion
  setCompanionName(name: string): void;
  setCompanionLook(id: CompanionLookID): void;
  setOutfit(o: HolidayOutfit): void;
  // reminders
  addReminder(title: string, dueAt?: number | null): void;
  completeReminder(id: string, done: boolean): void;
  deleteReminder(id: string): void;
  microsoftSignIn(): void;
  microsoftCancelSignIn(): void;
  microsoftSignOut(): void;
  refreshMicrosoft(): void;
  // calendar / meetings
  setCalendarFeed(slot: ICSSlot, url: string): Promise<{ ok: boolean; error?: string }>;
  removeCalendarFeed(slot: ICSSlot): void;
  refreshCalendar(): void;
  joinMeeting(dedupeKey: string): void;
  markInMeeting(dedupeKey: string): void;
  endMeeting(): void;
  openURL(url: string): void;
  // keep awake
  startKeepAwake(hours: number): void;
  stopKeepAwake(): void;
  setKeepAwakeHours(hours: number): void;
  // usage
  connectProvider(id: UsageProviderID): void;
  cancelConnect(id: UsageProviderID): void;
  disconnectProvider(id: UsageProviderID): void;
  refreshUsage(): void;
  openUsagePage(id: UsageProviderID): void;
  // music
  musicToggle(): void;
  musicNext(): void;
  musicPrevious(): void;
  musicSeek(seconds: number): void;
  // prefs
  setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void;
  // windows
  /** Opens the panel; `focus: false` opens it the way hovering does, without taking the keyboard. */
  expand(focus?: boolean): void;
  collapse(): void;
  openSettings(section?: string): void;
  setPanelPinned(pinned: boolean): void;
  // buddy pass
  saveBuddyPass(rect: { x: number; y: number; width: number; height: number }): Promise<string | null>;
  copyBuddyPass(rect: { x: number; y: number; width: number; height: number }): Promise<string | null>;
  // privacy
  exportData(): Promise<string | null>;
  deleteAllData(): Promise<boolean>;
  quit(): void;
}

export type ActionName = keyof Actions;
