import { describe, expect, it } from 'vitest';
import * as T from '../src/core/tasks';
import { FocusEngine, type FocusHost, formatClock } from '../src/core/focus';
import { DEFAULT_PREFERENCES, newCompanion, normalizeData } from '../src/core/store';
import { normalizeFeedURL, parseICS, resolveZone } from '../src/core/ics';
import { bestMeetingURL, collapsedPriorityMeeting, computeMeetingState, deduplicate, joinLabel, shortTitle } from '../src/core/meeting';
import { claudeHoldsLogin, claudeSnapshot, claudeTokenFromCredentials, codexAuthFromFile, codexSnapshotFromAPI, codexSnapshotFromTail, cursorCookie, cursorSnapshot, cursorSnapshotFromAPI, resetLabel } from '../src/core/usage';
import { baseTitle, currentLine, parseLRC, parseLyrics, timedMatch } from '../src/core/lyrics';
import { achievement, buddySnapshot, deriveMood, GALLERY, holidayOutfit, look, recordMeetingSurvived, searchCompanions } from '../src/core/companion';
import { FEATURES, isOn, presetPreferences, shownTab } from '../src/core/features';
import { reconcile } from '../src/core/music';
import { clampPillWidth } from '../src/core/pill';
import { pixelCompanion, PIXELS, wornOutfit } from '../src/core/pixel';
import { isNewer, newestWindowsRelease } from '../src/core/update';
import { computeInsights } from '../src/core/insights';
import { addLocal, dueLabel, dueNow, parseReminder, prune, setDone } from '../src/core/reminders';
import type { CalendarEvent, FocusSessionRecord, Preferences, TaskItem } from '../src/shared/types';

describe('tasks (port of TaskServiceTests)', () => {
  it('creates, completes and validates URLs', () => {
    let tasks: TaskItem[] = [];
    tasks = T.addTask(tasks, 'Ship BOO', 1, 'https://example.com/x');
    expect(T.openTasks(tasks)).toHaveLength(1);
    tasks = T.addTask(tasks, 'Bad', 2, 'javascript:alert(1)');
    expect(T.openTasks(tasks)).toHaveLength(1); // an invalid link blocks the add
    const task = T.openTasks(tasks)[0];
    expect(T.domainLabel(task)).toBe('example.com');
    tasks = T.complete(tasks, task.id, 3);
    expect(T.openTasks(tasks)).toHaveLength(0);
    // Completed tasks stay listed (struck through), not removed.
    expect(T.listedTasks(tasks, true)).toHaveLength(1);
    expect(T.listedTasks(tasks, true)[0].isCompleted).toBe(true);
    expect(T.listedTasks(tasks, false)).toHaveLength(0);
  });

  it('keeps a completed task in place and clears completed', () => {
    let tasks: TaskItem[] = [];
    for (const [i, t] of ['A', 'B', 'C'].entries()) tasks = T.addTask(tasks, t, i);
    const before = T.listedTasks(tasks, true).map((t) => t.title);
    expect(before).toEqual(['C', 'B', 'A']); // newest first, like the Mac app
    tasks = T.complete(tasks, T.listedTasks(tasks, true)[0].id, 10);
    expect(T.listedTasks(tasks, true).map((t) => t.title)).toEqual(before);
    tasks = T.clearCompleted(tasks);
    expect(T.listedTasks(tasks, true)).toHaveLength(2);
  });

  it('allows only one active focus task', () => {
    let tasks = T.addTask(T.addTask([], 'A', 1), 'B', 2);
    const [b, a] = T.listedTasks(tasks, true);
    tasks = T.setActiveFocus(tasks, a.id);
    tasks = T.setActiveFocus(tasks, b.id);
    expect(tasks.find((t) => t.id === a.id)!.isActiveFocus).toBe(false);
    expect(tasks.find((t) => t.id === b.id)!.isActiveFocus).toBe(true);
  });

  it('reorders by moving to an index', () => {
    let tasks: TaskItem[] = [];
    for (const t of ['A', 'B', 'C']) tasks = T.addTask(tasks, t, 0);
    const c = T.listedTasks(tasks, true)[0];
    tasks = T.move(tasks, c.id, 2, true, 9);
    expect(T.listedTasks(tasks, true).map((t) => t.title)).toEqual(['B', 'A', 'C']);
  });

  it('validates http(s) URLs only', () => {
    expect(T.isValidHTTPURL('https://ok.com')).toBe(true);
    expect(T.isValidHTTPURL('file:///tmp/x')).toBe(false);
    expect(T.isValidHTTPURL('not a url')).toBe(false);
  });
});

function makeEngine(over: Partial<Preferences> = {}) {
  let now = 1_000_000;
  let sessions: FocusSessionRecord[] = [];
  const credited: Record<string, number> = {};
  const prefs = { ...DEFAULT_PREFERENCES, soundEffects: false, ...over };
  const events: string[] = [];
  const host: FocusHost = {
    now: () => now,
    prefs: () => prefs,
    sessions: () => sessions,
    setSessions: (s) => { sessions = s; },
    addFocusSeconds: (id, s) => { credited[id] = (credited[id] ?? 0) + s; },
    setActiveFocus: () => {},
    activeTaskID: () => null,
    onChange: () => {},
    onFocusCompleted: () => events.push('focusDone'),
    onBreakCompleted: () => events.push('breakDone'),
  };
  const engine = new FocusEngine(host);
  return { engine, advance: (ms: number) => { now += ms; engine.tick(); }, sessions: () => sessions, credited, events, host };
}

describe('focus engine (port of FocusTimerEngineTests)', () => {
  it('break time does not count as focus time', () => {
    const { engine, advance, credited } = makeEngine();
    engine.startFocus('task-1');
    expect(engine.state.kind).toBe('runningFocus');
    advance(60_000);
    engine.startBreak(false);
    expect(engine.state).toEqual({ kind: 'timedBreak', isLong: false });
    const before = credited['task-1'];
    expect(before).toBe(60);
    advance(120_000);
    engine.skip();
    expect(credited['task-1']).toBe(before);
  });

  it('pause stops running state, resume continues', () => {
    const { engine, advance } = makeEngine();
    engine.startFocus(null);
    advance(10_000);
    engine.pause('manual');
    expect(engine.state.kind).toBe('pausedManual');
    advance(60_000);
    expect(engine.elapsed).toBe(10); // paused time is not counted
    engine.resume();
    expect(engine.state.kind).toBe('runningFocus');
  });

  it('restarts after a break completes', () => {
    const { engine, advance, events } = makeEngine({ shortBreakMinutes: 1 });
    engine.startBreak(false);
    advance(61_000);
    expect(engine.state.kind).toBe('idle');
    expect(events).toContain('breakDone');
    engine.startFocus(null);
    expect(engine.state.kind).toBe('runningFocus');
  });

  it('reset returns to idle and start works again', () => {
    const { engine } = makeEngine();
    engine.startFocus(null);
    engine.pause('manual');
    engine.reset();
    expect(engine.state.kind).toBe('idle');
    engine.startFocus(null);
    expect(engine.state.kind).toBe('runningFocus');
  });

  it('completes a focus session and auto-starts a long break every N sessions', () => {
    const { engine, advance, sessions } = makeEngine({ focusMinutes: 1, autoStartBreak: true, longBreakAfter: 2 });
    engine.startFocus(null);
    advance(61_000);
    expect(engine.state).toEqual({ kind: 'timedBreak', isLong: false });
    engine.skip();
    engine.startFocus(null);
    advance(61_000);
    expect(engine.state).toEqual({ kind: 'timedBreak', isLong: true });
    expect(sessions().filter((s) => s.sessionType === 'focus' && s.status === 'completed')).toHaveLength(2);
    expect(sessions().find((s) => s.status === 'completed')!.actualFocusSeconds).toBe(60);
  });

  it('system pause only applies when enabled', () => {
    const a = makeEngine({ pauseOnLockSleep: false });
    a.engine.startFocus(null);
    a.engine.handleSystemPause('systemLock');
    expect(a.engine.state.kind).toBe('runningFocus');
    const b = makeEngine();
    b.engine.startFocus(null);
    b.engine.handleSystemPause('systemLock');
    expect(b.engine.state.kind).toBe('pausedManual');
  });

  it('restores a running session and drops stale ones', () => {
    const { engine, host, sessions } = makeEngine();
    engine.startFocus(null);
    const fresh = new FocusEngine(host);
    fresh.restoreIfNeeded();
    expect(fresh.state.kind).toBe('runningFocus');
    host.setSessions(sessions().map((s) => ({ ...s, startedAt: s.startedAt - 13 * 3600_000 })));
    const stale = new FocusEngine(host);
    stale.restoreIfNeeded();
    expect(stale.state.kind).toBe('idle');
    expect(sessions()[0].status).toBe('interrupted');
  });

  it('formats a clock', () => {
    expect(formatClock(1500)).toBe('25:00');
    expect(formatClock(65)).toBe('01:05');
  });
});

describe('calendar (port of UsageAndCalendarTests)', () => {
  const ev = (key: string, source: string): CalendarEvent => ({
    dedupeKey: key, eventID: key, calendarID: 'c', source, title: 'Sync', startAt: 1_000_000, endAt: 1_900_000, isAllDay: false,
  });

  it('deduplicates the same meeting from two sources', () => {
    expect(deduplicate([ev('a', 'outlook'), ev('b', 'google')])).toHaveLength(1);
  });

  it('parses folded lines, TZID and weekly recurrence', () => {
    const ics = [
      'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:a1', 'SUMMARY:Standup\\, da', ' ily',
      'DTSTART;TZID=America/New_York:20260105T090000', 'DTEND;TZID=America/New_York:20260105T093000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:b1', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20260110', 'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const from = 1_767_000_000_000; // 2025-12-29
    const evs = parseICS(ics, from, from + 60 * 86400_000);
    const a1 = evs.filter((e) => e.eventID === 'a1');
    expect(a1).toHaveLength(4);
    expect(a1[0].title).toBe('Standup, daily');
    // 09:00 New York in January is 14:00 UTC.
    expect(new Date(a1[0].startAt).toISOString()).toBe('2026-01-05T14:00:00.000Z');
    expect(new Date(a1[1].startAt).toISOString()).toBe('2026-01-07T14:00:00.000Z');
    expect(a1[0].endAt - a1[0].startAt).toBe(30 * 60_000);
    expect(evs.find((e) => e.eventID === 'b1')!.isAllDay).toBe(true);
  });

  it('keeps wall-clock time across a DST change', () => {
    const ics = [
      'BEGIN:VEVENT', 'UID:d', 'SUMMARY:Daily', 'DTSTART;TZID=America/New_York:20260306T090000', 'RRULE:FREQ=DAILY;COUNT=4', 'END:VEVENT',
    ].join('\n');
    const evs = parseICS(ics, Date.UTC(2026, 2, 1), Date.UTC(2026, 3, 1));
    // DST starts 8 March 2026 in the US: 14:00 UTC before, 13:00 UTC after.
    expect(evs.map((e) => new Date(e.startAt).toISOString().slice(11, 16))).toEqual(['14:00', '14:00', '13:00', '13:00']);
  });

  it('honours EXDATE, RECURRENCE-ID overrides and cancelled events', () => {
    const ics = [
      'BEGIN:VEVENT', 'UID:r', 'SUMMARY:Sync', 'DTSTART:20260105T100000Z', 'DTEND:20260105T103000Z', 'RRULE:FREQ=DAILY;COUNT=5',
      'EXDATE:20260106T100000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:r', 'RECURRENCE-ID:20260107T100000Z', 'SUMMARY:Sync (moved)', 'DTSTART:20260107T150000Z', 'DTEND:20260107T153000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:x', 'STATUS:CANCELLED', 'SUMMARY:Gone', 'DTSTART:20260105T100000Z', 'END:VEVENT',
    ].join('\n');
    const evs = parseICS(ics, Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 31));
    const times = evs.map((e) => `${new Date(e.startAt).toISOString().slice(5, 16)} ${e.title}`).sort();
    expect(times).toEqual(['01-05T10:00 Sync', '01-07T15:00 Sync (moved)', '01-08T10:00 Sync', '01-09T10:00 Sync']);
  });

  it('understands Outlook Windows zone names', () => {
    expect(resolveZone('Pakistan Standard Time')).toBe('Asia/Karachi');
    const ics = ['BEGIN:VEVENT', 'UID:o', 'SUMMARY:Call', 'DTSTART;TZID=Pakistan Standard Time:20261217T163000', 'END:VEVENT'].join('\n');
    const [e] = parseICS(ics, Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 31));
    expect(new Date(e.startAt).toISOString()).toBe('2026-12-17T11:30:00.000Z');
  });

  it('finds the meeting link and labels it', () => {
    const url = bestMeetingURL('Agenda https://docs.example.com/a then https://us02web.zoom.us/j/123?pwd=x');
    expect(url).toBe('https://us02web.zoom.us/j/123?pwd=x');
    expect(joinLabel(url)).toBe('Join Zoom');
    expect(joinLabel('https://teams.microsoft.com/l/meetup-join/1')).toBe('Join Teams');
  });

  it('finds the call link wherever a feed keeps it, and cleans it', () => {
    const link = (line: string) => parseICS(`BEGIN:VEVENT\nUID:1\nDTSTART:20260720T140000Z\n${line}\nEND:VEVENT`, Date.UTC(2026, 6, 1), Date.UTC(2026, 7, 1))[0].meetingURL;
    expect(link('X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij');
    expect(link('X-MICROSOFT-SKYPETEAMSMEETINGURL:https://teams.microsoft.com/l/meetup-join/9')).toBe('https://teams.microsoft.com/l/meetup-join/9');
    expect(link('CONFERENCE;VALUE=URI;FEATURE=VIDEO:https://call.example.com/7')).toBe('https://call.example.com/7');
    expect(link('DESCRIPTION:<a href="https://zoom.us/j/1?a=b&amp;pwd=x">Join</a>')).toBe('https://zoom.us/j/1?a=b&pwd=x');
    expect(link('DESCRIPTION:Call (https://zoom.us/j/55).')).toBe('https://zoom.us/j/55');
  });

  it('keeps the call link when the same meeting comes from two calendars', () => {
    const e = { dedupeKey: 'a', title: 'Standup', startAt: 1000, endAt: 2000, meetingURL: null } as CalendarEvent;
    const url = 'https://teams.microsoft.com/l/meetup-join/1';
    expect(deduplicate([e, { ...e, dedupeKey: 'b', meetingURL: url }])).toEqual([{ ...e, meetingURL: url }]);
    expect(e.meetingURL).toBeNull();
  });

  it('normalises webcal links and rejects others', () => {
    expect(normalizeFeedURL('webcal://x.com/a.ics')).toBe('https://x.com/a.ics');
    expect(normalizeFeedURL('file:///etc/passwd')).toBeNull();
  });

  it('computes meeting state and the collapsed priority', () => {
    const now = 10_000_000;
    const e: CalendarEvent = { ...ev('m', 'ics'), startAt: now + 3 * 60_000, endAt: now + 33 * 60_000 };
    const { state } = computeMeetingState([e], now, 5, null);
    expect(state).toEqual({ kind: 'upcoming', event: e, minutes: 3 });
    expect(collapsedPriorityMeeting(state, now, 5)).toEqual(e);
    expect(collapsedPriorityMeeting(state, now, 2)).toBeNull();
    expect(computeMeetingState([e], now + 4 * 60_000, 5, null).state.kind).toBe('starting');
    expect(computeMeetingState([e], now + 40 * 60_000, 5, 'm').joinedEnded).toBe(true);
  });
});

describe('usage meters', () => {
  it('is unknown, never zero, for Cursor', () => {
    const s = cursorSnapshot(0);
    expect(s.freshness).toBe('unavailable');
    expect(s.windows).toHaveLength(0);
  });

  it('parses Claude limits and drops expired windows', () => {
    const now = 1_000_000_000;
    const snap = claudeSnapshot({ rate_limits: { five_hour: { used_percentage: 42.5, resets_at: 1_003_600 }, seven_day: { used_percentage: 10, resets_at: 999_000 } } }, now, now);
    expect(snap.windows).toHaveLength(1);
    expect(snap.windows[0].name).toBe('5-hour session');
    expect(snap.windows[0].usedPercent).toBe(42.5);
    expect(resetLabel(snap.windows[0], now)).toBe('resets in 1h 0m');
    const raw = claudeSnapshot({ five_hour: { utilization: 7, resets_at: '2099-01-01T00:00:00Z' } }, now, now);
    expect(raw.windows[0].usedPercent).toBe(7);
    const none = claudeSnapshot({ rate_limits: null }, now, now);
    expect(none.windows).toHaveLength(0);
    expect(none.freshness).toBe('unavailable');
  });

  it('reads the Claude Code token from the Windows credentials file', () => {
    const json = JSON.stringify({ claudeAiOauth: { accessToken: 'tok', expiresAt: 2000 } });
    expect(claudeTokenFromCredentials(json, 1000)).toBe('tok');
    expect(claudeTokenFromCredentials(json, 3000)).toBeNull();
    expect(claudeTokenFromCredentials('nope', 0)).toBeNull();
    expect(claudeHoldsLogin(json)).toBe(true); // expired or not
    expect(['{"claudeAiOauth":{"accessToken":"","expiresAt":0}}', '{"mcpOAuth":{"x":{"accessToken":"t"}}}', 'nope', null].some(claudeHoldsLogin)).toBe(false);
  });

  it('parses Codex weekly-only and expired windows', () => {
    const now = 2_000_000_000;
    const weekly = '{"timestamp":"2033-05-18T03:33:19.000Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"primary":{"used_percent":37.0,"window_minutes":10080,"resets_at":2100000},"secondary":null,"plan_type":"free"}}}';
    const a = codexSnapshotFromTail('garbage\n' + weekly, now, now);
    expect(a?.windows.map((w) => w.name)).toEqual(['Weekly']);
    expect(a?.windows[0].usedPercent).toBe(37);
    expect(a?.planLabel).toBe('Free');
    const b = codexSnapshotFromTail(weekly.replace('2100000', '1999000'), now, now);
    expect(b?.windows[0].usedPercent).toBeNull();
    expect(codexSnapshotFromTail('{"payload":{"type":"token_count","rate_limits":null}}', now, now)).toBeNull();
  });
});

describe('companion and buddy pass', () => {
  it('counts a survived meeting once', () => {
    let recs = recordMeetingSurvived([], 'meet-1', 1, () => 'x');
    recs = recordMeetingSurvived(recs, 'meet-1', 2, () => 'y');
    const p = newCompanion(0, () => 0.0042);
    expect(buddySnapshot(p, 'idle', [], [], recs, 0).meetingsSurvived).toBe(1);
    expect(buddySnapshot(p, 'idle', [], [], recs, 0).buddyNumber).toBe('N° 0042');
  });

  it('picks the achievement', () => {
    const base = { buddyNumber: '', name: 'BOO', status: '', daysTogether: 1, tasksFed: 0, focusedSeconds: 0, meetingsSurvived: 0 };
    expect(achievement(base).title).toBe('Freshly Hatched');
    expect(achievement({ ...base, tasksFed: 1 }).title).toBe('First Bite');
    expect(achievement({ ...base, focusedSeconds: 40_000 }).title).toBe('Deep Focus Master');
  });

  it('derives mood from the timer and feeding', () => {
    const p = newCompanion(0);
    const now = Date.UTC(2026, 5, 1, 12);
    expect(deriveMood(p, { kind: 'runningFocus' }, false, now, null)).toBe('focusing');
    expect(deriveMood(p, { kind: 'idle' }, true, now, null)).toBe('meeting');
    expect(deriveMood(p, { kind: 'idle' }, false, now, null)).toBe('hungry');
    expect(deriveMood({ ...p, lastFedAt: now }, { kind: 'idle' }, false, now, null)).toBe('idle');
    expect(deriveMood(p, { kind: 'idle' }, false, now, null, true)).toBe('idle');
  });

  it('dresses up for holidays', () => {
    expect(holidayOutfit(new Date(2026, 9, 31).getTime())).toBe('halloween');
    expect(holidayOutfit(new Date(2026, 11, 24).getTime())).toBe('winter');
    expect(holidayOutfit(new Date(2026, 0, 1).getTime())).toBe('newYear');
    expect(holidayOutfit(new Date(2026, 5, 15).getTime())).toBeNull();
  });
});

describe('insights and store', () => {
  it('computes the week', () => {
    const now = new Date(2026, 11, 17, 15).getTime();
    let tasks = T.addTask([], 'A', now - 3600_000);
    tasks = T.complete(tasks, tasks[0].id, now);
    const sessions: FocusSessionRecord[] = [{
      id: 's', startedAt: now - 2 * 86400_000, plannedDurationSeconds: 1500, actualFocusSeconds: 1500,
      status: 'completed', sessionType: 'focus', accumulatedBeforePause: 1500,
    }];
    const i = computeInsights(tasks, sessions, now);
    expect(i.completedWeek).toBe(1);
    expect(i.focusWeekMinutes).toBe(25);
    expect(i.activeDays).toBe(2);
    expect(i.streak).toBe(1);
    expect(i.headline).toBe('Momentum is building');
  });

  it('still counts completed tasks after they are deleted', () => {
    const now = new Date(2026, 11, 17, 15).getTime(), p = newCompanion(now);
    let tasks = ['A', 'B', 'Open'].reduce((all, t) => T.addTask(all, t, now), [] as TaskItem[]);
    tasks = T.complete(T.complete(tasks, tasks[0].id, now), tasks[1].id, now - 86400_000);
    const count = (left: TaskItem[], fed: Record<string, number>) => {
      const i = computeInsights(left, [], now, fed), b = buddySnapshot(p, 'idle', left, [], [], now, fed);
      return { fed: b.tasksFed, status: b.status, completed: i.completed, streak: i.streak };
    };
    const before = count(tasks, {});
    expect(before).toEqual({ fed: 2, status: 'FED', completed: [0, 0, 0, 0, 0, 1, 1], streak: 2 });
    const fed = T.keepFed({}, tasks); // the open one was never fed
    expect(count([], fed)).toEqual(before);
    expect(count(tasks, fed)).toEqual(before); // one that came back in a sync counts once
    expect(JSON.stringify(fed)).not.toContain('"A"');
    expect(normalizeData(JSON.parse(JSON.stringify({ fed }))).fed).toEqual(fed); // survives a restart
    expect(normalizeData({ tasks: [] }).fed).toEqual({});
  });

  it('fills missing fields from older data', () => {
    const d = normalizeData({ tasks: [{ id: '1' }], preferences: { focusMinutes: 50 } });
    expect(d.tasks).toHaveLength(1);
    expect(d.preferences.focusMinutes).toBe(50);
    expect(d.preferences.shortBreakMinutes).toBe(5);
    expect(normalizeData('garbage').tasks).toEqual([]);
  });
});

describe('reminders', () => {
  const now = new Date(2026, 11, 17, 15, 0).getTime(); // 3 pm
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

  it('reads a time out of what was typed', () => {
    expect(parseReminder('stretch in 20m', now)).toEqual({ title: 'stretch', dueAt: now + 20 * 60_000 });
    expect(parseReminder('call mom at 5pm', now)).toEqual({ title: 'call mom', dueAt: at(17, 17) });
    expect(parseReminder('standup notes tomorrow 9:30', now)).toEqual({ title: 'standup notes', dueAt: at(18, 9, 30) });
    expect(parseReminder('pay rent tomorrow', now)).toEqual({ title: 'pay rent', dueAt: at(18, 9) });
    expect(parseReminder('water plants at 9', now)).toEqual({ title: 'water plants', dueAt: at(18, 9) }); // 9 has passed today
    expect(parseReminder('buy 2 apples', now)).toEqual({ title: 'buy 2 apples', dueAt: null });
    expect(parseReminder('Go to excise office', now)).toEqual({ title: 'Go to excise office', dueAt: null });
  });

  it('announces a due reminder once and prunes old completed ones', () => {
    let items = addLocal([], 'stretch in 1m', now);
    expect(dueNow(items, now)).toHaveLength(0);
    expect(dueNow(items, now + 61_000)).toHaveLength(1);
    items = items.map((r) => ({ ...r, notified: true }));
    expect(dueNow(items, now + 61_000)).toHaveLength(0);
    items = setDone(items, items[0].id, true, now);
    expect(prune(items, now + 3600_000)).toHaveLength(1);
    expect(prune(items, now + 2 * 86_400_000)).toHaveLength(0);
  });

  it('labels due times', () => {
    expect(dueLabel(at(17, 17), now)).toMatch(/5:00/);
    expect(dueLabel(at(18, 9), now)).toMatch(/^tomorrow/);
    expect(dueLabel(at(17, 10), now)).toMatch(/overdue/);
  });
});

describe('1.0.1: providers and lyrics', () => {
  it('reads Codex account usage from the API', () => {
    const now = 1_000_000_000;
    const s = codexSnapshotFromAPI({ plan_type: 'plus', rate_limit: { primary_window: { used_percent: 23, limit_window_seconds: 18000, reset_after_seconds: 3600 }, secondary_window: { used_percent: 41, limit_window_seconds: 604800, reset_at: 1_000_500 } } }, now)!;
    expect(s.windows.map((w) => w.name)).toEqual(['5-hour session', 'Weekly']);
    expect(s.windows[0].resetsAt).toBe(now + 3600_000);
    expect(s.windows[1].resetsAt).toBe(1_000_500_000);
    expect(s.planLabel).toBe('Plus');
    expect(codexSnapshotFromAPI({}, now)).toBeNull();
    expect(codexAuthFromFile('{"tokens":{"access_token":"a","account_id":"x"}}')).toEqual({ access: 'a', account: 'x' });
    expect(codexAuthFromFile('{"OPENAI_API_KEY":"sk"}')).toBeNull();
  });

  it('reads Cursor plan usage and builds its session cookie', () => {
    const now = Date.UTC(2026, 11, 17);
    const s = cursorSnapshotFromAPI({ membershipType: 'pro_plus', billingCycleEnd: '2027-01-01T00:00:00.000Z', individualUsage: { plan: { totalPercentUsed: 12.5, apiPercentUsed: 3 } } }, now)!;
    expect(s.windows.map((w) => `${w.name} ${w.usedPercent}`)).toEqual(['Total 12.5', 'API 3']);
    expect(s.planLabel).toBe('Pro Plus');
    const payload = Buffer.from(JSON.stringify({ sub: 'auth0|user_42', exp: now / 1000 + 3600 })).toString('base64url');
    expect(cursorCookie(`h.${payload}.s`, now)?.cookie).toBe(`user_42%3A%3Ah.${payload}.s`);
    expect(cursorCookie(`h.${payload}.s`, now + 7200_000)).toBeNull();
  });

  it('parses synced lyrics with several stamps per line', () => {
    const lines = parseLRC('[ar:Someone]\n[00:12.50]Hello\n[00:05.00][01:00.00]Chorus\nno stamp');
    expect(lines).toEqual([{ time: 5, text: 'Chorus' }, { time: 12.5, text: 'Hello' }, { time: 60, text: 'Chorus' }]);
    expect(currentLine(lines, 13)).toBe(1);
    expect(currentLine(lines, 1)).toBe(-1);
    expect(parseLyrics({ plainLyrics: ' words ' })).toEqual({ kind: 'plain', text: 'words' });
    expect(parseLyrics({ instrumental: true })).toEqual({ kind: 'none' });
  });
});

describe('Mac 1.0.2 and 1.0.3', () => {
  it('lists every companion once and finds them by related words', () => {
    expect(PIXELS).toHaveLength(442);
    expect(new Set(GALLERY.map((l) => l.id)).size).toBe(GALLERY.length);
    expect(searchCompanions('kitten', null).map((l) => l.id)).toContain('pixel:cat');
    expect(searchCompanions('KITTEN', 'Food')).toEqual([]);
    expect(searchCompanions('', 'BOO')).toHaveLength(11);
    expect(look('pixel:cat').title).toBe('Cat');
    expect(look('pixel:nope').id).toBe('default');
    // Both sets have a ghost.
    expect(look('ghost').color).not.toBe(look('pixel:ghost').color);
  });

  it('puts hats on the head and shades on the eyes', () => {
    const c = pixelCompanion('pixel:alien')!;
    expect(wornOutfit(c, 'none')).toBeNull();
    expect(wornOutfit(c, 'shades')!.y).toBe(c.eye - 1);
    expect(wornOutfit(c, 'crown')).toMatchObject({ x: c.x - 8, y: c.top - 6 + 2 });
  });

  it('switches features off, and never leaves the panel blank', () => {
    const p = { ...DEFAULT_PREFERENCES };
    expect(FEATURES.every((f) => isOn(p, f.id))).toBe(true);
    const minimal = { ...p, ...presetPreferences('minimal') };
    expect(FEATURES.some((f) => isOn(minimal, f.id))).toBe(false);
    expect(shownTab(minimal, 'cards')).toBe('music');
    expect(shownTab(minimal, 'files')).toBe('music');
    expect(shownTab({ ...p, ...presetPreferences('balanced') }, 'insights')).toBe('cards');
    expect(presetPreferences('everything').disabledFeatures).toEqual([]);
  });

  it('keeps old preference files working and widths in range', () => {
    const p = normalizeData({ preferences: { hotkey: 'Alt+X' } }).preferences;
    expect(p).toMatchObject({ hotkey: 'Alt+X', disabledFeatures: [], pillTheme: 'midnight', pillWidth: 240 });
    expect([clampPillWidth(10), clampPillWidth(9999), clampPillWidth('x')]).toEqual([120, 420, 240]);
  });

  it('keeps a just-completed task listed while it lingers', () => {
    const tasks = T.complete(T.addTask([], 'a', 1), T.addTask([], 'a', 1)[0].id, 2);
    const done = T.addTask([], 'b', 1).map((t) => ({ ...t, isCompleted: true }));
    expect(T.listedTasks(done, false)).toEqual([]);
    expect(T.listedTasks(done, false, new Set([done[0].id]))).toHaveLength(1);
    expect(tasks).toHaveLength(1);
  });

  it('uses timed lyrics only from a recording of the same length', () => {
    const hit = { duration: 201, syncedLyrics: '[00:01.00]Hi' };
    expect(timedMatch([{ duration: 240, syncedLyrics: '[00:09.00]No' }, { duration: 200, syncedLyrics: null }, hit], 200)).toEqual([{ time: 1, text: 'Hi' }]);
    expect(timedMatch([{ ...hit, duration: 203 }], 200)).toBeNull();
    expect(timedMatch({ error: 1 }, 200)).toBeNull();
    expect(baseTitle('Song - Remastered 2011')).toBe('Song');
    expect(currentLine([{ time: 5, text: 'a' }], 4.9)).toBe(-1); // never early
  });

  it('does not let a slow player undo a click', () => {
    const v = { active: true, playing: false, key: 'k', source: null, title: '', artist: '', album: '', duration: 100, position: 40, positionAt: 10_000, lastPlayingAt: 0 };
    const pending = { playingUntil: 11_500, commandAt: 10_000 };
    // Paused at 40 s; the player still says "playing", from an older position.
    expect(reconcile(v, { key: 'k', playing: true, position: 30, positionAt: 5_000 }, pending, 10_300)).toMatchObject({ playing: false, position: 40 });
    // Once it has caught up, or the grace is over, the player is the truth.
    expect(reconcile(v, { key: 'k', playing: true, position: 41, positionAt: 11_600 }, pending, 11_700)).toMatchObject({ playing: true, position: 41 });
    // Another song is always taken as it is.
    expect(reconcile(v, { key: 'n', playing: true, position: 0, positionAt: 9_000 }, pending, 10_300)).toMatchObject({ key: 'n', position: 0 });
  });

  it('finds the newest Windows installer among Mac releases', () => {
    const asset = (v: string, extra = {}) => ({ name: `BOO-Setup-${v}.exe`, browser_download_url: `https://github.com/connect-abdullah/Boo_Notch/releases/download/v${v}/BOO-Setup-${v}.exe`, digest: `sha256:${'a'.repeat(64)}`, ...extra });
    const list = [
      { html_url: 'mac', assets: [{ name: 'BOO.dmg' }] },
      { html_url: 'pre', prerelease: true, assets: [asset('2.0.0')] },
      { html_url: 'old', assets: [asset('1.0.9')] },
      { html_url: 'new', assets: [asset('1.0.10')] },
      { html_url: 'elsewhere', assets: [asset('3.0.0', { browser_download_url: 'https://example.com/BOO-Setup-3.0.0.exe' })] },
    ];
    expect(newestWindowsRelease(list)).toMatchObject({ version: '1.0.10', notesURL: 'new', sha256: 'a'.repeat(64) });
    expect(newestWindowsRelease([{ html_url: 'x', assets: [asset('1.0.4', { digest: null })] }])!.sha256).toBeNull();
    expect(newestWindowsRelease([list[0]])).toBeNull();
    expect(newestWindowsRelease({ message: 'rate limited' })).toBeNull();
    expect([isNewer('1.0.3', '1.0.3'), isNewer('1.1', '1.0.9'), isNewer('1.0.3', '1.0.10')]).toEqual([false, true, false]);
    expect([isNewer('1.0.3.1', '1.0.3'), isNewer('1.0.3', '1.0.3.1'), isNewer('1.0.4', '1.0.3.1')]).toEqual([true, false, true]);
  });
});

// The helpers run in Windows PowerShell, so only Windows can check them (CI does).
describe.runIf(process.platform === 'win32')('PowerShell helpers', () => {
  it.each(['winrt.ps1', 'share.ps1', 'screen.ps1'])('%s parses', async (file) => {
    const { execFileSync } = await import('node:child_process');
    const script = `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path 'src/main/helpers/${file}'), [ref]$null, [ref]$e); if ($e) { $e | Out-String; exit 1 }`;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
  }, 60_000);

  it('share.ps1 compiles its bridge to the Windows Share sheet', async () => {
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'src/main/helpers/share.ps1', '-Check'], { encoding: 'utf8' });
    expect(out.trim()).toBe('ok');
  }, 60_000);

  it('screen.ps1 reports full screen and keeps the pill on top', async () => {
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'test/screen.ps1'], { encoding: 'utf8', timeout: 50_000 });
    expect(JSON.parse(out.trim().split('\n').pop()!)).toEqual({ topBefore: false, normal: false, topAfterTopmost: true, maximized: false, fullScreen: true, minimized: false, helperEnded: true });
  }, 60_000);
});

describe('Cursor app token on Windows', () => {
  it('decrypts Chromium v10 safe storage', async () => {
    const { decryptV10 } = await import('../src/main/cursorToken');
    const crypto = await import('node:crypto');
    const key = crypto.randomBytes(32), nonce = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, nonce);
    const body = Buffer.concat([c.update('header.payload.sig', 'utf8'), c.final()]);
    const blob = Buffer.concat([Buffer.from('v10'), nonce, body, c.getAuthTag()]);
    expect(decryptV10(blob, key)).toBe('header.payload.sig');
    expect(decryptV10(blob, crypto.randomBytes(32))).toBeNull();
    expect(decryptV10(Buffer.from('v11xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'), key)).toBeNull();
  });
});

it('shortens the titles Calendly makes, and only those', () => {
  expect(shortTitle('30 min meeting between Ada Lovelace and Alan Turing')).toBe('30 min meeting');
  expect(shortTitle('15 Minute Meeting between Ada and Alan')).toBe('15 Minute Meeting');
  expect(shortTitle('Difference between A and B')).toBe('Difference between A and B');
  expect(shortTitle('Meeting with Ada')).toBe('Meeting with Ada');
});
