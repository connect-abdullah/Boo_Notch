import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The access token of the account signed in to the Cursor app (port of CursorUsageProvider's session reading).
 * Cursor keeps it in its local state database under `cursorAuth/accessToken`. Newer builds encrypt it with
 * Electron's safe storage, which on Windows is AES-256-GCM under a key that Windows protects for the current user
 * (DPAPI) in Cursor's "Local State" file. BOO only reads it, keeps it in memory, and never refreshes or rewrites it.
 */
const APPDATA = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
const DB = path.join(APPDATA, 'Cursor', 'User', 'globalStorage', 'state.vscdb');
const LOCAL_STATE = path.join(APPDATA, 'Cursor', 'Local State');
const PREFIX = 'cursor-safe-storage:v1:';

let masterKey: Buffer | null = null;

function storedValue(): string | null {
  if (!fs.existsSync(DB)) return null;
  try {
    // node:sqlite ships with Electron's Node; opened read-only so Cursor's own writes are never disturbed.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
    const db = new DatabaseSync(DB, { readOnly: true });
    try {
      const row = db.prepare("select value from ItemTable where key = 'cursorAuth/accessToken'").get() as { value?: string | Buffer } | undefined;
      const v = row?.value == null ? '' : String(row.value).trim();
      return v ? v.replace(/^"|"$/g, '') : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/** Unwraps Cursor's master key with Windows DPAPI (current user). The key goes over stdin, never the command line. */
function unprotect(blob: Buffer): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const script = "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
      "[Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))";
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
    let out = '';
    const t = setTimeout(() => ps.kill(), 10_000);
    ps.stdout.on('data', (d) => { out += d; });
    ps.on('error', () => { clearTimeout(t); resolve(null); });
    ps.on('close', (code) => { clearTimeout(t); resolve(code === 0 && out.trim() ? Buffer.from(out.trim(), 'base64') : null); });
    ps.stdin.end(blob.toString('base64'));
  });
}

async function key(): Promise<Buffer | null> {
  if (masterKey) return masterKey;
  try {
    const enc = JSON.parse(fs.readFileSync(LOCAL_STATE, 'utf8'))?.os_crypt?.encrypted_key;
    if (typeof enc !== 'string') return null;
    const raw = Buffer.from(enc, 'base64');
    if (raw.subarray(0, 5).toString() !== 'DPAPI') return null;
    masterKey = await unprotect(raw.subarray(5));
    return masterKey;
  } catch {
    return null;
  }
}

/** Chromium's Windows format: "v10" + 12-byte nonce + ciphertext + 16-byte GCM tag. Pure, so it is tested. */
export function decryptV10(data: Buffer, k: Buffer): string | null {
  if (data.length < 3 + 12 + 16 || data.subarray(0, 3).toString() !== 'v10') return null;
  try {
    const nonce = data.subarray(3, 15), body = data.subarray(15, data.length - 16), tag = data.subarray(data.length - 16);
    const d = crypto.createDecipheriv('aes-256-gcm', k, nonce);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Signed in to the Cursor app on this PC; nothing is decrypted. */
export const hasCursorSession = (): boolean => storedValue() !== null;

/** The app's access token (a JWT), or null when the Cursor app is not installed or not signed in. */
export async function readCursorAccessToken(): Promise<string | null> {
  const v = storedValue();
  if (!v) return null;
  if (!v.startsWith(PREFIX)) return v;
  const k = await key();
  return k ? decryptV10(Buffer.from(v.slice(PREFIX.length), 'base64'), k) : null;
}
