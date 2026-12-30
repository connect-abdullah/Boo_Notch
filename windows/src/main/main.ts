import {
  app, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, powerMonitor, shell, Tray,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActionName, Actions, AppState, CalendarEvent, ClaudeAlert, CompanionMood, DailyNote, FeatureID, MeetingUIState, Preferences, ReminderItem, SoundName, TaskItem,
} from '../shared/types';
import { DataStore, SecretStore } from './persistence';
import { CalendarService } from './calendar';
import { UsageService } from './usage';
import { helperPath, MusicService } from './music';
import { FileShelf, shareFiles } from './files';
import { UpdateService } from './update';
import { KeepAwake } from './keepAwake';
import { NotchWindow } from './notchWindow';
import { SyncService } from './sync';
import { ClaudeService } from './claude';
import { BUILT_IN_CLIENT_ID, MicrosoftService } from './microsoft';
import * as Rm from '../core/reminders';
import { FocusEngine } from '../core/focus';
import * as T from '../core/tasks';
import { dayKey, isSameDay, newCompanion, uuid } from '../core/store';
import { collapsedPriorityMeeting, computeMeetingState, deduplicate, joinLabel } from '../core/meeting';
import { deriveMood, holidayOutfit, isLook, recordMeetingSurvived } from '../core/companion';
import { FEATURES, isOn, presetPreferences } from '../core/features';
import { clampPillWidth, PILL_THEMES } from '../core/pill';
import { isValidHTTPURL } from '../core/tasks';

const DEV = process.argv.includes('--dev');

// Development only: point BOO at a throwaway profile, e.g. BOO_USER_DATA=%TEMP%\boo-test npm run dev
if (!app.isPackaged && process.env.BOO_USER_DATA) app.setPath('userData', process.env.BOO_USER_DATA);

// One BOO per user session: a second launch just opens the panel of the first.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('app.boo.companion');
  app.whenReady().then(() => new BooApp().start()).catch((e) => { console.error('BOO failed to start', e); app.quit(); });
}

class BooApp {
  private store = new DataStore();
  private secrets = new SecretStore();
  private notch!: NotchWindow;
  private settings: BrowserWindow | null = null;
  private tray: Tray | null = null;
  private engine!: FocusEngine;
  private calendar!: CalendarService;
  private usage!: UsageService;
  private music!: MusicService;
  private keepAwake!: KeepAwake;
  private microsoft!: MicrosoftService;
  private sync!: SyncService;
  private claude = new ClaudeService(app.getPath('userData'), () => this.broadcast(), (a) => this.claudeAlert(a));
  private meeting: MeetingUIState = { kind: 'none' };
  private joinedKey: string | null = null;
  private notifiedMeetings = new Set<string>();
  private transientMood: { mood: CompanionMood; until: number } | null = null;
  private files = new FileShelf(() => this.broadcast(), nativeImage.createFromPath(this.iconPath('icon.png')).resize({ width: 48 }));
  private updates = new UpdateService(() => this.broadcast());
  private hotkeyTaken = false;
  private ticker: NodeJS.Timeout | null = null;
  private broadcastQueued = false;
  private quitting = false;

  private get data() { return this.store.data; }
  private prefs = (): Preferences => this.data.preferences;
  private on = (f: FeatureID) => isOn(this.data.preferences, f);

  async start() {
    await this.secrets.init();
    if (!this.data.companion) this.data.companion = newCompanion(Date.now());
    this.store.save();

    this.calendar = new CalendarService(this.secrets, this.data.cachedEvents, () => {
      if (this.data.cachedEvents !== this.calendar.events) { this.data.cachedEvents = this.calendar.events; this.store.save(); }
      this.tickMeeting();
      this.broadcast();
    });
    this.usage = new UsageService(
      this.prefs,
      (id, on) => { this.data.preferences[id === 'claude' ? 'showClaudeMeter' : id === 'codex' ? 'showCodexMeter' : 'showCursorMeter'] = on; this.store.save(); },
      () => this.on('usageMeters'),
      () => this.broadcast(),
    );
    this.music = new MusicService(
      this.prefs,
      (owned) => { this.data.preferences.focusDNDOwned = owned; this.store.flush(); },
      () => { this.music.handleTimer(this.engine?.state ?? { kind: 'idle' }, (this.engine?.secondsRemaining ?? 0) / 60); this.broadcast(); },
      (art) => { if (this.notch && !this.notch.win.isDestroyed()) this.notch.win.webContents.send('boo:art', art); },
    );
    this.keepAwake = new KeepAwake(this.prefs, (v) => { this.data.preferences.lidRestore = v; this.store.flush(); }, () => this.broadcast());
    void this.keepAwake.init();
    this.microsoft = new MicrosoftService(
      this.secrets,
      () => this.prefs().microsoftClientID.trim() || BUILT_IN_CLIENT_ID,
      () => this.prefs().enabledReminderListIDs,
      () => { this.tickMeeting(); this.broadcast(); },
    );
    this.engine = new FocusEngine({
      now: () => Date.now(),
      prefs: this.prefs,
      sessions: () => this.data.sessions,
      setSessions: (s) => { this.data.sessions = s; this.store.save(); },
      addFocusSeconds: (id, s) => this.setTasks(T.addFocusSeconds(this.data.tasks, id, s)),
      setActiveFocus: (id) => this.setTasks(id ? T.setActiveFocus(this.data.tasks, id) : T.clearActiveFocus(this.data.tasks)),
      activeTaskID: () => T.activeTask(this.data.tasks)?.id ?? null,
      onChange: () => {
        if (this.engine.state.kind === 'runningFocus' && this.on('keepAwake')) this.keepAwake.handleFocusStarted();
        this.music.handleTimer(this.engine.state, this.engine.secondsRemaining / 60);
        this.updateTicker();
        this.broadcast();
      },
      onFocusCompleted: () => {
        this.playSound(this.prefs().timerDoneSound);
        this.notify('Focus session complete', 'Nice work. Time for a break?');
      },
      onBreakCompleted: () => {
        this.playSound(this.prefs().breakDoneSound);
        this.notify('Break is over', 'Ready for the next focus session?');
      },
    });
    this.engine.restoreIfNeeded();
    this.updateTicker();
    this.sync = new SyncService(this.store, this.secrets, this.calendar, this.usage, () => !this.microsoft.connected, () => this.broadcast());
    this.store.onSave = () => this.sync.touch();

    this.notch = new NotchWindow(this.prefs, () => this.broadcast(), DEV);
    this.setupIPC();
    this.setupTray();
    this.registerHotkey();
    this.applyLoginItem();
    this.setupPowerEvents();
    this.applyHolidayOutfit();
    setTimeout(() => this.welcome(), 2500);

    setInterval(() => this.tickMeeting(), 10_000);
    // Subscribed links are read every minute; the Microsoft account every five.
    setInterval(() => { if (this.on('calendar')) void this.calendar.refresh(true); }, 60_000);
    setInterval(() => this.refreshMicrosoft(), 5 * 60_000);
    setInterval(() => this.tickReminders(), 10_000);
    // A new day means a fresh note and a hungry companion: re-broadcast once a minute.
    setInterval(() => this.broadcast(), 60_000);
    // Development only: register a feed from the environment (exercises download, parse and DPAPI storage).
    if (!app.isPackaged && process.env.BOO_DEV_ICS && !this.calendar.feedURL('other')) void this.calendar.setFeed('other', process.env.BOO_DEV_ICS);
    else if (this.on('calendar')) void this.calendar.refresh();
    if (this.on('claude')) void this.claude.start();
    this.sync.start(); // before the meters: they may use a sign-in the Mac shared
    this.usage.start();
    this.updates.watch();
    this.music.sync();
    this.refreshMicrosoft();
    this.tickMeeting();

    app.on('second-instance', () => this.notch.expand(true));
    app.on('before-quit', (e) => {
      if (!this.quitting) {
        this.quitting = true;
        this.engine.persist();
        this.sync.stop();
        this.claude.stop();
        this.store.flush();
        globalShortcut.unregisterAll();
        // The lid setting must be put back before the process ends.
        if (this.keepAwake.lidHeld) {
          e.preventDefault();
          void this.keepAwake.shutdown().finally(() => { this.store.flush(); app.quit(); });
          return;
        }
        void this.keepAwake.shutdown();
        this.music.releaseFocus();
        setTimeout(() => this.music.stop(), 300);
      }
    });
    app.on('window-all-closed', () => { /* stays in the tray */ });
  }

  /** The timer ticks only while it runs. */
  private updateTicker() {
    const k = this.engine.state.kind;
    const running = k === 'runningFocus' || k === 'timedBreak';
    if (running && !this.ticker) this.ticker = setInterval(() => { if (this.engine.tick()) this.broadcast(); }, 500);
    if (!running && this.ticker) { clearInterval(this.ticker); this.ticker = null; }
  }

  /** One Microsoft sign-in serves both To Do and the Outlook calendar. */
  private refreshMicrosoft() {
    if (this.on('reminders') || this.on('calendar')) void this.microsoft.refresh();
  }

  // ---------- state ----------

  /** iCal feeds plus the Outlook calendar of a connected Microsoft account, as one deduplicated list. */
  private events(): CalendarEvent[] {
    const ms = this.prefs().showMicrosoftCalendar ? this.microsoft.events : [];
    return ms.length ? deduplicate([...this.calendar.events, ...ms]) : this.calendar.events;
  }

  /** The Reminders card: Microsoft To Do when connected, BOO's own reminders otherwise, and a paired Mac's Apple Reminders. */
  private reminders(): ReminderItem[] {
    return [...(this.microsoft.connected ? this.microsoft.items : this.data.reminders), ...this.sync.reminders];
  }

  private setReminders(r: ReminderItem[]) {
    this.data.reminders = Rm.prune(r, Date.now());
    this.store.save();
    this.broadcast();
  }

  /** Announces local reminders whose time has come, once each. */
  private tickReminders() {
    if (!this.on('reminders')) return;
    const due = Rm.dueNow([...this.data.reminders, ...this.sync.reminders], Date.now());
    if (!due.length) return;
    for (const r of due) this.notify('Reminder', r.title, () => this.notch.expand(true));
    const ids = new Set(due.map((r) => r.id));
    this.setReminders(this.data.reminders.map((r) => (ids.has(r.id) ? { ...r, notified: true } : r)));
    this.sync.markNotified(ids);
    this.playSound(this.prefs().timerDoneSound);
  }

  private setTasks(tasks: TaskItem[]) {
    this.data.tasks = tasks;
    this.store.save();
    this.broadcast();
  }

  /** `left` is what remains after a deletion. */
  private deleteTasks(left: TaskItem[]) {
    const gone = this.data.tasks.filter((t) => !left.includes(t));
    this.sync.tasksDeleted(gone.map((t) => t.id));
    this.data.fed = T.keepFed(this.data.fed, gone);
    this.setTasks(left);
  }

  private todayNote(): DailyNote {
    const key = dayKey(Date.now());
    return this.data.notes.find((n) => n.dayKey === key) ?? { dayKey: key, content: '', updatedAt: 0 };
  }

  private mood(): CompanionMood {
    const t = this.transientMood && this.transientMood.until > Date.now() ? this.transientMood.mood : null;
    const now = Date.now();
    const fedToday = this.data.tasks.some((x) => x.completedAt != null && isSameDay(x.completedAt, now)) || T.fedTimes(this.data.tasks, this.data.fed).some((at) => isSameDay(at, now));
    return deriveMood(this.data.companion!, this.engine.state, this.meeting.kind === 'onCall' || this.meeting.kind === 'starting', now, t, fedToday);
  }

  private snapshot(): AppState {
    const companion = { ...this.data.companion!, mood: this.mood() };
    return {
      version: process.env.BOO_VERSION!,
      platform: process.platform,
      tasks: this.data.tasks,
      fed: this.data.fed,
      sessions: this.data.sessions,
      companion,
      noteToday: this.todayNote(),
      meetingsSurvived: this.data.meetings.filter((m) => m.countedTowardSurvived).length,
      events: this.events(),
      reminders: this.reminders(),
      microsoft: this.microsoft.view(),
      calendarFeeds: this.calendar.feeds(),
      calendarSyncing: this.calendar.syncing,
      calendarLastSync: this.calendar.lastSync,
      meeting: this.meeting,
      collapsedMeeting: !this.on('calendar') ? null : collapsedPriorityMeeting(this.meeting, Date.now(), this.prefs().meetingLeadMinutes),
      timer: this.engine.view(),
      keepAwake: this.keepAwake.view(),
      usage: this.usage.visible(),
      providers: this.usage.providers,
      music: this.music.view,
      lyrics: this.music.lyrics,
      focusSupported: this.music.focusSupported,
      hotkeyTaken: this.hotkeyTaken,
      files: this.files.files,
      update: this.updates.state,
      sync: this.sync.view,
      claude: this.claude.view,
      preferences: this.prefs(),
      expanded: this.notch?.expanded ?? false,
    };
  }

  /** Coalesces bursts of changes into one IPC message per tick. */
  private broadcast() {
    if (this.broadcastQueued) return;
    this.broadcastQueued = true;
    setImmediate(() => {
      this.broadcastQueued = false;
      const s = this.snapshot();
      for (const w of [this.notch?.win, this.settings]) {
        if (w && !w.isDestroyed()) w.webContents.send('boo:state', s);
      }
      this.updateTrayTooltip(s);
    });
  }

  private playSound(name: SoundName) {
    if (!this.prefs().soundEffects || name === 'None') return;
    this.notch.win.webContents.send('boo:sound', name);
  }

  private notify(title: string, body: string, onClick?: () => void) {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, silent: true, icon: this.iconPath('icon.png') });
    if (onClick) n.on('click', onClick);
    n.show();
  }

  /** The pill shows the alert itself; a Windows notification stands in while the pill is hidden. */
  private claudeAlert(a: ClaudeAlert) {
    this.playSound(this.prefs().timerDoneSound);
    if (this.notch.win.isVisible()) return;
    const title = { permission: 'Claude needs your permission', question: 'Claude needs you', done: 'Claude is done', failed: 'Claude stopped with an error' }[a.kind];
    this.notify(title, a.title, () => this.notch.expand(true));
  }

  // ---------- meetings ----------

  private tickMeeting() {
    if (!this.on('calendar')) {
      this.joinedKey = null;
      if (this.meeting.kind !== 'none') { this.meeting = { kind: 'none' }; this.broadcast(); }
      return;
    }
    const now = Date.now();
    const { state, joinedEnded } = computeMeetingState(this.events(), now, this.prefs().meetingLeadMinutes, this.joinedKey);
    if (joinedEnded) { this.endMeeting(); return; }
    const before = JSON.stringify(this.meeting);
    this.meeting = state;
    if (state.kind === 'starting') this.engine.handleMeetingPause();
    if (state.kind === 'upcoming' && collapsedPriorityMeeting(state, now, this.prefs().meetingLeadMinutes)) {
      const e = state.event;
      if (this.prefs().meetingNotifications && !this.notifiedMeetings.has(e.dedupeKey)) {
        this.notifiedMeetings.add(e.dedupeKey);
        const title = this.prefs().showEventTitles ? e.title : 'Meeting';
        this.notify(`${title} in ${state.minutes} min`, e.meetingURL ? `${joinLabel(e.meetingURL)} from BOO` : 'Open BOO for details', () => (e.meetingURL ? this.joinMeeting(e.dedupeKey) : this.notch.expand(true)));
      }
    }
    if (before !== JSON.stringify(this.meeting)) this.broadcast();
  }

  private joinMeeting(key: string) {
    const e = this.events().find((x) => x.dedupeKey === key);
    if (!e) return;
    if (e.meetingURL && isValidHTTPURL(e.meetingURL)) {
      shell.openExternal(e.meetingURL).catch(() => this.notify('Couldn’t open the meeting', 'Windows didn’t open the link. Check your default browser in Windows Settings.'));
    }
    this.markInMeeting(key);
  }

  private markInMeeting(key: string) {
    const e = this.events().find((x) => x.dedupeKey === key);
    if (!e) return;
    this.joinedKey = key;
    this.engine.handleMeetingPause();
    this.meeting = { kind: 'onCall', event: e };
    this.broadcast();
  }

  private endMeeting() {
    if (this.joinedKey) {
      this.data.meetings = recordMeetingSurvived(this.data.meetings, this.joinedKey, Date.now(), uuid);
      this.store.save();
    }
    this.joinedKey = null;
    this.transientMood = { mood: 'stretch', until: Date.now() + 2000 };
    this.meeting = { kind: 'none' };
    setTimeout(() => this.broadcast(), 2100);
    this.tickMeeting();
    this.broadcast();
  }

  // ---------- system ----------

  private setupPowerEvents() {
    powerMonitor.on('lock-screen', () => this.engine.handleSystemPause('systemLock'));
    powerMonitor.on('suspend', () => {
      this.engine.handleSystemPause('sleep');
      this.store.flush();
    });
    powerMonitor.on('resume', () => {
      if (this.on('calendar')) void this.calendar.refresh();
      void this.usage.refreshAll();
      this.sync.retryNow();
    });
    powerMonitor.on('shutdown', () => { this.engine.persist(); this.store.flush(); });
  }

  private registerHotkey() {
    globalShortcut.unregisterAll();
    this.hotkeyTaken = false;
    const accel = this.shortcut();
    if (!accel) return;
    try {
      this.hotkeyTaken = !globalShortcut.register(accel, () => this.showOrToggle());
    } catch (e) {
      console.warn('BOO: invalid hotkey', accel, e);
      this.hotkeyTaken = true;
    }
  }

  /** The shortcut in use, or none while it is switched off in Settings → Features. */
  private shortcut(): string | undefined { return (this.on('hotkey') && this.prefs().hotkey) || undefined; }

  /** The hotkey and the tray: a hidden BOO comes back open; otherwise the panel toggles. */
  private showOrToggle() {
    if (!this.prefs().showPill) { this.setPref('showPill', true); this.notch.expand(true); return; }
    this.notch.toggle();
  }

  /** Right-click on the pill. */
  private pillMenu() {
    Menu.buildFromTemplate([
      { label: 'Open BOO', accelerator: this.shortcut(), click: () => this.notch.expand(true) },
      { label: 'Hide BOO', click: () => this.setPref('showPill', false) },
      { type: 'separator' },
      { label: 'Settings…', click: () => this.openSettings() },
      { label: 'Quit BOO', click: () => app.quit() },
    ]).popup({ window: this.notch.win });
  }

  /** Shown once: where BOO lives and how to put it away. */
  private welcome() {
    if (this.prefs().welcomed) return;
    this.data.preferences.welcomed = true;
    this.store.save();
    this.notify('BOO is at the top of your screen', `Hover it${!this.shortcut() ? '' : ` or press ${this.prefs().hotkey.replace(/Control/g, 'Ctrl').replace(/\+/g, ' + ')}`} to open it. Right-click it to hide BOO.`);
  }

  private applyLoginItem() {
    if (!app.isPackaged) return; // don't register the dev electron.exe
    app.setLoginItemSettings({ openAtLogin: this.prefs().launchAtLogin, path: process.execPath });
  }

  private applyHolidayOutfit() {
    if (!this.prefs().holidayOutfits) return;
    const c = this.data.companion!;
    const auto = holidayOutfit(Date.now());
    if (auto && c.outfit === 'none') { c.outfit = auto; this.store.save(); }
  }

  private iconPath(name: string) {
    return path.join(__dirname, 'assets', name);
  }

  private setupTray() {
    if (!this.prefs().showTrayIcon) { this.tray?.destroy(); this.tray = null; return; }
    if (this.tray) return;
    this.tray = new Tray(nativeImage.createFromPath(this.iconPath('tray.png')));
    this.tray.setToolTip('BOO');
    this.tray.on('click', () => this.showOrToggle());
    this.rebuildTrayMenu();
  }

  private rebuildTrayMenu() {
    if (!this.tray) return;
    const running = this.engine.state.kind === 'runningFocus' || this.engine.state.kind === 'timedBreak';
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open BOO', accelerator: this.shortcut(), click: () => { if (!this.prefs().showPill) this.setPref('showPill', true); this.notch.expand(true); } },
      this.prefs().showPill
        ? { label: 'Hide BOO', click: () => this.setPref('showPill', false) }
        : { label: 'Show BOO', click: () => this.setPref('showPill', true) },
      { type: 'separator' },
      ...(this.on('focus') ? [running
        ? { label: 'Pause focus', click: () => this.engine.pause('manual') }
        : { label: 'Start focus', click: () => this.engine.startFocus(T.activeTask(this.data.tasks)?.id ?? null) }] : []),
      ...(this.on('keepAwake') ? [{
        label: this.keepAwake.isActive ? 'Stop Keep Awake' : 'Keep Awake',
        click: () => (this.keepAwake.isActive ? this.keepAwake.stop() : this.keepAwake.start()),
      }] : []),
      { type: 'separator' },
      { label: 'Settings…', click: () => this.openSettings() },
      { label: 'Quit BOO', click: () => app.quit() },
    ]));
  }

  private lastTrayKey = '';
  private updateTrayTooltip(s: AppState) {
    if (!this.tray) return;
    const key = `${s.timer.state.kind}|${s.keepAwake.isActive}|${s.preferences.hotkey}|${s.preferences.showPill}|${s.preferences.disabledFeatures}`;
    if (key !== this.lastTrayKey) { this.lastTrayKey = key; this.rebuildTrayMenu(); }
    this.tray.setToolTip(s.timer.state.kind === 'runningFocus' ? `BOO · focusing` : 'BOO');
  }

  private openSettings(section?: string) {
    if (this.settings && !this.settings.isDestroyed()) {
      if (section) this.settings.webContents.send('boo:settings-section', section);
      this.settings.show();
      this.settings.focus();
      return;
    }
    this.settings = new BrowserWindow({
      width: 820,
      height: 600,
      minWidth: 680,
      minHeight: 460,
      title: 'BOO Settings',
      backgroundColor: '#17151c',
      icon: this.iconPath('icon.png'),
      autoHideMenuBar: true,
      show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, devTools: DEV },
    });
    this.settings.setMenu(null);
    // Development only: keeps Settings above a recording backdrop (BOO_DEMO=1).
    if (!app.isPackaged && process.env.BOO_DEMO) { this.settings.setAlwaysOnTop(true, 'floating'); this.settings.setSize(800, 540); this.settings.center(); }
    this.settings.loadFile(path.join(__dirname, 'renderer', 'settings.html'), { hash: section ?? '' });
    this.settings.once('ready-to-show', () => this.settings?.show());
    this.settings.on('closed', () => { this.settings = null; });
    this.notch.collapse();
  }

  // ---------- IPC ----------

  private setupIPC() {
    ipcMain.handle('boo:action', async (event, name: ActionName, args: unknown[]) => {
      const actions = this.actions(event.sender);
      if (!Object.prototype.hasOwnProperty.call(actions, name)) throw new Error(`Unknown action ${String(name)}`);
      const fn = actions[name] as (...a: unknown[]) => unknown;
      return fn(...(Array.isArray(args) ? args : []));
    });
    ipcMain.handle('boo:get-state', () => this.snapshot());
    ipcMain.on('boo:collapsed', () => this.notch.finishCollapse());
    ipcMain.on('boo:drag-file', (e, p: unknown) => {
      // Windows runs the drag before this returns: the panel must not close under it.
      this.notch.setHoldOpen(true);
      try { this.files.startDrag(e.sender, String(p)); } finally { this.notch.setHoldOpen(false); }
    });
    ipcMain.on('boo:pill-menu', () => this.pillMenu());
    ipcMain.on('boo:hover-block', (_e, on: boolean) => this.notch.setHoverBlocked(!!on));
    ipcMain.handle('boo:get-art', () => this.music.art);
    ipcMain.on('boo:collapsed-size', (_e, w: number, h: number) => { if (typeof w === 'number' && typeof h === 'number') this.notch.setCollapsedSize(w, h); });
    // Links clicked inside the app open in the default browser, never in an Electron window.
    app.on('web-contents-created', (_e, wc) => {
      wc.setWindowOpenHandler(({ url }) => {
        if (isValidHTTPURL(url)) void shell.openExternal(url);
        return { action: 'deny' };
      });
      wc.on('will-navigate', (e) => e.preventDefault());
    });
  }

  private actions(sender: Electron.WebContents): Actions {
    const now = () => Date.now();
    return {
      addTask: (title, url) => this.setTasks(T.addTask(this.data.tasks, title, now(), url)),
      updateTaskTitle: (id, title) => this.setTasks(T.updateTitle(this.data.tasks, id, title, now())),
      setTaskURL: (id, url) => this.setTasks(T.setURL(this.data.tasks, id, url, now())),
      completeTask: (id) => {
        this.setTasks(T.complete(this.data.tasks, id, now()));
        this.data.companion!.lastFedAt = now();
        this.transientMood = { mood: 'fed', until: now() + 2500 };
        setTimeout(() => this.broadcast(), 2600);
        this.playSound(this.prefs().taskDoneSound);
      },
      reopenTask: (id) => this.setTasks(T.reopen(this.data.tasks, id, now())),
      deleteTask: (id) => this.deleteTasks(T.remove(this.data.tasks, id)),
      moveTask: (id, to) => this.setTasks(T.move(this.data.tasks, id, to, this.prefs().showCompletedTasks, now())),
      clearCompletedTasks: () => this.deleteTasks(T.clearCompleted(this.data.tasks)),
      openTaskLink: (id) => {
        const t = this.data.tasks.find((x) => x.id === id);
        if (t?.urlString && isValidHTTPURL(t.urlString)) void shell.openExternal(t.urlString);
      },
      startFocus: (taskID) => this.engine.startFocus(taskID ?? null),
      pauseFocus: () => this.engine.pause('manual'),
      resumeFocus: () => this.engine.resume(),
      resetFocus: () => this.engine.reset(),
      startBreak: (long) => this.engine.startBreak(!!long),
      setNote: (content) => {
        const key = dayKey(now());
        const notes = this.data.notes.filter((n) => n.dayKey !== key);
        if (content || notes.length !== this.data.notes.length) notes.push({ dayKey: key, content: String(content), updatedAt: now() });
        this.data.notes = notes;
        this.store.save();
        this.broadcast();
      },
      setCompanionName: (name) => {
        const n = String(name).trim().slice(0, 24);
        if (n) { this.data.companion!.name = n; this.store.save(); this.broadcast(); }
      },
      setCompanionLook: (id) => { if (isLook(id)) this.data.companion!.appearanceID = id; this.store.save(); this.broadcast(); },
      setOutfit: (o) => { this.data.companion!.outfit = o; this.store.save(); this.broadcast(); },
      addReminder: (title, dueAt) => {
        if (this.microsoft.connected) void this.microsoft.add(title);
        else this.setReminders(Rm.addLocal(this.data.reminders, title, now(), dueAt ?? null));
      },
      completeReminder: (id, done) => {
        const ms = this.microsoft.connected ? this.microsoft.items.find((r) => r.id === id) : null;
        if (ms) void this.microsoft.complete(ms, !!done);
        else if (this.sync.reminders.some((r) => r.id === id)) this.sync.setReminderDone(id, !!done);
        else this.setReminders(Rm.setDone(this.data.reminders, id, !!done, now()));
        if (done) this.playSound(this.prefs().taskDoneSound);
      },
      deleteReminder: (id) => this.setReminders(this.data.reminders.filter((r) => r.id !== id)),
      microsoftSignIn: () => void this.microsoft.signIn(),
      microsoftCancelSignIn: () => this.microsoft.cancelSignIn(),
      microsoftSignOut: () => void this.microsoft.signOut(),
      addFiles: (paths) => { if (Array.isArray(paths) && this.on('files')) void this.files.add(paths); },
      removeFile: (p) => this.files.remove(p),
      clearFiles: () => this.files.clear(),
      shareFiles: (paths) => {
        this.files.prune();
        const list = Array.isArray(paths) ? paths : this.files.files.map((f) => f.path);
        this.notch.collapse(); // the Share sheet would open under the panel
        void shareFiles(helperPath('share.ps1'), list).then((ok) => { if (!ok) this.notify('Couldn’t open Windows Share', 'Drag the files out of BOO instead.'); });
      },
      pairMac: (code) => this.sync.pair(String(code)),
      removeMac: () => void this.sync.unpair(),
      syncNow: () => this.sync.retryNow(),
      connectClaude: () => void this.claude.connect(),
      disconnectClaude: () => this.claude.disconnect(),
      answerClaude: (id, answer) => this.claude.answer(String(id), answer),
      dismissClaudeAlert: () => this.claude.dismiss(),
      removeClaudeTask: (id) => this.claude.remove(String(id)),
      checkForUpdates: () => void this.updates.check(),
      installUpdate: async () => {
        await this.updates.install();
        if (this.updates.state.kind === 'failed') this.notify('BOO couldn’t update', this.updates.state.message, () => this.openSettings('about'));
      },
      applyPreset: (preset) => {
        for (const [k, v] of Object.entries(presetPreferences(preset))) this.setPref(k as keyof Preferences, v as never);
      },
      refreshMicrosoft: () => void this.microsoft.refresh(),
      setCalendarFeed: async (slot, url) => {
        const r = await this.calendar.setFeed(slot, url);
        if (r.ok) this.sync.feedChanged(slot);
        return r;
      },
      removeCalendarFeed: (slot) => void this.calendar.removeFeed(slot).then(() => this.sync.feedChanged(slot)),
      refreshCalendar: () => { void this.calendar.refresh(); void this.microsoft.refresh(); },
      joinMeeting: (key) => this.joinMeeting(key),
      markInMeeting: (key) => this.markInMeeting(key),
      endMeeting: () => this.endMeeting(),
      openURL: (url) => { if (isValidHTTPURL(url)) void shell.openExternal(url); },
      startKeepAwake: (h) => this.keepAwake.start(h),
      stopKeepAwake: () => this.keepAwake.stop(),
      setKeepAwakeHours: (h) => { this.keepAwake.selectedHours = Math.max(0.25, Math.min(24, Number(h) || 4)); this.broadcast(); },
      connectProvider: (id) => void this.usage.connect(id),
      cancelConnect: (id) => this.usage.cancel(id),
      disconnectProvider: (id) => this.usage.disconnect(id),
      refreshUsage: () => void this.usage.refreshAll(),
      openUsagePage: (id) => {
        const url = { claude: 'https://claude.ai/settings/usage', codex: 'https://chatgpt.com/codex/settings/usage', cursor: 'https://cursor.com/dashboard?tab=usage' }[id];
        if (url) void shell.openExternal(url);
      },
      musicToggle: () => this.music.togglePlay(),
      musicNext: () => this.music.next(),
      musicPrevious: () => this.music.previous(),
      musicSeek: (s) => this.music.seek(Number(s) || 0),
      setPreference: (key, value) => this.setPref(key, value),
      expand: (focus) => this.notch.expand(focus !== false),
      collapse: () => this.notch.collapse(),
      openSettings: (section) => this.openSettings(section),
      setPanelPinned: (p) => this.notch.setPinned(!!p),
      saveBuddyPass: async (rect) => {
        const img = await this.capture(sender, rect);
        if (!img) return 'Could not render';
        this.notch.setHoldOpen(true);
        const res = await dialog.showSaveDialog({ defaultPath: 'BOO-Buddy-Pass.png', filters: [{ name: 'PNG image', extensions: ['png'] }] });
        this.notch.setHoldOpen(false);
        if (res.canceled || !res.filePath) return null;
        try { fs.writeFileSync(res.filePath, img.toPNG()); return 'Saved'; } catch { return 'Not saved'; }
      },
      copyBuddyPass: async (rect) => {
        const img = await this.capture(sender, rect);
        if (!img) return 'Could not render';
        try {
          await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })]);
          return 'Copied';
        } catch {
          return 'Could not copy';
        }
      },
      exportData: async () => {
        const res = await dialog.showSaveDialog({ defaultPath: `BOO-export-${dayKey(now())}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (res.canceled || !res.filePath) return null;
        // Calendar links are secrets and are not part of the export.
        const { cachedEvents: _c, sync: _s, ...rest } = this.data;
        fs.writeFileSync(res.filePath, JSON.stringify({ exportedAt: new Date().toISOString(), app: 'BOO for Windows', ...rest }, null, 2));
        return res.filePath;
      },
      deleteAllData: async () => {
        const parent = this.settings ?? undefined;
        const r = await dialog.showMessageBox(parent!, {
          type: 'warning', buttons: ['Delete everything', 'Cancel'], defaultId: 1, cancelId: 1,
          message: 'Delete all BOO data?',
          detail: 'Tasks, notes, focus history, your companion, Buddy Pass stats and saved calendar links are removed from this PC, and sync with your Mac is turned off. What is on the Mac stays there. This cannot be undone.',
        });
        if (r.response !== 0) return false;
        this.claude.disconnect();
        await this.sync.unpair(); // first, so the deletion doesn't reach the Mac
        this.engine.reset();
        this.calendar.clear();
        await this.microsoft.signOut();
        this.secrets.clear();
        this.store.reset();
        this.data.companion = newCompanion(now());
        this.store.save();
        this.broadcast();
        return true;
      },
      quit: () => app.quit(),
    };
  }

  private async capture(sender: Electron.WebContents, rect: { x: number; y: number; width: number; height: number }) {
    const r = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
    if (r.width <= 0 || r.height <= 0) return null;
    try { return await sender.capturePage(r); } catch { return null; }
  }

  /** Switching a part off also stops what it was doing in the background. */
  private applyFeatures() {
    this.registerHotkey();
    if (!this.on('focus')) this.engine.reset();
    if (!this.on('keepAwake') && this.keepAwake.isActive) this.keepAwake.stop();
    if (!this.on('files')) this.files.clear();
    if (!this.on('claude') && this.claude.view.connected) this.claude.disconnect();
    if (this.on('calendar')) void this.calendar.refresh(true);
    this.refreshMicrosoft();
    void this.usage.refreshAll();
    this.tickMeeting();
  }

  private setPref<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    const p = this.prefs();
    if (!(key in p)) return;
    if (key === 'pillWidth' || key === 'musicPillWidth') value = clampPillWidth(value) as Preferences[K];
    if (key === 'pillTheme' && !PILL_THEMES.some((t) => t.id === value)) return;
    if (key === 'disabledFeatures') value = FEATURES.map((f) => f.id).filter((id) => (value as unknown as FeatureID[]).includes(id)) as unknown as Preferences[K];
    p[key] = value;
    // BOO must stay reachable: the pill and the tray icon are never both off.
    if (key === 'showPill' && !value && !p.showTrayIcon) { p.showTrayIcon = true; this.setupTray(); }
    if (key === 'showTrayIcon' && !value && !p.showPill) { p.showPill = true; this.notch.refreshShown(); }
    this.store.save();
    switch (key) {
      case 'hotkey': this.registerHotkey(); break;
      case 'focusMinutes': this.engine.tick(); break; // the idle clock shows it at once
      case 'disabledFeatures': this.applyFeatures(); break;
      case 'launchAtLogin': this.applyLoginItem(); break;
      case 'hideFromScreenCapture': this.notch.applyContentProtection(); break;
      case 'showTrayIcon': this.setupTray(); break;
      case 'showPill': this.notch.refreshShown(); this.rebuildTrayMenu(); break;
      case 'keepScreenOn': this.keepAwake.refresh(); break;
      case 'holidayOutfits': this.applyHolidayOutfit(); break;
      case 'meetingLeadMinutes': this.tickMeeting(); break;
      case 'followActiveDisplay': this.notch.layout(); break;
      case 'enabledReminderListIDs': case 'microsoftClientID': void this.microsoft.refresh(); break;
      case 'showMicrosoftCalendar': this.tickMeeting(); break;
      case 'showClaudeMeter': case 'showCodexMeter': case 'showCursorMeter': void this.usage.refreshAll(); break;
      case 'musicAllPlayers': this.music.setSources(); break;
      case 'musicEnabled': case 'focusDNDSync': this.music.sync(); if (key === 'focusDNDSync' && !value) this.music.releaseFocus(); break;
    }
    if (this.quitting) return;
    this.broadcast();
  }
}
