import type { TaskItem } from '../shared/types';
import { uuid } from './store';

/** Port of TaskService: pure functions over the task array, each returning a new array. */

export function isValidHTTPURL(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname;
  } catch {
    return false;
  }
}

export function domainLabel(t: TaskItem): string | null {
  if (!t.urlString || !isValidHTTPURL(t.urlString)) return null;
  return new URL(t.urlString).hostname;
}

export const openTasks = (tasks: TaskItem[]) => tasks.filter((t) => !t.isCompleted);
export const activeTask = (tasks: TaskItem[]) => tasks.find((t) => t.isActiveFocus && !t.isCompleted) ?? null;

/** Completed tasks keep their original position (struck through), unless hidden in Settings.
 *  `lingering` ones were just completed and stay a moment longer before they hide. */
export function listedTasks(tasks: TaskItem[], showCompleted: boolean, lingering?: ReadonlySet<string>): TaskItem[] {
  return tasks
    .filter((t) => showCompleted || !t.isCompleted || lingering?.has(t.id))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
}

export function addTask(tasks: TaskItem[], title: string, now: number, urlString?: string | null): TaskItem[] {
  const trimmed = title.trim();
  if (!trimmed) return tasks;
  const url = urlString?.trim() || null;
  if (url && !isValidHTTPURL(url)) return tasks;
  const open = openTasks(tasks);
  const order = (open.length ? Math.min(...open.map((t) => t.sortOrder)) : 1) - 1;
  const item: TaskItem = {
    id: uuid(),
    title: trimmed,
    notes: null,
    urlString: url,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    dueAt: null,
    isCompleted: false,
    sortOrder: order,
    totalFocusSeconds: 0,
    source: 'local',
    isActiveFocus: false,
  };
  return [...tasks, item];
}

function patch(tasks: TaskItem[], id: string, now: number, f: (t: TaskItem) => Partial<TaskItem> | null): TaskItem[] {
  return tasks.map((t) => {
    if (t.id !== id) return t;
    const p = f(t);
    return p ? { ...t, ...p, updatedAt: now } : t;
  });
}

export function updateTitle(tasks: TaskItem[], id: string, title: string, now: number) {
  const trimmed = title.trim();
  return trimmed ? patch(tasks, id, now, () => ({ title: trimmed })) : tasks;
}

export function setURL(tasks: TaskItem[], id: string, url: string | null, now: number) {
  const v = url?.trim() || null;
  if (v && !isValidHTTPURL(v)) return tasks;
  return patch(tasks, id, now, () => ({ urlString: v }));
}

export function complete(tasks: TaskItem[], id: string, now: number) {
  return patch(tasks, id, now, () => ({ isCompleted: true, completedAt: now, isActiveFocus: false }));
}

export function reopen(tasks: TaskItem[], id: string, now: number) {
  return patch(tasks, id, now, () => ({ isCompleted: false, completedAt: null }));
}

export function remove(tasks: TaskItem[], id: string) {
  return tasks.filter((t) => t.id !== id);
}

/** Not an edit: `updatedAt` decides which computer's text wins in a sync, and this belongs to one computer. */
export function setActiveFocus(tasks: TaskItem[], id: string) {
  return tasks.map((t) =>
    t.id === id ? { ...t, isActiveFocus: true } : t.isActiveFocus ? { ...t, isActiveFocus: false } : t,
  );
}

export function clearActiveFocus(tasks: TaskItem[]) {
  return tasks.map((t) => (t.isActiveFocus ? { ...t, isActiveFocus: false } : t));
}

export function addFocusSeconds(tasks: TaskItem[], id: string, seconds: number) {
  return tasks.map((t) => (t.id === id ? { ...t, totalFocusSeconds: t.totalFocusSeconds + Math.max(0, seconds) } : t));
}

/** Moves a task to `toIndex` within the listed order and renumbers everyone. */
export function move(tasks: TaskItem[], id: string, toIndex: number, showCompleted: boolean, now: number): TaskItem[] {
  const visible = listedTasks(tasks, showCompleted);
  const from = visible.findIndex((t) => t.id === id);
  if (from < 0) return tasks;
  const items = [...visible];
  const [moved] = items.splice(from, 1);
  items.splice(Math.max(0, Math.min(items.length, toIndex)), 0, moved);
  const order = new Map(items.map((t, i) => [t.id, i]));
  return tasks.map((t) => (order.has(t.id) && order.get(t.id) !== t.sortOrder ? { ...t, sortOrder: order.get(t.id)!, updatedAt: now } : t));
}

export function clearCompleted(tasks: TaskItem[]) {
  return tasks.filter((t) => !t.isCompleted);
}

/** Call with tasks about to be deleted: the completed ones still count as fed. */
export function keepFed(fed: Record<string, number>, gone: TaskItem[]): Record<string, number> {
  return { ...fed, ...Object.fromEntries(gone.filter((t) => t.isCompleted).map((t) => [t.id, t.completedAt ?? t.updatedAt])) };
}

/** When each deleted task was completed, without any that came back in a sync (edited on one computer after it was deleted on the other). */
export function fedTimes(tasks: TaskItem[], fed: Record<string, number>): number[] {
  const listed = new Set(tasks.map((t) => t.id));
  return Object.entries(fed).filter(([id]) => !listed.has(id)).map(([, at]) => at);
}
