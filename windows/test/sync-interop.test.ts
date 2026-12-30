import fs from 'node:fs';
import { expect, it, vi } from 'vitest';
import { dayKey, emptyData } from '../src/core/store';
import { addTask, keepFed } from '../src/core/tasks';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {}, shell: {} }));
const { SyncService } = await import('../src/main/sync');

/** The real Windows client against the real Mac listener; see testAgainstTheWindowsClient in BOO/Tests/UnitTests/SyncTests.swift. */
it.skipIf(!process.env.BOO_INTEROP)('syncs with BOO on the Mac', async () => {
  const file = `${process.env.BOO_INTEROP}/code.txt`;
  await vi.waitFor(() => expect(fs.existsSync(file)).toBe(true), { timeout: 100_000, interval: 200 });
  const secrets = new Map<string, string>();
  const store = { data: emptyData(), onSave: () => {}, save() { this.onSave(); } };
  store.data.tasks = addTask([], 'From the PC', Date.now());
  store.data.notes = [{ dayKey: dayKey(Date.now()), content: 'pc note', updatedAt: Date.now() }];
  const usage = { shared: {}, ownSignIns: async () => ({}), adoptSignIns: async () => ({ signIns: {}, added: [], removed: [] }), disconnect: () => {} };
  const vault = { get: (k: string) => secrets.get(k) ?? null, set: async (k: string, v: string | null) => { if (v === null) secrets.delete(k); else secrets.set(k, v); } };
  const calendar = { feedURL: (s: string) => (s === 'other' ? 'https://127.0.0.1:1/pc.ics' : null), adoptFeed: async () => {}, refresh: () => {} };
  const app = () => new SyncService(store as never, vault as never, calendar as never, usage as never, () => true, () => {}, 47_916);
  let sync = app();
  store.onSave = () => sync.touch();
  sync.start();
  expect(await sync.pair(fs.readFileSync(file, 'utf8'))).toEqual({ ok: true });
  const titles = () => store.data.tasks.map((t) => t.title).sort();
  await vi.waitFor(() => expect(titles()).toEqual(['From the Mac 🖥️', 'From the PC', 'Later on the Mac']), 10_000);
  expect(store.data.notes[0].content).toBe('mac note\n\npc note');
  expect((await sync.pair(fs.readFileSync(file, 'utf8'))).ok).toBeFalsy(); // the code works once
  // BOO restarts on the PC: it finds the Mac again with the key it kept.
  sync.stop();
  sync = app();
  sync.start();
  await vi.waitFor(() => expect(sync.view.state).toBe('connected'), 10_000);
  const mine = store.data.tasks.find((t) => t.title === 'From the PC')!;
  store.data.tasks = store.data.tasks.filter((t) => t !== mine);
  store.data.fed = keepFed({}, [{ ...mine, isCompleted: true, completedAt: 5000 }]); // done and deleted before the Mac heard of either
  sync.tasksDeleted([mine.id]);
  store.save();
  await new Promise((r) => setTimeout(r, 3000));
  expect(sync.view.state).toBe('connected');
  expect(titles()).toEqual(['From the Mac 🖥️', 'Later on the Mac']);
  await sync.unpair();
  expect(sync.view.state).toBe('off');
  sync.stop();
}, 130_000);
