import { shell } from 'electron';
import type { CalendarEvent, MicrosoftView, ReminderList, ReminderItem } from '../shared/types';
import { bestMeetingURL } from '../core/meeting';
import type { SecretStore } from './persistence';

/**
 * Microsoft account: the Windows counterpart of the Mac build's EventKit access.
 *  - Microsoft To Do stands in for Apple Reminders: the same lists the To Do app, Outlook and Teams show.
 *  - The Outlook / Microsoft 365 calendar stands in for Apple Calendar's accounts.
 * Sign-in is OAuth device code flow (the user signs in on microsoft.com, BOO never sees a password) for a
 * public client app registration, so there is no secret to ship. The refresh token is encrypted with DPAPI.
 *
 * The app registration's client ID comes from Settings or from BOO_MS_CLIENT_ID at build time
 * (see windows/README.md, "Microsoft account").
 */
const AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPES = 'offline_access User.Read Tasks.ReadWrite Calendars.Read';
const TOKEN_KEY = 'microsoft.refreshToken';
const ACCOUNT_KEY = 'microsoft.account';

export const BUILT_IN_CLIENT_ID = (process.env.BOO_MS_CLIENT_ID ?? '').trim();

export class MicrosoftService {
  lists: ReminderList[] = [];
  items: ReminderItem[] = [];
  events: CalendarEvent[] = [];
  pending: { code: string; url: string; expiresAt: number } | null = null;
  error: string | null = null;
  syncing = false;
  private access: { token: string; exp: number } | null = null;
  private polling = false;

  constructor(private secrets: SecretStore, private clientID: () => string, private enabledLists: () => string[], private onChange: () => void) {}

  get account(): string | null { return this.secrets.get(ACCOUNT_KEY); }
  get connected(): boolean { return !!this.secrets.get(TOKEN_KEY); }

  view(): MicrosoftView {
    return {
      configured: !!this.clientID(),
      connected: this.connected,
      account: this.account,
      pending: this.pending,
      error: this.error,
      syncing: this.syncing,
      lists: this.lists,
    };
  }

  /** Starts device code sign-in: shows a code, opens microsoft.com/devicelogin, and polls until it is used. */
  async signIn() {
    const id = this.clientID();
    if (!id) { this.error = 'Add the app’s Microsoft client ID first.'; this.onChange(); return; }
    this.error = null;
    let r: Response;
    try {
      r = await fetch(`${AUTHORITY}/devicecode`, { method: 'POST', body: new URLSearchParams({ client_id: id, scope: SCOPES }) });
    } catch (e) {
      this.error = `Couldn’t reach Microsoft: ${(e as Error).message}`; this.onChange(); return;
    }
    const j = (await r.json()) as Record<string, any>;
    if (!r.ok) { this.error = j.error_description?.split('\r\n')[0] ?? `Microsoft answered ${r.status}.`; this.onChange(); return; }
    this.pending = { code: j.user_code, url: j.verification_uri, expiresAt: Date.now() + j.expires_in * 1000 };
    this.onChange();
    void shell.openExternal(j.verification_uri);
    void this.poll(id, j.device_code, Math.max(2, j.interval ?? 5));
  }

  private async poll(id: string, deviceCode: string, interval: number) {
    if (this.polling) return;
    this.polling = true;
    try {
      while (this.pending && Date.now() < this.pending.expiresAt) {
        await new Promise((res) => setTimeout(res, interval * 1000));
        if (!this.pending) return;
        const r = await fetch(`${AUTHORITY}/token`, {
          method: 'POST',
          body: new URLSearchParams({ client_id: id, grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: deviceCode }),
        }).catch(() => null);
        if (!r) continue;
        const j = (await r.json()) as Record<string, any>;
        if (r.ok) { await this.adopt(j); this.pending = null; await this.refresh(); return; }
        if (j.error === 'authorization_pending') continue;
        if (j.error === 'slow_down') { interval += 5; continue; }
        this.error = j.error === 'expired_token' ? 'The sign-in code expired. Try again.' : (j.error_description?.split('\r\n')[0] ?? 'Sign-in failed.');
        this.pending = null;
        this.onChange();
        return;
      }
      if (this.pending) { this.pending = null; this.error = 'The sign-in code expired. Try again.'; this.onChange(); }
    } finally {
      this.polling = false;
    }
  }

  cancelSignIn() { this.pending = null; this.onChange(); }

  private async adopt(j: Record<string, any>) {
    this.access = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
    if (j.refresh_token) await this.secrets.set(TOKEN_KEY, j.refresh_token);
  }

  private async token(): Promise<string | null> {
    if (this.access && this.access.exp > Date.now()) return this.access.token;
    const refresh = this.secrets.get(TOKEN_KEY), id = this.clientID();
    if (!refresh || !id) return null;
    const r = await fetch(`${AUTHORITY}/token`, {
      method: 'POST',
      body: new URLSearchParams({ client_id: id, grant_type: 'refresh_token', refresh_token: refresh, scope: SCOPES }),
    }).catch(() => null);
    if (!r) return null; // offline: keep what we have
    const j = (await r.json()) as Record<string, any>;
    if (!r.ok) {
      if (j.error === 'invalid_grant') { await this.signOut(); this.error = 'Microsoft signed BOO out. Connect again.'; }
      return null;
    }
    await this.adopt(j);
    return this.access!.token;
  }

  private async graph<T>(path: string, init: RequestInit = {}): Promise<T> {
    const t = await this.token();
    if (!t) throw new Error('not signed in');
    const r = await fetch(path.startsWith('http') ? path : GRAPH + path, {
      ...init,
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', Prefer: 'outlook.timezone="UTC"', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`Microsoft Graph answered ${r.status}`);
    return (r.status === 204 ? null : await r.json()) as T;
  }

  async refresh() {
    if (!this.connected || this.syncing) return;
    this.syncing = true;
    this.onChange();
    try {
      if (!this.account) {
        const me = await this.graph<{ userPrincipalName?: string; mail?: string }>('/me?$select=userPrincipalName,mail');
        await this.secrets.set(ACCOUNT_KEY, me.mail || me.userPrincipalName || 'Microsoft account');
      }
      const lists = await this.graph<{ value: { id: string; displayName: string; wellknownListName?: string }[] }>('/me/todo/lists');
      this.lists = lists.value.map((l) => ({ id: l.id, title: l.displayName, isDefault: l.wellknownListName === 'defaultList' }));
      const enabled = this.enabledLists();
      const want = this.lists.filter((l) => (enabled.length ? enabled.includes(l.id) : l.isDefault));
      const items: ReminderItem[] = [];
      for (const l of want) {
        const res = await this.graph<{ value: any[] }>(`/me/todo/lists/${encodeURIComponent(l.id)}/tasks?$filter=status ne 'completed'&$top=50`);
        for (const t of res.value) {
          items.push({
            id: t.id, listID: l.id, title: t.title ?? 'Untitled', isCompleted: t.status === 'completed',
            dueAt: t.dueDateTime ? Date.parse(t.dueDateTime.dateTime + (t.dueDateTime.timeZone === 'UTC' ? 'Z' : '')) : null,
            source: 'microsoft',
          });
        }
      }
      this.items = items.sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
      const from = new Date(Date.now() - 86_400_000).toISOString(), to = new Date(Date.now() + 14 * 86_400_000).toISOString();
      const cal = await this.graph<{ value: any[] }>(`/me/calendarView?startDateTime=${from}&endDateTime=${to}&$top=200&$select=id,subject,start,end,isAllDay,isCancelled,onlineMeeting,onlineMeetingUrl,location,bodyPreview,webLink`);
      this.events = cal.value.filter((e) => !e.isCancelled).map((e) => {
        const start = Date.parse(e.start.dateTime + 'Z'), end = Date.parse(e.end.dateTime + 'Z');
        const url = e.onlineMeeting?.joinUrl ?? e.onlineMeetingUrl ?? bestMeetingURL(`${e.location?.displayName ?? ''} ${e.bodyPreview ?? ''}`);
        return {
          dedupeKey: `ms:${e.id}:${Math.floor(start / 1000)}`, eventID: e.id, calendarID: 'microsoft', source: 'microsoft',
          title: e.subject || 'Busy', startAt: start, endAt: end, isAllDay: !!e.isAllDay, meetingURL: url, location: e.location?.displayName ?? null,
        };
      });
      this.error = null;
    } catch (e) {
      if ((e as Error).message !== 'not signed in') this.error = (e as Error).message;
    } finally {
      this.syncing = false;
      this.onChange();
    }
  }

  async complete(item: ReminderItem, done: boolean) {
    const it = this.items.find((x) => x.id === item.id);
    if (it) it.isCompleted = done;
    this.onChange();
    try {
      await this.graph(`/me/todo/lists/${encodeURIComponent(item.listID)}/tasks/${encodeURIComponent(item.id)}`, {
        method: 'PATCH', body: JSON.stringify({ status: done ? 'completed' : 'notStarted' }),
      });
    } catch (e) {
      if (it) it.isCompleted = !done;
      this.error = (e as Error).message;
      this.onChange();
    }
  }

  async add(title: string) {
    const list = this.lists.find((l) => (this.enabledLists().length ? this.enabledLists().includes(l.id) : l.isDefault)) ?? this.lists[0];
    if (!list || !title.trim()) return;
    try {
      await this.graph(`/me/todo/lists/${encodeURIComponent(list.id)}/tasks`, { method: 'POST', body: JSON.stringify({ title: title.trim() }) });
      await this.refresh();
    } catch (e) {
      this.error = (e as Error).message;
      this.onChange();
    }
  }

  /** Forgets the sign-in on this PC; the Microsoft account itself is untouched. */
  async signOut() {
    this.access = null;
    this.pending = null;
    this.lists = []; this.items = []; this.events = [];
    await this.secrets.set(TOKEN_KEY, null).catch(() => {});
    await this.secrets.set(ACCOUNT_KEY, null).catch(() => {});
    this.onChange();
  }
}
