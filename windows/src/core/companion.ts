import type {
  CompanionLookID, CompanionMood, CompanionProfile, HolidayOutfit, TaskItem, FocusSessionRecord, MeetingAttendanceRecord, TimerState,
} from '../shared/types';
import { PIXELS, PIXEL_PREFIX, pixelColor, pixelCompanion } from './pixel';
import { isSameDay, startOfDay } from './store';
import { fedTimes } from './tasks';

export interface CompanionLook {
  id: CompanionLookID;
  title: string;
  color: string; // body hex
  halloween: boolean;
  faceInk: string;
}

const ink = 'rgba(0,0,0,0.75)';
const glow = '#ffd159';

export const LOOKS: CompanionLook[] = [
  { id: 'default', title: 'Lavender', color: '#8c80c7', halloween: false, faceInk: ink },
  { id: 'mint', title: 'Mint', color: '#73c7a3', halloween: false, faceInk: ink },
  { id: 'amber', title: 'Amber', color: '#edb04d', halloween: false, faceInk: ink },
  { id: 'rose', title: 'Rose', color: '#f099ad', halloween: false, faceInk: ink },
  { id: 'sky', title: 'Sky', color: '#66a3e6', halloween: false, faceInk: ink },
  { id: 'pumpkin', title: 'Pumpkin', color: '#f78521', halloween: true, faceInk: ink },
  { id: 'witch', title: 'Witch Purple', color: '#7845b3', halloween: true, faceInk: glow },
  { id: 'slime', title: 'Slime', color: '#73c738', halloween: true, faceInk: ink },
  { id: 'ghost', title: 'Ghost', color: '#e6ebf7', halloween: true, faceInk: ink },
  { id: 'crimson', title: 'Blood Moon', color: '#b31f33', halloween: true, faceInk: glow },
  { id: 'midnight', title: 'Midnight', color: '#2b2957', halloween: true, faceInk: glow },
];

export function look(id: string | null | undefined): CompanionLook {
  const px = pixelCompanion(id);
  if (px) return { id: `pixel:${px.id}`, title: px.title, color: pixelColor(px), halloween: false, faceInk: ink };
  return LOOKS.find((l) => l.id === id) ?? LOOKS[0];
}

export const isLook = (id: string) => LOOKS.some((l) => l.id === id) || !!pixelCompanion(id);

/** Every companion you can pick: the original BOOs, then the pixel companions. */
export const GALLERY: { id: CompanionLookID; title: string; group: string; text: string }[] = [
  ...LOOKS.map((l) => ({ id: l.id, title: l.title, group: 'BOO', text: `${l.title} BOO original${l.halloween ? ' halloween' : ''}`.toLowerCase() })),
  ...PIXELS.map((c) => ({ id: `${PIXEL_PREFIX}${c.id}` as CompanionLookID, title: c.title, group: c.group, text: `${c.title} ${c.group} ${c.tags}`.toLowerCase() })),
];
export const GALLERY_GROUPS = [...new Set(GALLERY.map((l) => l.group))];

/** Companions in `group` (all when null) whose name, set or search tags contain every word typed. */
export function searchCompanions(query: string, group: string | null) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return GALLERY.filter((l) => (group === null || l.group === group) && words.every((w) => l.text.includes(w)));
}

export const OUTFITS: { id: HolidayOutfit; title: string }[] = [
  { id: 'none', title: 'None' },
  { id: 'halloween', title: 'Witch' },
  { id: 'winter', title: 'Beanie' },
  { id: 'newYear', title: 'Party' },
  { id: 'eid', title: 'Eid' },
  { id: 'crown', title: 'Crown' },
  { id: 'shades', title: 'Shades' },
  { id: 'bow', title: 'Bow' },
];

/** Blend two hex colours in sRGB, t in 0…1 toward `b`. */
export function mix(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function islamicMonthDay(ts: number): { m: number; d: number } | null {
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { month: 'numeric', day: 'numeric' }).formatToParts(new Date(ts));
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    const d = Number(parts.find((p) => p.type === 'day')?.value);
    return Number.isFinite(m) && Number.isFinite(d) ? { m, d } : null;
  } catch {
    return null;
  }
}

/** Port of HolidayCalendar.currentOutfit. */
export function holidayOutfit(ts: number): HolidayOutfit | null {
  const d = new Date(ts);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  if (month === 10 && day >= 25) return 'halloween';
  if (month === 12 && day >= 20) return 'winter';
  if (month === 1 && day <= 2) return 'newYear';
  const h = islamicMonthDay(ts);
  // Shawwal 1–3 (Eid al-Fitr) or Dhu al-Hijjah 10–13 (Eid al-Adha).
  if (h && ((h.m === 10 && h.d <= 3) || (h.m === 12 && h.d >= 10 && h.d <= 13))) return 'eid';
  return null;
}

/** Mood from the timer, meeting and feeding state (port of CompanionStore.syncWithTimer + evaluateHunger). */
export function deriveMood(
  p: CompanionProfile, timer: TimerState, inMeeting: boolean, now: number, transient: CompanionMood | null, completedToday = false,
): CompanionMood {
  if (inMeeting) return 'meeting';
  if (transient) return transient;
  switch (timer.kind) {
    case 'runningFocus': return 'focusing';
    case 'pausedManual': return 'resting';
    case 'timedBreak': return 'timedBreak';
  }
  if (p.hungerQuietUntil && p.hungerQuietUntil > now) return 'idle';
  if (completedToday || (p.lastFedAt && isSameDay(p.lastFedAt, now))) return 'idle';
  return 'hungry';
}

export function buddyNumberLabel(p: CompanionProfile): string {
  return `N° ${String(p.buddyNumber).padStart(4, '0')}`;
}

export function daysTogether(p: CompanionProfile, now: number): number {
  const days = Math.round((startOfDay(now) - startOfDay(p.adoptedAt)) / 86_400_000);
  return Math.max(1, days + 1);
}

export interface BuddySnapshot {
  buddyNumber: string;
  name: string;
  status: string;
  daysTogether: number;
  tasksFed: number;
  focusedSeconds: number;
  meetingsSurvived: number;
}

export function buddySnapshot(
  p: CompanionProfile, mood: CompanionMood, tasks: TaskItem[], sessions: FocusSessionRecord[], meetings: MeetingAttendanceRecord[], now: number, fed: Record<string, number> = {},
): BuddySnapshot {
  const deleted = fedTimes(tasks, fed);
  const completed = tasks.filter((t) => t.isCompleted);
  const focused = sessions.filter((s) => s.sessionType === 'focus').reduce((a, s) => a + s.actualFocusSeconds, 0);
  const todayDone = completed.some((t) => t.completedAt && isSameDay(t.completedAt, now)) || deleted.some((at) => isSameDay(at, now));
  const status =
    mood === 'focusing' ? 'FOCUSING'
      : mood === 'resting' || mood === 'timedBreak' ? 'RESTING'
        : mood === 'meeting' ? 'ON A CALL'
          : mood === 'hungry' ? 'HUNGRY'
            : mood === 'fed' ? 'FED'
              : todayDone ? 'FED' : 'HUNGRY';
  return {
    buddyNumber: buddyNumberLabel(p),
    name: p.name,
    status,
    daysTogether: daysTogether(p, now),
    tasksFed: completed.length + deleted.length,
    focusedSeconds: focused,
    meetingsSurvived: meetings.filter((m) => m.countedTowardSurvived).length,
  };
}

export function achievement(s: BuddySnapshot): { title: string; detail: string } {
  if (s.focusedSeconds >= 36_000) return { title: 'Deep Focus Master', detail: '10+ hours of focus together' };
  if (s.tasksFed >= 25) return { title: 'Task Devourer', detail: `${s.tasksFed} tasks fed` };
  if (s.meetingsSurvived >= 5) return { title: 'Meeting Survivor', detail: `${s.meetingsSurvived} meetings survived` };
  if (s.tasksFed >= 1) return { title: 'First Bite', detail: `Fed ${s.tasksFed} task${s.tasksFed === 1 ? '' : 's'} so far` };
  return { title: 'Freshly Hatched', detail: 'Feed me your first task' };
}

/** Marks a meeting survived once per event (port of BuddyPassService.recordMeetingSurvived). */
export function recordMeetingSurvived(records: MeetingAttendanceRecord[], key: string, now: number, id: () => string): MeetingAttendanceRecord[] {
  const existing = records.find((r) => r.eventDedupeKey === key);
  if (existing) {
    if (existing.countedTowardSurvived) return records;
    return records.map((r) => (r === existing ? { ...r, endedAt: now, countedTowardSurvived: true } : r));
  }
  return [...records, { id: id(), eventDedupeKey: key, joinedAt: now, endedAt: now, countedTowardSurvived: true }];
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
