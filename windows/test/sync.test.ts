import crypto from 'node:crypto';
import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import vector from './sync-vector.json';
import {
  frame, FrameReader, mergeNotes, mergeSessions, mergeTasks, mergeText, newKeyPair, parseCode, pickFeed, rawPublic, readState, Sealer, sessionKeys, type WireState,
} from '../src/core/sync';
import { emptyData } from '../src/core/store';
import { addTask } from '../src/core/tasks';
import { dueLabel, dueNow, isLate } from '../src/core/reminders';
import type { ReminderItem, TaskItem } from '../src/shared/types';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {}, shell: {} }));
const { SyncService } = await import('../src/main/sync');

const b64 = (s: string) => Buffer.from(s, 'base64');
const privateKey = (raw: Buffer) => crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), raw]), format: 'der', type: 'pkcs8' });

describe('sync channel', () => {
  it('produces the same bytes as the Mac', () => {
    const mac = crypto.createPublicKey(privateKey(b64(vector.macPrivate)));
    const keys = sessionKeys(privateKey(b64(vector.pcPrivate)), rawPublic(mac), b64(vector.shared), Buffer.from(vector.pcHello), Buffer.from(vector.macHello));
    const out = new Sealer(keys.pcToMac), incoming = new Sealer(keys.macToPC);
    expect(out.seal(Buffer.from('hello mac')).toString('base64')).toBe(vector.pcToMac[0]);
    expect(out.seal(Buffer.from('again')).toString('base64')).toBe(vector.pcToMac[1]);
    expect(incoming.open(b64(vector.macToPC[0])).toString()).toBe('hello pc');
    expect(() => incoming.open(b64(vector.macToPC[0]))).toThrow(); // a repeated frame
  });

  it('reads the Mac’s code, however it is typed', () => {
    const want = { host: vector.code.address.join('.'), secret: b64(vector.code.secret) };
    expect(parseCode(vector.code.text)).toEqual(want);
    expect(parseCode(` ${vector.code.text.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o')} `)).toEqual(want);
    expect(parseCode('ABCD-1234')).toBeNull();
    expect(parseCode('!'.repeat(16))).toBeNull();
  });

  it('splits a stream into frames and refuses a huge one', () => {
    const r = new FrameReader(10), bytes = Buffer.concat([frame(Buffer.from('ab')), frame(Buffer.from('cde'))]);
    expect(r.push(bytes.subarray(0, 5))).toEqual([]);
    expect(r.push(bytes.subarray(5)).map(String)).toEqual(['ab', 'cde']);
    expect(() => r.push(Buffer.from([0, 0, 0, 11]))).toThrow();
  });
});

describe('sync merging', () => {
  const task = (over: Partial<TaskItem>): TaskItem => ({ ...addTask([], 'A', 10)[0], id: 'a', ...over });

  it('merges notes by the shared rules', () => {
    for (const t of vector.text as { mac: string; pc: string; base?: string; out: string }[]) expect(mergeText(t.mac, t.pc, t.base)).toBe(t.out);
    // Typed on the PC while the round was under way: the answer must not undo it.
    expect(mergeNotes([{ dayKey: 'd', content: 'sent and more', updatedAt: 2 }], [{ dayKey: 'd', content: 'sent', updatedAt: 1 }], { d: 'sent' })[0].content).toBe('sent and more');
  });

  it('keeps the later edit, the larger focus time and deletions', () => {
    const mine = [task({ title: 'Mine', updatedAt: 20, totalFocusSeconds: 5, isActiveFocus: true, urlString: 'https://a.com' })];
    expect(mergeTasks(mine, [task({ title: 'Old', updatedAt: 10, totalFocusSeconds: 60 })], {})[0]).toMatchObject({ title: 'Mine', totalFocusSeconds: 60 });
    const [won] = mergeTasks(mine, readState({ tasks: [{ id: 'a', title: 'New', createdAt: 1, updatedAt: 30, isCompleted: false, sortOrder: 0, totalFocusSeconds: 0 }] }).tasks, {});
    expect(won).toMatchObject({ title: 'New', totalFocusSeconds: 5, isActiveFocus: true, urlString: null });
    expect(mergeTasks(mine, [], { a: 25 })).toEqual([]);
    expect(mergeTasks(mine, [], { a: 15 })).toHaveLength(1); // edited after it was deleted elsewhere
  });

  it('joins sessions once and never swaps links from before pairing', () => {
    const s = { id: 's', taskID: null, startedAt: 1, endedAt: 2, plannedDurationSeconds: 60, actualFocusSeconds: 60, status: 'completed' as const, sessionType: 'focus' as const };
    expect(mergeSessions(mergeSessions([], [s]), [s])).toHaveLength(1);
    expect(pickFeed({ url: 'a', at: 0 }, { url: 'b', at: 0 }).url).toBe('a');
    expect(pickFeed({ url: null, at: 0 }, { url: 'b', at: 0 }).url).toBe('b');
    expect(pickFeed({ url: 'a', at: 1 }, { url: null, at: 2 }).url).toBeNull();
  });

  it('drops records that aren’t what they should be', () => {
    const s = readState({ tasks: [{ id: 5 }, null], feeds: { google: 'x' }, reminders: [{ id: 'r', title: 't', isCompleted: false }], deleted: { a: 'x', b: 3 } });
    expect(s).toMatchObject({ tasks: [], feeds: {}, deleted: { b: 3 }, reminders: [{ id: 'r', dueAt: null, hasTime: false }] });
    expect(() => readState('nope')).toThrow();
  });
});

it('treats an all-day reminder as due for the whole day', () => {
  const noon = new Date(2026, 11, 23, 12).getTime(), midnight = new Date(2026, 11, 23).getTime();
  const r = { id: 'r', listID: 'apple', title: 't', isCompleted: false, dueAt: midnight, allDay: true, source: 'apple' } as ReminderItem;
  expect(isLate(r, noon)).toBe(false);
  expect(isLate(r, noon + 86_400_000)).toBe(true);
  expect(dueLabel(midnight, noon, true)).toBe('today');
  expect(dueNow([{ ...r, allDay: false, dueAt: noon }], noon)).toHaveLength(1);
});

// ---------- a whole connection, against a stand-in for the Mac ----------

/** Just enough of BOO on the Mac to talk to: greets, pairs, and answers each round with `answer(state)`. */
function fakeMac(secret: Buffer, answer: (s: WireState) => Partial<WireState>) {
  const rounds: WireState[] = [], sockets: net.Socket[] = [];
  let key: Buffer | null = null, say: (m: object) => void = () => {};
  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on('error', () => {});
    const reader = new FrameReader();
    let incoming: Sealer | null = null, id = '';
    socket.on('data', (d) => {
      for (const f of reader.push(d as Buffer)) {
        if (!incoming) {
          const hello = JSON.parse(String(f)), pair = newKeyPair();
          id = hello.id;
          const shared = id === 'pair' ? secret : key;
          if (!shared) { socket.end(frame(Buffer.from('{"error":"unknown"}'))); return; }
          const reply = Buffer.from(JSON.stringify({ v: 1, pk: rawPublic(pair.publicKey).toString('base64') }));
          const k = sessionKeys(pair.privateKey, b64(hello.pk), shared, f, reply);
          incoming = new Sealer(k.pcToMac);
          const out = new Sealer(k.macToPC);
          say = (m) => socket.write(frame(out.seal(Buffer.from(JSON.stringify(m)))));
          socket.write(frame(reply));
          continue;
        }
        let m;
        try { m = JSON.parse(String(incoming.open(f))); } catch { socket.destroy(); return; }
        const mac = { name: 'Test Mac', host: 'localhost', addresses: ['127.0.0.1'] };
        if (m.t === 'hi' && id === 'pair') { key = crypto.randomBytes(32); say({ t: 'paired', id: 'pc-1', key: key.toString('base64'), mac }); }
        else if (m.t === 'hi') say({ t: 'ok', mac });
        else if (m.t === 'sync') { rounds.push(m.state); say({ t: 'state', state: { ...m.state, reminders: null, ...answer(m.state) } }); }
      }
    });
  });
  return {
    rounds, server, say: (m: object) => say(m), drop: () => sockets.forEach((s) => s.destroy()),
    listen: () => new Promise<number>((r) => server.listen(0, '127.0.0.1', () => r((server.address() as net.AddressInfo).port))),
  };
}

function pc(port: number) {
  const secrets = new Map<string, string>(), feeds = new Map<string, string | null>();
  const store = { data: emptyData(), onSave: () => {}, save() { this.onSave(); } };
  const usage = {
    shared: {}, ownSignIns: async () => ({ codex: { token: 'mine' } }), disconnect: vi.fn(),
    adoptSignIns: vi.fn(async (s: object) => ({ signIns: s, added: ['claude'], removed: [] })),
  };
  const calendar = { feedURL: (s: string) => feeds.get(s) ?? null, adoptFeed: async (s: string, u: string | null) => { feeds.set(s, u); }, refresh: vi.fn() };
  const vault = { get: (k: string) => secrets.get(k) ?? null, set: async (k: string, v: string | null) => { if (v === null) secrets.delete(k); else secrets.set(k, v); } };
  const sync = new SyncService(store as never, vault as never, calendar as never, usage as never, () => true, () => {}, port);
  store.onSave = () => sync.touch();
  return { store, sync, secrets, feeds, usage };
}

/** The code the Mac would show for this address and secret. */
function codeFor(host: string, secret: Buffer): string {
  let n = BigInt(`0x${Buffer.concat([Buffer.from(host.split('.').map(Number)), secret]).toString('hex')}`), s = '';
  for (let i = 0; i < 16; i++) { s = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[Number(n % 32n)] + s; n /= 32n; }
  return s;
}

describe('sync with a Mac', () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => cleanup.splice(0).forEach((f) => f()));
  const secret = Buffer.from('a1b2c3d4e5f6', 'hex');

  async function rig(answer: (s: WireState) => Partial<WireState>) {
    const mac = fakeMac(secret, answer), p = pc(await mac.listen());
    p.sync.start();
    cleanup.push(() => { p.sync.stop(); mac.drop(); mac.server.close(); });
    return { mac, ...p };
  }

  it('pairs, exchanges everything, and pushes later changes', async () => {
    const r = await rig((s) => ({
      tasks: [...s.tasks, { id: 'm', title: 'From Mac', createdAt: 1, updatedAt: 1, isCompleted: false, sortOrder: 0, totalFocusSeconds: 0 } as never],
      feeds: { google: { url: 'https://calendar.google.com/a.ics', at: 5 } },
      signIns: { claude: { token: 't' } },
      reminders: [{ id: 'apple-1', title: 'Call mom', isCompleted: false, dueAt: null, hasTime: false }],
      added: Object.fromEntries((s.newReminders ?? []).map((x) => [x.id, 'apple-2'])),
    }));
    r.store.data.tasks = addTask([], 'From PC', 1);
    r.store.data.reminders = [{ id: 'local-1', listID: 'local', title: 'Stretch', isCompleted: false, dueAt: 99, source: 'local' }];
    expect(await r.sync.pair(codeFor('127.0.0.1', secret))).toEqual({ ok: true });
    await vi.waitFor(() => expect(r.sync.view).toMatchObject({ state: 'connected', macName: 'Test Mac' }));
    expect(r.mac.rounds[0]).toMatchObject({ tasks: [{ title: 'From PC' }], signIns: { codex: { token: 'mine' } }, newReminders: [{ id: 'local-1', title: 'Stretch', dueAt: 99 }] });
    expect(r.store.data.tasks.map((t) => t.title).sort()).toEqual(['From Mac', 'From PC']);
    expect(r.store.data.reminders).toEqual([]); // it lives in Apple Reminders now
    expect(r.sync.reminders.map((x) => x.title)).toEqual(['Call mom']);
    expect(r.feeds.get('google')).toBe('https://calendar.google.com/a.ics');
    expect(r.store.data.sync.autoMeters).toEqual(['claude']);
    expect(JSON.stringify(r.store.data)).not.toContain(r.secrets.get('sync.key')!); // the key is only in the encrypted store

    r.sync.setReminderDone('apple-1', true);
    await vi.waitFor(() => expect(r.mac.rounds.at(-1)!.doneReminders).toEqual({ 'apple-1': true }), 3000);
    const n = r.mac.rounds.length;
    r.mac.say({ t: 'changed' });
    await vi.waitFor(() => expect(r.mac.rounds.length).toBeGreaterThan(n), 3000);
  });

  it('keeps counting completed tasks that the Mac deleted, also a Mac before 1.0.5', async () => {
    const r = await rig(() => ({ tasks: [], deleted: { a: 50 }, fed: { b: 7, bad: 'x' } as never }));
    r.store.data.tasks = [{ ...addTask([], 'Done here', 1)[0], id: 'a', isCompleted: true, completedAt: 5 }];
    r.store.data.fed = { c: 9 };
    await r.sync.pair(codeFor('127.0.0.1', secret));
    await vi.waitFor(() => expect(r.sync.view.state).toBe('connected'));
    expect(r.mac.rounds[0].fed).toEqual({ c: 9 });
    expect(r.store.data.tasks).toEqual([]);
    expect(r.store.data.fed).toEqual({ a: 5, b: 7, c: 9 });
  });

  it('settles: nothing is sent while nothing changes', async () => {
    const r = await rig(() => ({}));
    await r.sync.pair(codeFor('127.0.0.1', secret));
    await vi.waitFor(() => expect(r.sync.view.state).toBe('connected'));
    r.store.save();
    await new Promise((res) => setTimeout(res, 1200));
    expect(r.mac.rounds).toHaveLength(1);
  });

  it('says what is wrong with a code, and changes nothing', async () => {
    const r = await rig(() => ({}));
    expect((await r.sync.pair('123')).error).toMatch(/16 letters/);
    expect((await r.sync.pair(codeFor('127.0.0.1', Buffer.alloc(6)))).error).toMatch(/doesn’t match/);
    expect(r.sync.paired).toBe(false);
    expect(r.secrets.size).toBe(0);
  });

  it('forgets the Mac’s things when it is removed, and keeps the rest', async () => {
    const r = await rig(() => ({ reminders: [{ id: 'x', title: 'x', isCompleted: false, dueAt: null, hasTime: false }] }));
    r.store.data.tasks = addTask([], 'Stays', 1);
    await r.sync.pair(codeFor('127.0.0.1', secret));
    await vi.waitFor(() => expect(r.sync.view.state).toBe('connected'));
    r.mac.say({ t: 'bye' });
    await vi.waitFor(() => expect(r.sync.view).toMatchObject({ state: 'off', error: 'This PC was removed on the Mac.' }));
    expect(r.usage.disconnect).toHaveBeenCalledWith('claude');
    expect(r.sync.reminders).toEqual([]);
    expect(r.secrets.size).toBe(0);
    expect(r.store.data.tasks).toHaveLength(1);
  });
});
