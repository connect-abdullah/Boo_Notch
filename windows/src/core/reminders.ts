import type { ReminderItem } from '../shared/types';
import { addDays, isSameDay, startOfDay, uuid } from './store';

/**
 * BOO's own reminders, for when no Microsoft account is connected (the Mac build's Reminders card,
 * without EventKit). A reminder may carry a time, read straight from what was typed:
 * "stretch in 20m", "call mom at 5pm", "standup notes tomorrow 9:30", "pay rent tomorrow".
 */
export interface Parsed { title: string; dueAt: number | null }

const UNIT: Record<string, number> = { m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000, h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000 };

export function parseReminder(input: string, now: number): Parsed {
  let text = input.trim().replace(/\s+/g, ' ');
  let due: number | null = null;

  const rel = text.match(/\s*\bin (\d+(?:\.\d+)?)\s*(m|mins?|minutes?|h|hrs?|hours?)\b\s*$/i);
  if (rel) {
    due = now + parseFloat(rel[1]) * UNIT[rel[2].toLowerCase()];
    text = text.slice(0, rel.index).trim();
    return { title: text || input.trim(), dueAt: due };
  }

  let day: number | null = null;
  const dayWord = text.match(/\s*\b(today|tonight|tomorrow)\b/i);
  if (dayWord) {
    const w = dayWord[1].toLowerCase();
    day = w === 'tomorrow' ? addDays(startOfDay(now), 1) : startOfDay(now);
    text = (text.slice(0, dayWord.index) + text.slice(dayWord.index! + dayWord[0].length)).trim();
    if (w === 'tonight') due = day + 20 * 3_600_000;
  }

  const at = text.match(/\s*\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b\s*$/i);
  // A bare number is a time only after "at", or with am/pm or minutes, so "buy 2 apples" stays a title.
  if (at && (/^\s*at\b/i.test(at[0].trimStart()) || at[2] || at[3])) {
    let h = parseInt(at[1], 10);
    const m = at[2] ? parseInt(at[2], 10) : 0;
    const ap = at[3]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h < 24 && m < 60) {
      const base = day ?? startOfDay(now);
      due = base + h * 3_600_000 + m * 60_000;
      // "at 9" said at 10am, with no day given, means tomorrow's 9.
      if (day === null && due <= now) due = addDays(due, 1);
      text = text.slice(0, at.index).trim();
    }
  } else if (day !== null && due === null) {
    due = day + 9 * 3_600_000; // a day with no time: nine in the morning
  }
  return { title: text || input.trim(), dueAt: due };
}

export function addLocal(items: ReminderItem[], input: string, now: number, dueAt?: number | null): ReminderItem[] {
  const p = parseReminder(input, now);
  if (!p.title) return items;
  return [...items, { id: uuid(), listID: 'local', title: p.title, isCompleted: false, dueAt: dueAt ?? p.dueAt, source: 'local', notified: false, completedAt: null }];
}

export function setDone(items: ReminderItem[], id: string, done: boolean, now: number): ReminderItem[] {
  return items.map((r) => (r.id === id ? { ...r, isCompleted: done, completedAt: done ? now : null } : r));
}

/** Local and Apple reminders whose time has come and that have not been announced yet. */
export function dueNow(items: ReminderItem[], now: number): ReminderItem[] {
  return items.filter((r) => r.source !== 'microsoft' && !r.isCompleted && !r.notified && r.dueAt != null && r.dueAt <= now);
}

/** Completed reminders older than a day are dropped, like Reminders hiding completed items. */
export function prune(items: ReminderItem[], now: number): ReminderItem[] {
  return items.filter((r) => !r.isCompleted || (r.completedAt ?? now) > now - 86_400_000);
}

/** Past its time, or for one without a time, past its day. */
export const isLate = (r: ReminderItem, now: number) => r.dueAt != null && !r.isCompleted && r.dueAt < (r.allDay ? startOfDay(now) : now);

export const dueTodayOrOverdue = (r: ReminderItem, now: number) => r.dueAt != null && (r.dueAt <= now || isSameDay(r.dueAt, now));

export function dueLabel(dueAt: number | null, now: number, allDay = false): string | null {
  if (dueAt == null) return null;
  if (allDay && isSameDay(dueAt, now)) return 'today';
  if (allDay && isSameDay(dueAt, addDays(now, 1))) return 'tomorrow';
  const t = new Date(dueAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (dueAt < now) return isSameDay(dueAt, now) ? `${t} · overdue` : 'overdue';
  if (isSameDay(dueAt, now)) return t;
  if (isSameDay(dueAt, addDays(now, 1))) return `tomorrow ${t}`;
  return new Date(dueAt).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}
