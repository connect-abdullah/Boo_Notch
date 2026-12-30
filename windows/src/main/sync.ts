import net from 'node:net';
import os from 'node:os';
import type { ICSSlot, ReminderItem, SyncData, SyncView } from '../shared/types';
import { emptySync } from '../core/store';
import { normalizeFeedURL } from '../core/ics';
import { keepFed } from '../core/tasks';
import {
  frame, FrameReader, isFinished, mergeDeleted, mergeNotes, mergeSessions, mergeTasks, newKeyPair, parseCode, pickFeed, rawPublic, readState, Sealer,
  sessionKeys, SYNC_PORT, SYNC_VERSION, toWireSession, toWireTask, type WireFeed, type WireReminder, type WireState,
} from '../core/sync';
import { SLOTS, type CalendarService } from './calendar';
import type { DataStore, SecretStore } from './persistence';
import type { UsageService } from './usage';

const KEY = 'sync.key';
const SIGN_INS = 'sync.signIns';
const RETRY_MS = 15_000, PING_MS = 25_000, CONNECT_MS = 4_000, REPLY_MS = 20_000;

/** What the Mac says about itself; the PC tries these addresses, then the name, the next time it connects. */
interface MacInfo { name: string; host: string; addresses: string[] }
type Message = Record<string, unknown> & { t: string };

/** A message the user should read, as opposed to "the Mac isn't there right now". */
class SyncError extends Error {}

/**
 * Keeps this PC and a paired Mac the same over the local network (see core/sync.ts for the rules). The PC connects,
 * sends its state, and stores the merged state the Mac answers with. Either side changing starts another round.
 */
export class SyncService {
  view: SyncView = { state: 'off', macName: null, lastSync: null, error: null };
  private link: Link | null = null;
  private connecting = false;
  private retry: NodeJS.Timeout | null = null;
  private debounce: NodeJS.Timeout | null = null;
  private round: Promise<void> | null = null;
  private again = false;
  /** This PC's state after the last round: a new round starts only when it differs. */
  private agreed = '';

  constructor(
    private store: DataStore, private secrets: SecretStore, private calendar: CalendarService, private usage: UsageService,
    /** False while a Microsoft account holds this PC's reminders instead of BOO. */
    private ownReminders: () => boolean, private onChange: () => void, private port = SYNC_PORT,
  ) {}

  private get data(): SyncData { return this.store.data.sync; }
  get paired(): boolean { return !!this.data.mac; }
  get reminders(): ReminderItem[] { return this.data.reminders; }

  start() {
    this.usage.shared = JSON.parse(this.secrets.get(SIGN_INS) ?? '{}');
    this.show(this.paired ? 'searching' : 'off');
    if (this.paired) void this.connect();
  }

  private show(state: SyncView['state'], error: string | null = null) {
    this.view = { state, macName: this.data.mac?.name ?? null, lastSync: this.data.lastSync, error };
    this.onChange();
  }

  // ---------- pairing ----------

  async pair(code: string): Promise<{ ok: boolean; error?: string }> {
    const c = parseCode(code);
    if (!c) return { ok: false, error: 'That code isn’t complete. It has 16 letters and numbers.' };
    if (this.paired) return { ok: false, error: 'This PC is already paired. Remove the Mac first.' };
    let link: Link | null = null;
    try {
      link = await Link.open(c.host, this.port, 'pair', c.secret);
      // The Mac hangs up when it can't read this first message, which means the secret part is wrong.
      const m = await link.ask({ t: 'hi', name: os.hostname() }, 'paired').catch(() => { throw new SyncError('That code doesn’t match the one on your Mac.'); });
      const key = Buffer.from(String(m.key), 'base64');
      if (key.length !== 32 || typeof m.id !== 'string') throw new SyncError('The Mac’s answer didn’t make sense. Try again.');
      await this.secrets.set(KEY, m.key as string);
      this.store.data.sync = { ...emptySync(), mac: { id: m.id, ...macInfo(m.mac) } };
      this.store.save();
      this.adopt(link);
      return { ok: true };
    } catch (e) {
      link?.close();
      return { ok: false, error: e instanceof SyncError ? e.message : 'Couldn’t reach your Mac. Check that both are on the same Wi-Fi, BOO is open on the Mac, and the code is still showing there.' };
    }
  }

  /** Forgets the Mac, its reminders and the sign-ins it shared. Tasks, notes and calendar links stay on both. */
  async unpair() {
    this.link?.send({ t: 'bye' });
    await this.forgetMac(null);
  }

  private async forgetMac(error: string | null) {
    if (this.retry) clearTimeout(this.retry);
    this.drop();
    for (const id of this.data.autoMeters) this.usage.disconnect(id);
    this.usage.shared = {};
    this.store.data.sync = emptySync();
    this.store.save();
    await this.secrets.set(KEY, null).catch(() => {});
    await this.secrets.set(SIGN_INS, null).catch(() => {});
    this.show('off', error);
  }

  // ---------- connection ----------

  /** Tries now instead of waiting: after the PC wakes, or when "Sync now" is pressed. */
  retryNow() {
    if (this.link) void this.sync();
    else if (this.paired) void this.connect();
  }

  private async connect() {
    if (this.link || this.connecting || !this.data.mac) return;
    this.connecting = true;
    if (this.retry) clearTimeout(this.retry);
    const mac = this.data.mac, key = Buffer.from(this.secrets.get(KEY) ?? '', 'base64');
    let error: string | null = null;
    try {
      if (key.length !== 32) throw new SyncError('The pairing on this PC is damaged. Remove the Mac and pair again.');
      for (const host of new Set([...mac.addresses, mac.host])) {
        let link: Link | null = null;
        try {
          link = await Link.open(host, this.port, mac.id, key);
          const m = await link.ask({ t: 'hi', name: os.hostname() }, 'ok');
          if (this.data.mac !== mac) { link.close(); return; } // removed meanwhile
          const info = macInfo(m.mac);
          this.data.mac = { id: mac.id, ...info, addresses: [...new Set([host, ...info.addresses])].filter((h) => h !== info.host) };
          this.adopt(link);
          return;
        } catch (e) {
          link?.close();
          if (e instanceof SyncError) error = e.message;
        }
      }
    } catch (e) {
      error = (e as Error).message;
    } finally {
      this.connecting = false;
    }
    if (!this.paired) return;
    this.show('searching', error);
    this.retry = setTimeout(() => void this.connect(), RETRY_MS);
  }

  private adopt(link: Link) {
    this.link = link;
    link.onMessage = (m) => {
      if (m.t === 'changed') void this.sync();
      else if (m.t === 'bye') void this.forgetMac('This PC was removed on the Mac.');
    };
    link.onClose = () => {
      if (this.link !== link) return;
      this.drop();
      this.show('searching');
      this.retry = setTimeout(() => void this.connect(), 5_000);
    };
    void this.sync();
  }

  private drop() {
    const l = this.link;
    this.link = null;
    this.agreed = '';
    l?.close();
  }

  stop() { if (this.retry) clearTimeout(this.retry); this.drop(); }

  // ---------- a round ----------

  /** Something was saved on this PC. */
  touch() {
    if (!this.link || this.debounce) return;
    this.debounce = setTimeout(async () => {
      this.debounce = null;
      if (this.link && JSON.stringify(await this.collect()) !== this.agreed) void this.sync();
    }, 800);
  }

  sync(): Promise<void> {
    if (this.round) { this.again = true; return this.round; }
    this.round = this.run().finally(() => {
      this.round = null;
      if (this.again) { this.again = false; void this.sync(); }
    });
    return this.round;
  }

  private async run() {
    const link = this.link;
    if (!link) return;
    try {
      const sent = await this.collect();
      const reply = await link.ask({ t: 'sync', state: { ...sent, notes: sent.notes.map((n) => ({ ...n, base: this.data.noteBase[n.dayKey] })) } }, 'state');
      if (this.link !== link) return;
      await this.apply(readState(reply.state), sent);
      this.data.lastSync = Date.now();
      this.agreed = JSON.stringify(await this.collect());
      this.store.save();
      this.show('connected');
    } catch (e) {
      console.warn('BOO: sync round failed', (e as Error).message);
      link.close();
    }
  }

  private feed(slot: ICSSlot): WireFeed { return { url: this.calendar.feedURL(slot), at: this.data.feedStamps[slot] ?? 0 }; }

  async collect(): Promise<WireState> {
    const d = this.store.data;
    return {
      tasks: d.tasks.map(toWireTask),
      deleted: this.data.deleted,
      fed: d.fed,
      notes: d.notes,
      sessions: d.sessions.filter(isFinished).map(toWireSession),
      feeds: Object.fromEntries(SLOTS.map((s) => [s, this.feed(s)])),
      signIns: await this.usage.ownSignIns(),
      newReminders: this.ownReminders() ? d.reminders.filter((r) => !r.isCompleted).map(({ id, title, dueAt }) => ({ id, title, dueAt })) : [],
      doneReminders: this.data.doneReminders,
    };
  }

  private async apply(s: WireState, sent: WireState) {
    const d = this.store.data, sync = this.data;
    sync.deleted = mergeDeleted(sync.deleted, s.deleted);
    const tasks = mergeTasks(d.tasks, s.tasks, sync.deleted), left = new Set(tasks.map((t) => t.id));
    d.fed = mergeDeleted(keepFed(d.fed, d.tasks.filter((t) => !left.has(t.id))), s.fed ?? {});
    d.tasks = tasks;
    d.notes = mergeNotes(d.notes, s.notes, Object.fromEntries(sent.notes.map((n) => [n.dayKey, n.content])));
    sync.noteBase = Object.fromEntries(s.notes.map((n) => [n.dayKey, n.content]));
    d.sessions = mergeSessions(d.sessions, s.sessions);
    this.applyReminders(s, sent);

    let feedsChanged = false;
    for (const slot of SLOTS) {
      const mine = this.feed(slot), win = pickFeed(mine, s.feeds[slot]);
      if (win === mine) continue;
      const url = win.url ? normalizeFeedURL(win.url) : null;
      if (win.url && !url) continue;
      if (url !== mine.url) { await this.calendar.adoptFeed(slot, url); feedsChanged = true; }
      sync.feedStamps[slot] = win.at;
    }
    if (feedsChanged) void this.calendar.refresh(true);

    const { signIns, added, removed } = await this.usage.adoptSignIns(s.signIns);
    if (JSON.stringify(signIns) !== this.secrets.get(SIGN_INS)) await this.secrets.set(SIGN_INS, JSON.stringify(signIns));
    sync.autoMeters = [...sync.autoMeters.filter((id) => !removed.includes(id)), ...added];
  }

  /** Apple Reminders is the master list; this PC keeps a copy, plus the ticks the Mac hasn't confirmed yet. */
  private applyReminders(s: WireState, sent: WireState) {
    const d = this.store.data, sync = this.data, now = Date.now();
    for (const r of d.reminders) if (s.added?.[r.id] && r.isCompleted) sync.doneReminders[s.added[r.id]] = true; // ticked while on its way
    d.reminders = d.reminders.filter((r) => !s.added?.[r.id]);
    for (const [id, done] of Object.entries(sent.doneReminders ?? {})) if (sync.doneReminders[id] === done) delete sync.doneReminders[id];
    const before = new Map(sync.reminders.map((r) => [r.id, r]));
    sync.reminders = (s.reminders ?? []).map((r) => toItem(r, before.get(r.id), sync.doneReminders[r.id], now));
  }

  // ---------- changes made on this PC ----------

  tasksDeleted(ids: string[]) {
    if (!this.paired) return;
    for (const id of ids) this.data.deleted[id] = Date.now();
  }

  feedChanged(slot: ICSSlot) {
    if (!this.paired) return;
    this.data.feedStamps[slot] = Date.now();
    this.store.save();
  }

  setReminderDone(id: string, done: boolean) {
    this.data.doneReminders = { ...this.data.doneReminders, [id]: done };
    this.data.reminders = this.data.reminders.map((r) => (r.id === id ? { ...r, isCompleted: done, completedAt: done ? Date.now() : null } : r));
    this.store.save();
    this.onChange();
  }

  markNotified(ids: Set<string>) {
    this.data.reminders = this.data.reminders.map((r) => (ids.has(r.id) ? { ...r, notified: true } : r));
    this.store.save();
  }
}

function toItem(r: WireReminder, old: ReminderItem | undefined, pending: boolean | undefined, now: number): ReminderItem {
  const isCompleted = pending ?? r.isCompleted;
  const same = old && old.dueAt === r.dueAt;
  return {
    id: r.id, listID: 'apple', title: r.title, isCompleted, dueAt: r.dueAt, allDay: r.dueAt != null && !r.hasTime, source: 'apple',
    // Announced once, at its time. One that was already overdue when it arrived, or has no time, is not announced.
    notified: !r.hasTime || (same ? old.notified : r.dueAt == null || r.dueAt <= now),
    completedAt: isCompleted ? (old?.completedAt ?? now) : null,
  };
}

function macInfo(raw: unknown): MacInfo {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 253) : '');
  return {
    name: str(m.name) || 'Mac', host: str(m.host),
    addresses: Array.isArray(m.addresses) ? m.addresses.filter((a): a is string => typeof a === 'string' && net.isIP(a) > 0).slice(0, 8) : [],
  };
}

/** One authenticated, encrypted connection to the Mac. */
export class Link {
  onMessage: (m: Message) => void = () => {};
  onClose: () => void = () => {};
  private waiting: { t: string; resolve: (m: Message) => void; reject: (e: Error) => void } | null = null;
  private ping: NodeJS.Timeout;
  private silent = 0;
  private closed = false;

  private constructor(private socket: net.Socket, private out: Sealer, private incoming: Sealer, private reader: FrameReader) {
    socket.on('data', (d) => this.receive(d));
    socket.on('close', () => this.ended());
    // A Mac that went to sleep doesn't say goodbye: two unanswered pings end the connection.
    this.ping = setInterval(() => { if (++this.silent > 2) this.close(); else this.send({ t: 'ping' }); }, PING_MS);
  }

  /** Connects and agrees on keys. `key` is the pairing secret for 'pair', and the shared key afterwards. */
  static open(host: string, port: number, id: string, key: Buffer): Promise<Link> {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host, port });
      const reader = new FrameReader();
      const pair = newKeyPair();
      const hello = Buffer.from(JSON.stringify({ v: SYNC_VERSION, id, pk: rawPublic(pair.publicKey).toString('base64') }));
      const fail = (e: Error) => { clearTimeout(timer); socket.destroy(); reject(e); };
      const timer = setTimeout(() => fail(new Error('timed out')), CONNECT_MS);
      socket.setNoDelay(true);
      socket.setKeepAlive(true, 30_000);
      socket.once('connect', () => socket.write(frame(hello)));
      socket.on('error', fail); // stays for the life of the socket: an 'error' without a listener would end BOO
      socket.once('close', () => fail(new Error('closed')));
      const greeting = (d: Buffer) => {
        try {
          const [reply] = reader.push(d);
          if (!reply) return; // the rest is still on its way
          socket.off('data', greeting);
          const m = JSON.parse(reply.toString('utf8')) as { pk?: string; error?: string };
          if (m.error === 'unknown') throw new SyncError(id === 'pair' ? 'That code has expired. Show a new one on the Mac.' : 'Your Mac no longer knows this PC. Remove it here and pair again.');
          if (m.error) throw new SyncError('The two versions of BOO don’t match. Update BOO on both.');
          const pk = Buffer.from(String(m.pk), 'base64');
          if (pk.length !== 32) throw new Error('bad greeting');
          const keys = sessionKeys(pair.privateKey, pk, key, hello, reply);
          clearTimeout(timer);
          resolve(new Link(socket, new Sealer(keys.pcToMac), new Sealer(keys.macToPC), reader));
        } catch (e) {
          fail(e as Error);
        }
      };
      socket.on('data', greeting);
    });
  }

  send(m: Message) { if (!this.closed) this.socket.write(frame(this.out.seal(Buffer.from(JSON.stringify(m))))); }

  /** Sends a message and waits for the answer named `t`. One question at a time. */
  ask(m: Message, t: string): Promise<Message> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.close(); }, REPLY_MS);
      this.waiting = { t, resolve: (r) => { clearTimeout(timer); resolve(r); }, reject: (e) => { clearTimeout(timer); reject(e); } };
      if (this.closed) this.waiting.reject(new Error('the connection ended')); else this.send(m);
    });
  }

  private receive(d: Buffer) {
    try {
      for (const f of this.reader.push(d)) {
        const m = JSON.parse(this.incoming.open(f).toString('utf8')) as Message;
        this.silent = 0;
        if (this.waiting?.t === m.t) { const w = this.waiting; this.waiting = null; w.resolve(m); } else this.onMessage(m);
      }
    } catch (e) {
      console.warn('BOO: sync connection dropped', (e as Error).message);
      this.close();
    }
  }

  private ended() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.ping);
    const w = this.waiting;
    this.waiting = null;
    w?.reject(new Error('the connection ended'));
    this.onClose();
  }

  close() { this.socket.destroySoon(); this.ended(); } // destroySoon sends what is still queued first
}
