import crypto from 'node:crypto';
import type { DailyNote, FocusSessionRecord, ICSSlot, TaskItem, UsageProviderID } from '../shared/types';

/**
 * Sync with BOO on a Mac over the local network: what is sent, how two copies merge, and the encrypted channel.
 * The Mac side is BOO/Features/Sync/SyncWire.swift; both files must agree, and test/sync-vector.json holds them to it.
 *
 * The PC always connects to the Mac, so Windows never has to open a port. The pairing code carries the Mac's address
 * and a one-time secret; after that both keep a random 32-byte key. Every connection adds a fresh X25519 exchange, so
 * a recorded session can't be opened later, even by someone who learns the key.
 */
export const SYNC_PORT = 47_816;
export const SYNC_VERSION = 1;
export const MAX_FRAME = 32 * 1024 * 1024;

// ---------- pairing code: 4 address bytes + 6 secret bytes, in base32 without I, L, O and U ----------

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The Mac's address and the secret in a typed code, or null when it isn't one. */
export function parseCode(text: string): { host: string; secret: Buffer } | null {
  const s = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== 16) return null;
  let n = 0n;
  for (const c of s) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) return null;
    n = n * 32n + BigInt(v);
  }
  const b = Buffer.from(n.toString(16).padStart(20, '0'), 'hex');
  return { host: [...b.subarray(0, 4)].join('.'), secret: b.subarray(4) };
}

// ---------- the encrypted channel ----------

const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex');
export const newKeyPair = () => crypto.generateKeyPairSync('x25519');
export const rawPublic = (k: crypto.KeyObject): Buffer => k.export({ type: 'spki', format: 'der' }).subarray(-32);

/** Keys for the two directions, bound to both greetings, so neither side can be fed another session's traffic. */
export function sessionKeys(mine: crypto.KeyObject, theirPublic: Buffer, shared: Buffer, pcHello: Buffer, macHello: Buffer) {
  const theirs = crypto.createPublicKey({ key: Buffer.concat([X25519_SPKI, theirPublic]), format: 'der', type: 'spki' });
  const secret = Buffer.concat([crypto.diffieHellman({ privateKey: mine, publicKey: theirs }), shared]);
  const salt = crypto.createHash('sha256').update(pcHello).update(macHello).digest();
  const okm = Buffer.from(crypto.hkdfSync('sha256', secret, salt, 'boo-sync-1', 64));
  return { pcToMac: okm.subarray(0, 32), macToPC: okm.subarray(32) };
}

/** AES-256-GCM with a counter nonce: a frame that is changed, repeated, dropped or reordered fails to open. */
export class Sealer {
  private n = 0n;
  constructor(private key: Buffer) {}
  private nonce(): Buffer {
    const b = Buffer.alloc(12);
    b.writeBigUInt64BE(this.n++, 4);
    return b;
  }
  seal(plain: Buffer): Buffer {
    const c = crypto.createCipheriv('aes-256-gcm', this.key, this.nonce());
    return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  }
  /** Throws when the frame isn't the next genuine one. */
  open(sealed: Buffer): Buffer {
    if (sealed.length < 16) throw new Error('short frame');
    const d = crypto.createDecipheriv('aes-256-gcm', this.key, this.nonce(), { authTagLength: 16 });
    d.setAuthTag(sealed.subarray(-16));
    return Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
  }
}

/** Length-prefixed frames out of a TCP stream. */
export class FrameReader {
  private buf = Buffer.alloc(0);
  constructor(private max = MAX_FRAME) {}
  push(chunk: Buffer): Buffer[] {
    this.buf = Buffer.concat([this.buf, chunk]);
    const out: Buffer[] = [];
    while (this.buf.length >= 4) {
      const n = this.buf.readUInt32BE(0);
      if (n > this.max) throw new Error('frame too large');
      if (this.buf.length < 4 + n) break;
      out.push(this.buf.subarray(4, 4 + n));
      this.buf = this.buf.subarray(4 + n);
    }
    return out;
  }
}

export function frame(body: Buffer): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

// ---------- what is sent ----------

/** A task as both apps store it, minus what belongs to one computer (which task is in focus). */
export type WireTask = Omit<TaskItem, 'source' | 'isActiveFocus'>;
export type WireNote = DailyNote & { /** PC → Mac: the text both had after the last sync. */ base?: string };
export type WireSession = Omit<FocusSessionRecord, 'pauseReason' | 'accumulatedBeforePause' | 'runningSince'>;
export interface WireFeed { url: string | null; at: number }
/**
 * A provider sign-in the sender has itself. Only the access token BOO reads usage with, never a refresh token: those
 * are replaced on use, so a copy would sign the other computer out. `token` is null while the sender has no fresh one.
 */
export interface WireSignIn { token: string | null; account?: string | null; exp?: number | null }
export interface WireReminder { id: string; title: string; isCompleted: boolean; dueAt: number | null; hasTime: boolean }

export interface WireState {
  tasks: WireTask[];
  /** Deleted task id → when. */
  deleted: Record<string, number>;
  /** Deleted tasks that were completed: id → when. Missing from versions before 1.0.5. */
  fed?: Record<string, number>;
  notes: WireNote[];
  sessions: WireSession[];
  feeds: Partial<Record<ICSSlot, WireFeed>>;
  signIns: Partial<Record<UsageProviderID, WireSignIn>>;
  /** Mac → PC: Apple Reminders, or null while the Mac has no access to them. */
  reminders?: WireReminder[] | null;
  /** Mac → PC: which of the PC's new reminders are in Apple Reminders now (PC id → Apple id). */
  added?: Record<string, string>;
  /** PC → Mac: reminders written on the PC, and ones ticked or unticked there. */
  newReminders?: { id: string; title: string; dueAt: number | null }[];
  doneReminders?: Record<string, boolean>;
}

// ---------- merging: the same rules on both computers, so both end with the same data ----------

/** The later edit wins. Focus time only grows, so it is kept even when the other copy's title wins. */
export function mergeTasks(mine: TaskItem[], theirs: WireTask[], deleted: Record<string, number>): TaskItem[] {
  const out = new Map(mine.map((t) => [t.id, t]));
  for (const w of theirs) {
    const m = out.get(w.id);
    if (!m) { out.set(w.id, { ...w, source: 'local', isActiveFocus: false }); continue; }
    const seconds = Math.max(m.totalFocusSeconds, w.totalFocusSeconds);
    if (w.updatedAt > m.updatedAt) out.set(w.id, { ...m, ...w, isActiveFocus: m.isActiveFocus && !w.isCompleted, totalFocusSeconds: seconds });
    else if (seconds !== m.totalFocusSeconds) out.set(w.id, { ...m, totalFocusSeconds: seconds });
  }
  return [...out.values()].filter((t) => !(deleted[t.id] >= t.updatedAt));
}

export function mergeDeleted(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...a };
  for (const [id, at] of Object.entries(b)) out[id] = Math.max(at, out[id] ?? 0);
  return out;
}

/** One day's note from two computers. Edited on both while apart, both texts are kept. */
export function mergeText(mac: string, pc: string, base: string | undefined): string {
  if (mac === pc || pc === base) return mac;
  if (mac === base || pc.includes(mac)) return pc;
  if (mac.includes(pc)) return mac;
  return `${mac}\n\n${pc}`;
}

/** The PC's notes after the Mac's answer. `base` is what the PC sent, so text typed meanwhile survives. */
export function mergeNotes(mine: DailyNote[], fromMac: DailyNote[], sent: Record<string, string>): DailyNote[] {
  const out = new Map(mine.map((n) => [n.dayKey, n]));
  for (const w of fromMac) {
    const m = out.get(w.dayKey);
    const content = m ? mergeText(w.content, m.content, sent[w.dayKey]) : w.content;
    if (!m || content !== m.content) out.set(w.dayKey, { dayKey: w.dayKey, content, updatedAt: Math.max(w.updatedAt, m?.updatedAt ?? 0) });
  }
  return [...out.values()];
}

/** Finished sessions never change, so the two lists are simply joined. */
export function mergeSessions(mine: FocusSessionRecord[], theirs: WireSession[]): FocusSessionRecord[] {
  const have = new Set(mine.map((s) => s.id));
  const fresh = theirs.filter((s) => !have.has(s.id)).map((s): FocusSessionRecord => ({ ...s, pauseReason: null, accumulatedBeforePause: 0, runningSince: null }));
  return fresh.length ? [...mine, ...fresh].sort((a, b) => a.startedAt - b.startedAt) : mine;
}

/** The later change wins. Two links from before pairing both stay, each on its own computer. */
export function pickFeed(mine: WireFeed, theirs: WireFeed | undefined): WireFeed {
  if (!theirs) return mine;
  if (theirs.at !== mine.at) return theirs.at > mine.at ? theirs : mine;
  return mine.url ? mine : theirs;
}

export const isFinished = (s: FocusSessionRecord) => s.status === 'completed' || s.status === 'interrupted';

export const toWireTask = ({ source: _s, isActiveFocus: _a, ...t }: TaskItem): WireTask => t;
export const toWireSession = ({ pauseReason: _p, accumulatedBeforePause: _b, runningSince: _r, ...s }: FocusSessionRecord): WireSession => s;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Checks the other computer's data before any of it is stored; entries that aren't what they should be are dropped. */
export function readState(raw: unknown): WireState {
  if (!isObject(raw)) throw new Error('not a state');
  const list = <T>(v: unknown, ok: (x: Record<string, unknown>) => boolean): T[] => (Array.isArray(v) ? v.filter((x) => isObject(x) && ok(x)) : []) as T[];
  const map = <T>(v: unknown, ok: (x: unknown) => boolean): Record<string, T> => Object.fromEntries(Object.entries(isObject(v) ? v : {}).filter(([, x]) => ok(x))) as Record<string, T>;
  const str = (v: unknown): v is string => typeof v === 'string';
  // The Mac leaves empty fields out; here they have to be null, or an emptied field would keep its old value.
  const fill = <T>(items: T[], empty: Partial<T>): T[] => items.map((x) => ({ ...empty, ...x }));
  return {
    tasks: fill(list<WireTask>(raw.tasks, (t) => str(t.id) && str(t.title) && num(t.createdAt) && num(t.updatedAt) && num(t.sortOrder) && num(t.totalFocusSeconds) && typeof t.isCompleted === 'boolean'), { notes: null, urlString: null, completedAt: null, dueAt: null }),
    deleted: map(raw.deleted, num),
    fed: map(raw.fed, num),
    notes: list(raw.notes, (n) => str(n.dayKey) && str(n.content) && num(n.updatedAt)),
    sessions: fill(list<WireSession>(raw.sessions, (s) => str(s.id) && num(s.startedAt) && num(s.plannedDurationSeconds) && num(s.actualFocusSeconds) && str(s.status) && str(s.sessionType)), { taskID: null, endedAt: null }),
    feeds: Object.fromEntries(Object.entries(map<WireFeed>(raw.feeds, (f) => isObject(f) && num(f.at) && (f.url == null || str(f.url)))).map(([k, f]) => [k, { url: f.url ?? null, at: f.at }])),
    signIns: map(raw.signIns, (s) => isObject(s) && (s.token == null || str(s.token))),
    reminders: raw.reminders == null ? null : fill(list<WireReminder>(raw.reminders, (r) => str(r.id) && str(r.title) && typeof r.isCompleted === 'boolean'), { dueAt: null, hasTime: false }),
    added: map(raw.added, str),
  };
}
