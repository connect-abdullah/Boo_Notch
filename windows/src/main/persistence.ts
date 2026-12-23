import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { PersistedData } from '../shared/types';
import { emptyData, normalizeData } from '../core/store';

/**
 * Local data lives in %APPDATA%\BOO\boo-data.json (the Mac build uses SwiftData in Application Support).
 * Writes are debounced and atomic (temp file + rename) so a crash never leaves half a file behind.
 */
export class DataStore {
  readonly file: string;
  private timer: NodeJS.Timeout | null = null;
  data: PersistedData;
  /** Called on every change, so a paired Mac can be told. */
  onSave: () => void = () => {};

  constructor(dir = app.getPath('userData')) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'boo-data.json');
    this.data = this.load();
  }

  private load(): PersistedData {
    try {
      return normalizeData(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (e) {
      if (fs.existsSync(this.file)) {
        // Keep an unreadable file aside instead of silently overwriting the user's data.
        const aside = `${this.file}.corrupt-${Date.now()}`;
        try { fs.renameSync(this.file, aside); } catch { /* ignore */ }
        console.error('BOO: data file unreadable, moved to', aside, e);
      }
      return emptyData();
    }
  }

  save() {
    this.onSave();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  reset() {
    this.data = emptyData();
    this.flush();
  }
}

/**
 * Secrets (calendar feed links) are encrypted with Windows DPAPI through Electron's safeStorage, tied to the
 * signed-in Windows user, the counterpart of the macOS Keychain. They are never written in plain text.
 * Decrypted once at startup (`init`), then read from memory.
 */
export class SecretStore {
  private readonly file: string;
  private cache: Record<string, string> = {};
  private writing: Promise<void> = Promise.resolve();

  constructor(dir = app.getPath('userData')) {
    this.file = path.join(dir, 'secrets.bin');
  }

  async init() {
    let buf: Buffer;
    try { buf = fs.readFileSync(this.file); } catch { return; }
    try {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(buf);
      this.cache = JSON.parse(result) as Record<string, string>;
      if (shouldReEncrypt) await this.persist();
    } catch (e) {
      console.error('BOO: could not decrypt saved calendar links', e);
      this.cache = {};
    }
  }

  get(key: string): string | null {
    return this.cache[key] ?? null;
  }

  async set(key: string, value: string | null) {
    const next = { ...this.cache };
    if (value === null) delete next[key];
    else next[key] = value;
    this.cache = next;
    await this.persist();
  }

  /** Writes are serialised so two quick changes never race on the file. */
  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.cache);
    this.writing = this.writing.then(async () => {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Windows could not provide secure storage for this account.');
      const enc = await safeStorage.encryptStringAsync(snapshot);
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, enc);
      fs.renameSync(tmp, this.file);
    });
    return this.writing.catch((e) => { this.writing = Promise.resolve(); throw e; });
  }

  clear() {
    this.cache = {};
    try { fs.unlinkSync(this.file); } catch { /* none */ }
  }
}
