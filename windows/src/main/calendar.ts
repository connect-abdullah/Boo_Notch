import type { CalendarEvent, CalendarFeedView, ICSSlot } from '../shared/types';
import { normalizeFeedURL, parseICS } from '../core/ics';
import { deduplicate } from '../core/meeting';
import type { SecretStore } from './persistence';

export const SLOTS: ICSSlot[] = ['google', 'outlook', 'apple', 'other'];

/**
 * iCal feeds for Google, Outlook, iCloud or anything else that publishes a link
 * (port of ICalendarFeedProvider + CalendarSyncService). Read-only: BOO never creates or edits events.
 */
export class CalendarService {
  events: CalendarEvent[] = [];
  syncing = false;
  lastSync: number | null = null;
  private errors: Partial<Record<ICSSlot, string>> = {};
  /** An unchanged feed isn't parsed again for 15 minutes (the two-week window moves on, so not never). */
  private parsed: Partial<Record<ICSSlot, { text: string; at: number; events: CalendarEvent[] }>> = {};

  constructor(private secrets: SecretStore, cached: CalendarEvent[], private onChange: () => void) {
    this.events = cached;
  }

  private key(slot: ICSSlot) { return `calendar.ics.feed.${slot}`; }

  feedURL(slot: ICSSlot): string | null { return this.secrets.get(this.key(slot)); }

  feeds(): CalendarFeedView[] {
    return SLOTS.map((slot) => {
      const url = this.feedURL(slot);
      let hint: string | null = null;
      if (url) {
        try { hint = new URL(url).hostname + '/…'; } catch { hint = 'link saved'; }
      }
      return { slot, configured: !!url, hint, lastError: this.errors[slot] ?? null };
    });
  }

  /** Validates by downloading the feed, so a bad link fails here, not silently later. */
  async setFeed(slot: ICSSlot, raw: string): Promise<{ ok: boolean; error?: string }> {
    const url = normalizeFeedURL(raw);
    if (!url) return { ok: false, error: 'That doesn’t look like a calendar link. Use an https:// or webcal:// address.' };
    try {
      await download(url);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    try {
      await this.secrets.set(this.key(slot), url);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    delete this.errors[slot];
    await this.refresh();
    return { ok: true };
  }

  /** A link that came from the paired Mac, which has already checked it. The caller refreshes. */
  async adoptFeed(slot: ICSSlot, url: string | null) {
    delete this.errors[slot];
    await this.secrets.set(this.key(slot), url);
  }

  async removeFeed(slot: ICSSlot) {
    delete this.errors[slot];
    try { await this.secrets.set(this.key(slot), null); } catch { /* the in-memory copy is already gone */ }
    await this.refresh();
  }

  /** `quiet` is the background refresh: the calendar updates, but Settings doesn't flash "Syncing…" every minute. */
  async refresh(quiet = false) {
    if (this.syncing) return;
    const configured = SLOTS.filter((s) => this.feedURL(s));
    this.syncing = true;
    if (!quiet) this.onChange();
    const from = Date.now() - 86_400_000;
    const to = Date.now() + 14 * 86_400_000; // about two weeks, like the Mac build
    const all: CalendarEvent[] = [];
    let anyOK = configured.length === 0;
    for (const slot of configured) {
      try {
        const text = await download(this.feedURL(slot)!);
        let p = this.parsed[slot];
        if (p?.text !== text || Date.now() - p.at > 15 * 60_000) {
          p = this.parsed[slot] = { text, at: Date.now(), events: parseICS(text, from, to, `ics-${slot}`, `ics-${slot}`) };
        }
        all.push(...p.events);
        delete this.errors[slot];
        anyOK = true;
      } catch (e) {
        this.errors[slot] = (e as Error).message;
      }
    }
    // Offline: keep the cached events rather than emptying the calendar.
    if (anyOK) {
      const fresh = deduplicate(all);
      if (JSON.stringify(fresh) !== JSON.stringify(this.events)) this.events = fresh;
    }
    this.syncing = false;
    this.lastSync = Date.now();
    this.onChange();
  }

  /** Forget everything; the caller wipes the secrets file itself. */
  clear() {
    this.events = [];
    this.errors = {};
    this.parsed = {};
  }
}

async function download(url: string): Promise<string> {
  let resp: Response;
  try {
    resp = await fetch(url, { headers: { Accept: 'text/calendar, */*' }, signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  } catch (e) {
    throw new Error(`Couldn’t reach the calendar: ${(e as Error).message}`);
  }
  if (!resp.ok) throw new Error(`The server answered ${resp.status}. Check the link is still published.`);
  const text = await resp.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('The link opened, but it isn’t an ICS calendar.');
  return text;
}
