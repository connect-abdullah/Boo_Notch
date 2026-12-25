import type { CalendarEvent, MeetingUIState } from '../shared/types';

export type MeetingService = 'zoom' | 'meet' | 'teams' | 'webex' | 'other';

export function meetingService(url: string): MeetingService {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return 'other'; }
  const is = (d: string) => host === d || host.endsWith('.' + d);
  if (is('zoom.us') || is('zoomgov.com')) return 'zoom';
  if (is('meet.google.com')) return 'meet';
  if (is('teams.microsoft.com') || is('teams.live.com')) return 'teams';
  if (is('webex.com')) return 'webex';
  return 'other';
}

export function joinLabel(url: string | null | undefined): string {
  if (!url) return 'Join';
  return ({ zoom: 'Join Zoom', meet: 'Join Meet', teams: 'Join Teams', webex: 'Join Webex', other: 'Join' } as const)[meetingService(url)];
}

/** The call link inside free text: a known provider wins over any other link. */
/** "30 min meeting between A and B", as Calendly names it, is "30 min meeting" where space is short. (Same rule as CalendarProvider.swift.) */
export const shortTitle = (title: string) => title.replace(/^(.*\b(?:meeting|call|chat|session|interview|min|mins|minutes?))\s+between\s.+$/i, '$1');

export function bestMeetingURL(text: string): string | null {
  // Descriptions can be HTML, where & is written &amp;, and a sentence can end right after the link.
  const plain = text.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  const urls = (plain.match(/https?:\/\/[^\s<>"]+/g) ?? []).map((u) => u.replace(/[).,;\]]+$/, '')).filter((u) => {
    try { new URL(u); return true; } catch { return false; }
  });
  return urls.find((u) => meetingService(u) !== 'other') ?? urls[0] ?? null;
}

/** Same title, start and end across two sources is one meeting (port of CalendarSyncService.deduplicate). The first copy stays, with the call link of whichever has one. */
export function deduplicate(events: CalendarEvent[]): CalendarEvent[] {
  const seen = new Map<string, number>();
  const result: CalendarEvent[] = [];
  for (const e of events) {
    const fuzzy = `${e.title.toLowerCase()}|${Math.floor(e.startAt / 1000)}|${Math.floor(e.endAt / 1000)}`;
    const at = seen.get(e.dedupeKey) ?? seen.get(fuzzy);
    if (at !== undefined) {
      if (!result[at].meetingURL && e.meetingURL) result[at] = { ...result[at], meetingURL: e.meetingURL };
      continue;
    }
    seen.set(e.dedupeKey, result.length);
    seen.set(fuzzy, result.length);
    result.push(e);
  }
  return result.sort((a, b) => a.startAt - b.startAt);
}

/** Next timed (non all-day) event that has not ended yet. */
export function nextEvent(events: CalendarEvent[], now: number): CalendarEvent | null {
  return events.filter((e) => !e.isAllDay && e.endAt > now).sort((a, b) => a.startAt - b.startAt)[0] ?? null;
}

/** Port of MeetingStateCoordinator.tick, minus side effects (the caller pauses focus etc.). */
export function computeMeetingState(
  events: CalendarEvent[], now: number, leadMinutes: number, joinedKey: string | null,
): { state: MeetingUIState; joinedEnded: boolean } {
  if (joinedKey) {
    const ev = events.find((e) => e.dedupeKey === joinedKey);
    if (ev && ev.endAt > now) return { state: { kind: 'onCall', event: ev }, joinedEnded: false };
    return { state: { kind: 'none' }, joinedEnded: true };
  }
  const next = nextEvent(events, now);
  if (!next) return { state: { kind: 'none' }, joinedEnded: false };
  const untilStart = next.startAt - now;
  if (untilStart <= 0 && next.endAt > now) return { state: { kind: 'starting', event: next }, joinedEnded: false };
  const lead = leadMinutes * 60_000;
  const minutes = untilStart <= lead ? Math.max(1, Math.floor(untilStart / 60_000)) : Math.floor(untilStart / 60_000);
  return { state: { kind: 'upcoming', event: next, minutes }, joinedEnded: false };
}

/** What the collapsed pill should show instead of the timer, if anything. */
export function collapsedPriorityMeeting(state: MeetingUIState, now: number, leadMinutes: number): CalendarEvent | null {
  switch (state.kind) {
    case 'upcoming': {
      const until = state.event.startAt - now;
      return until > 0 && until <= leadMinutes * 60_000 ? state.event : null;
    }
    case 'starting':
      return now - state.event.startAt < 600_000 ? state.event : null; // "NOW" only for the first 10 minutes
    case 'onCall':
      return state.event;
    default:
      return null;
  }
}

export function meetingCountdown(e: CalendarEvent, now: number): string {
  const secs = (e.startAt - now) / 1000;
  return secs <= 0 ? 'NOW' : `${Math.max(1, Math.ceil(secs / 60))}m`;
}
