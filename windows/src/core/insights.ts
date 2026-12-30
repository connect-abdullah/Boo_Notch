import type { FocusSessionRecord, TaskItem } from '../shared/types';
import { addDays, isSameDay, startOfDay } from './store';
import { fedTimes } from './tasks';

/** Port of InsightsView's calculations: last-7-days tasks and focus, streak and best hours. */
export interface Insights {
  days: number[]; // start-of-day timestamps, oldest first
  completed: number[];
  planned: number[];
  focusMinutes: number[];
  completedWeek: number;
  plannedWeek: number;
  completedPrevWeek: number;
  focusWeekMinutes: number;
  activeDays: number;
  streak: number;
  bestHour: number | null;
  headline: string;
}

export function computeInsights(tasks: TaskItem[], sessions: FocusSessionRecord[], now: number, fed: Record<string, number> = {}): Insights {
  const deleted = fedTimes(tasks, fed);
  const deletedOn = (d: number) => deleted.filter((at) => isSameDay(at, d)).length;
  const today = startOfDay(now);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const focus = sessions.filter((s) => s.sessionType === 'focus' && s.actualFocusSeconds > 0);
  const completedOn = (d: number) => tasks.filter((t) => t.completedAt != null && isSameDay(t.completedAt, d)).length + deletedOn(d);
  const plannedOn = (d: number) =>
    tasks.filter((t) => isSameDay(t.createdAt, d) || (t.dueAt != null && isSameDay(t.dueAt, d)) || (t.completedAt != null && isSameDay(t.completedAt, d))).length + deletedOn(d);
  const focusOn = (d: number) => Math.floor(focus.filter((s) => isSameDay(s.startedAt, d)).reduce((a, s) => a + s.actualFocusSeconds, 0) / 60);
  const active = (d: number) => completedOn(d) > 0 || focusOn(d) > 0;

  const completed = days.map(completedOn);
  const planned = days.map(plannedOn);
  const focusMinutes = days.map(focusOn);
  const completedWeek = completed.reduce((a, b) => a + b, 0);
  const plannedWeek = planned.reduce((a, b) => a + b, 0);
  let completedPrevWeek = 0;
  for (let i = 7; i < 14; i++) completedPrevWeek += completedOn(addDays(today, -i));
  const focusWeekMinutes = focusMinutes.reduce((a, b) => a + b, 0);

  let streak = 0;
  let d = active(today) ? today : addDays(today, -1);
  while (active(d) && streak < 3650) { streak++; d = addDays(d, -1); }

  const byHour = new Map<number, number>();
  for (const s of focus) {
    const h = new Date(s.startedAt).getHours();
    byHour.set(h, (byHour.get(h) ?? 0) + s.actualFocusSeconds);
  }
  let bestHour: number | null = null;
  let best = -1;
  for (const [h, v] of byHour) if (v > best) { best = v; bestHour = h; }

  const headline = completedWeek === 0 && focusWeekMinutes === 0 ? 'Fresh start'
    : completedWeek >= completedPrevWeek ? 'Momentum is building' : 'Room to bounce back';

  return {
    days, completed, planned, focusMinutes, completedWeek, plannedWeek, completedPrevWeek, focusWeekMinutes,
    activeDays: days.filter(active).length, streak, bestHour, headline,
  };
}

export function hourLabel(h: number): string {
  const suffix = h < 12 ? 'AM' : 'PM';
  const n = h % 12 === 0 ? 12 : h % 12;
  return `${n} ${suffix}`;
}
