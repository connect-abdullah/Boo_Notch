import { shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Preferences, ProviderConnectState, ProviderView, UsageProviderID, UsageSnapshot } from '../shared/types';
import {
  claudeSnapshot, claudeTokenFromCredentials, codexAuthFromFile, codexSnapshotFromAPI, codexSnapshotFromTail, cursorCookie,
  cursorSnapshotFromAPI, emptySnapshot,
} from '../core/usage';
import { hasCursorSession, readCursorAccessToken } from './cursorToken';
import type { WireSignIn, WireState } from '../core/sync';

/** Sign-ins the paired Mac has and this PC doesn't: enough to read usage, never a refresh token. */
type SignIns = WireState['signIns'];
const usable = (s: WireSignIn | undefined, now: number): s is WireSignIn & { token: string } => !!s?.token && (s.exp == null || s.exp > now + 60_000);

/**
 * AI usage meters and provider connections (port of UsageAggregator and CLIConnection, Mac 1.0.1), on Windows:
 *  - Claude Code keeps its sign-in in %USERPROFILE%\.claude\.credentials.json (or $CLAUDE_CONFIG_DIR).
 *  - Codex keeps it in %USERPROFILE%\.codex\auth.json (or $CODEX_HOME); live usage comes from the account
 *    endpoint, with the session logs as the offline fallback.
 *  - Cursor: the Cursor app's own session (its local state database); the cursor-agent CLI also counts.
 * One Connect press does what is needed: detect an existing sign-in, or install and sign in with the provider's
 * own tools in a visible PowerShell window, then notice the result by itself. BOO never sees a password and never
 * refreshes or rewrites a provider's token itself; it only asks Claude Code to renew its own.
 */
const IDS: UsageProviderID[] = ['claude', 'codex', 'cursor'];
const POLL_MS = 2000, POLL_LIMIT = 300; // up to 10 minutes

export class UsageService {
  snapshots: Partial<Record<UsageProviderID, UsageSnapshot>> = {};
  providers: Record<UsageProviderID, ProviderView> = {
    claude: { state: 'unknown', detail: '' }, codex: { state: 'unknown', detail: '' }, cursor: { state: 'unknown', detail: '' },
  };
  shared: SignIns = {};
  private timer: NodeJS.Timeout | null = null;
  private connecting = new Set<UsageProviderID>();

  constructor(private prefs: () => Preferences, private setEnabled: (id: UsageProviderID, on: boolean) => void, private wanted: () => boolean, private onChange: () => void) {}

  start() {
    this.timer = setInterval(() => void this.refreshAll(), 120_000);
    void this.refreshAll();
  }

  stop() { if (this.timer) clearInterval(this.timer); }

  isEnabled(id: UsageProviderID): boolean {
    const p = this.prefs();
    return id === 'claude' ? p.showClaudeMeter : id === 'codex' ? p.showCodexMeter : p.showCursorMeter;
  }

  visible(): UsageSnapshot[] {
    if (!this.wanted()) return [];
    return (['claude', 'cursor', 'codex'] as UsageProviderID[]).filter((id) => this.isEnabled(id)).map((id) => this.snapshots[id]!).filter(Boolean);
  }

  async refreshAll() {
    if (!this.wanted()) return;
    for (const id of IDS) {
      if (!this.connecting.has(id)) this.providers[id] = { ...this.providers[id], state: this.shared[id] ? 'connected' : await detect(id), detail: this.shared[id] ? 'Signed in through your Mac.' : '' };
      // A provider the user hasn't connected is never queried.
      if (!this.isEnabled(id)) { delete this.snapshots[id]; continue; }
      let snap: UsageSnapshot | null = null;
      try { snap = (await this.readShared(id)) ?? (await read(id)); } catch { snap = null; }
      if (!snap) continue; // offline: keep the last good reading
      const old = this.snapshots[id];
      // A transient miss must not blank a meter that was fine moments ago (30 minutes grace).
      if (!snap.windows.length && snap.freshness !== 'setupRequired' && old?.windows.length && Date.now() - old.refreshedAt < 1_800_000) continue;
      // An expired Claude token keeps the last reading, marked stale, until Claude Code next runs and renews it.
      if (snap.freshness === 'stale' && !snap.windows.length && old?.windows.length) { this.snapshots[id] = { ...old, freshness: 'stale', statusMessage: snap.statusMessage }; continue; }
      this.snapshots[id] = snap;
    }
    this.onChange();
  }

  /** One press: connected already, or install / sign in with the provider's own tools, then wait for it. */
  async connect(id: UsageProviderID) {
    if (this.connecting.has(id)) return;
    const set = (state: ProviderConnectState, detail = '') => { this.providers[id] = { state, detail }; this.onChange(); };
    if (this.shared[id] || (await authorized(id))) { set('connected'); this.setEnabled(id, true); await this.refreshAll(); return; }
    this.connecting.add(id);
    try {
      const cli = await findCLI(CLI[id]);
      if (id === 'cursor') {
        // The Cursor app is the sign-in; without it, the download page.
        set('waiting', cli ? 'Sign in to Cursor in the window that opened…' : 'Install Cursor and sign in; BOO picks it up…');
        if (cli) openTerminal(`& '${cli}' login`, 'Signing in to Cursor for BOO');
        else void shell.openExternal('https://cursor.com/download');
      } else if (!cli) {
        const plan = await installPlan(id);
        if (plan.command) {
          set('waiting', `Installing ${NAME[id]} in the PowerShell window…`);
          openTerminal(plan.command, `Installing and signing in to ${NAME[id]} for BOO`);
        } else {
          set('waiting', `Install ${NAME[id]} to continue; BOO picks it up…`);
          void shell.openExternal(plan.url);
        }
      } else {
        set('waiting', 'Finish signing in in the PowerShell window…');
        openTerminal(`& '${cli}' ${LOGIN[id]}`, `Signing in to ${NAME[id]} for BOO`);
      }
      for (let i = 0; i < POLL_LIMIT; i++) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (!this.connecting.has(id)) return; // cancelled
        if (await authorized(id)) { set('connected'); this.setEnabled(id, true); this.connecting.delete(id); await this.refreshAll(); return; }
      }
      set('failed', 'Sign-in wasn’t completed. Press Connect to try again.');
    } finally {
      this.connecting.delete(id);
    }
  }

  cancel(id: UsageProviderID) {
    this.connecting.delete(id);
    void detect(id).then((state) => { this.providers[id] = { state, detail: '' }; this.onChange(); });
  }

  /** What this PC can share: the providers connected here with their own sign-in, not ones that came from the Mac. */
  async ownSignIns(): Promise<SignIns> {
    const out: SignIns = {}, now = Date.now();
    for (const id of IDS) {
      if (!this.isEnabled(id)) continue;
      if (id === 'claude') {
        const json = readFile(claudeCredentialsPath());
        if (json && /"accessToken"/.test(json)) out.claude = { token: claudeTokenFromCredentials(json, now), exp: claudeExpiry(json) };
      } else if (id === 'codex') {
        const auth = codexAuthFromFile(readFile(path.join(codexHome(), 'auth.json')) ?? '');
        if (auth) out.codex = { token: auth.access, account: auth.account };
      } else {
        const token = await readCursorAccessToken();
        if (token) { const c = cursorCookie(token, now); out.cursor = { token: c?.cookie ?? null, exp: c?.exp ?? null }; }
      }
    }
    return out;
  }

  /**
   * Takes the Mac's sign-ins for providers this PC isn't signed in to itself, and shows their meters the first time.
   * One the Mac no longer lists goes away again, with its meter.
   */
  async adoptSignIns(theirs: SignIns): Promise<{ signIns: SignIns; added: UsageProviderID[]; removed: UsageProviderID[] }> {
    const next: SignIns = {}, added: UsageProviderID[] = [], removed: UsageProviderID[] = [];
    for (const id of IDS) {
      const s = theirs[id], old = this.shared[id];
      if (s && !hasOwn(id)) {
        next[id] = s.token ? s : { ...old, token: old?.token ?? null };
        if (!old && !this.isEnabled(id)) { this.setEnabled(id, true); added.push(id); }
      } else if (old) removed.push(id);
    }
    const changed = JSON.stringify(next) !== JSON.stringify(this.shared);
    this.shared = next;
    for (const id of removed) if (!hasOwn(id)) this.disconnect(id);
    if (changed) void this.refreshAll();
    return { signIns: next, added, removed };
  }

  /** Usage through the Mac's sign-in, or null when this PC has to use its own. */
  private async readShared(id: UsageProviderID): Promise<UsageSnapshot | null> {
    const s = this.shared[id], now = Date.now();
    if (!s) return null;
    const waiting = emptySnapshot(id, 'stale', 'Updates the next time your Mac is nearby.', now);
    if (!usable(s, now)) return waiting;
    const r = id === 'claude' ? await fetchClaudeUsage(s.token)
      : id === 'codex' ? await fetchCodexUsage(s.token, s.account ?? null)
        : await fetchCursorUsage(s.token);
    if (!r.ok) return waiting;
    const json = await r.json();
    return id === 'claude' ? claudeSnapshot(json, now, now) : (id === 'codex' ? codexSnapshotFromAPI(json, now) : cursorSnapshotFromAPI(json, now)) ?? waiting;
  }

  /** Stops BOO reading this provider. The provider's own sign-in is left alone, so nothing else is signed out. */
  disconnect(id: UsageProviderID) {
    this.connecting.delete(id);
    this.setEnabled(id, false);
    delete this.snapshots[id];
    this.onChange();
  }
}

/** This PC's own sign-in, from its files alone (no CLI is started to find out). */
function hasOwn(id: UsageProviderID): boolean {
  if (id === 'claude') return /"claudeAiOauth"/.test(readFile(claudeCredentialsPath()) ?? '');
  if (id === 'codex') return !!codexAuthFromFile(readFile(path.join(codexHome(), 'auth.json')) ?? '');
  return hasCursorSession();
}

function claudeExpiry(json: string): number | null {
  try { const e = JSON.parse(json).claudeAiOauth?.expiresAt; return typeof e === 'number' ? e : null; } catch { return null; }
}

const NAME: Record<UsageProviderID, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor' };
const CLI: Record<UsageProviderID, string> = { claude: 'claude', codex: 'codex', cursor: 'cursor-agent' };
const LOGIN: Record<UsageProviderID, string> = { claude: 'auth login', codex: 'login', cursor: 'login' };

function home(): string { return os.homedir(); }
export function claudeCredentialsPath(): string {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(home(), '.claude');
  return path.join(dir, '.credentials.json');
}
function codexHome(): string { return process.env.CODEX_HOME || path.join(home(), '.codex'); }

/** Known install locations first (an app started from the Start menu often lacks these on PATH), then PATH. */
export async function findCLI(name: string): Promise<string | null> {
  const appData = process.env.APPDATA ?? path.join(home(), 'AppData', 'Roaming');
  const local = process.env.LOCALAPPDATA ?? path.join(home(), 'AppData', 'Local');
  const known = [
    path.join(home(), '.local', 'bin', `${name}.exe`), // Claude Code's native installer
    path.join(appData, 'npm', `${name}.cmd`), // npm install -g
    path.join(local, 'Programs', name, `${name}.exe`),
    path.join(home(), '.bun', 'bin', `${name}.exe`),
    path.join(local, 'pnpm', `${name}.cmd`),
  ];
  for (const k of known) if (fs.existsSync(k)) return k;
  return new Promise((resolve) => {
    execFile('where.exe', [name], { windowsHide: true, timeout: 5000 }, (err, out) => {
      if (err) return resolve(null);
      const lines = String(out).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      resolve(lines.find((l) => /\.(exe|cmd)$/i.test(l)) ?? lines[0] ?? null);
    });
  });
}

function run(file: string, args: string[], timeout = 15_000, cwd?: string): Promise<{ code: number; out: string } | null> {
  return new Promise((resolve) => {
    // .cmd shims need a shell; the arguments here are fixed, never user text.
    const isCmd = /\.cmd$/i.test(file);
    const child = spawn(isCmd ? 'cmd.exe' : file, isCmd ? ['/d', '/s', '/c', `""${file}" ${args.join(' ')}"`] : args, { windowsHide: true, windowsVerbatimArguments: isCmd, cwd });
    let out = '';
    const t = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => { clearTimeout(t); resolve(null); });
    child.on('close', (code) => { clearTimeout(t); resolve({ code: code ?? 1, out }); });
  });
}

function readFile(p: string): string | null {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

/** The provider's own credentials are on disk (checked first, no CLI needed), or its CLI confirms the login. */
async function authorized(id: UsageProviderID): Promise<boolean> {
  if (id === 'claude') {
    const json = readFile(claudeCredentialsPath());
    if (json && /"claudeAiOauth"\s*:\s*\{[^}]*"accessToken"/.test(json)) return true;
    const cli = await findCLI('claude');
    if (!cli) return false;
    const r = await run(cli, ['auth', 'status']);
    try {
      const o = JSON.parse(r?.out ?? '');
      return !!o.loggedIn && (o.authMethod ?? 'claude.ai') === 'claude.ai'; // API-key logins have no subscription limits
    } catch { return false; }
  }
  if (id === 'codex') {
    const json = readFile(path.join(codexHome(), 'auth.json'));
    if (json && codexAuthFromFile(json)) return true;
    const cli = await findCLI('codex');
    return !!cli && (await run(cli, ['login', 'status']))?.code === 0;
  }
  if (await readCursorAccessToken()) return true;
  const cli = await findCLI('cursor-agent');
  if (!cli) return false;
  const text = ((await run(cli, ['status']))?.out ?? '').toLowerCase();
  return text.includes('logged in') && !text.includes('not logged in');
}

async function detect(id: UsageProviderID): Promise<ProviderConnectState> {
  if (await authorized(id)) return 'connected';
  if (id === 'cursor') return (await findCLI('cursor-agent')) || fs.existsSync(cursorAppPath()) ? 'signedOut' : 'notInstalled';
  return (await findCLI(CLI[id])) ? 'signedOut' : 'notInstalled';
}

function cursorAppPath(): string {
  return path.join(process.env.LOCALAPPDATA ?? path.join(home(), 'AppData', 'Local'), 'Programs', 'cursor', 'Cursor.exe');
}

/** How to install a CLI that is missing: a command to run in PowerShell, or a page to open. */
async function installPlan(id: UsageProviderID): Promise<{ command?: string; url: string }> {
  if (id === 'claude') {
    // Anthropic's official Windows installer, then the sign-in, in the same window.
    return { command: `irm https://claude.ai/install.ps1 | iex; & "$env:USERPROFILE\\.local\\bin\\claude.exe" auth login`, url: 'https://claude.com/product/claude-code' };
  }
  const npm = await findCLI('npm');
  return npm
    ? { command: `npm install -g @openai/codex; & "$env:APPDATA\\npm\\codex.cmd" login`, url: 'https://developers.openai.com/codex/cli' }
    : { url: 'https://developers.openai.com/codex/cli' };
}

/** A visible PowerShell window, so the user sees exactly what runs. It stays open for the sign-in. */
function openTerminal(command: string, banner: string) {
  const script = `$Host.UI.RawUI.WindowTitle = '${banner.replace(/'/g, "''")}'; Write-Host '${banner.replace(/'/g, "''")}' -ForegroundColor Magenta; ${command}`;
  spawn('cmd.exe', ['/d', '/c', 'start', '""', 'powershell.exe', '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    detached: true, stdio: 'ignore', windowsHide: false,
  }).unref();
}

// ---------------- reading usage ----------------

async function read(id: UsageProviderID): Promise<UsageSnapshot | null> {
  const now = Date.now();
  if (id === 'claude') return readClaude(now);
  if (id === 'codex') return (await readCodexAPI(now)) ?? readCodexLogs(now);
  return readCursor(now);
}

let lastRenewal = 0;

/**
 * Claude Code renews its sign-in only while it runs, so after a few idle hours the stored token has expired. `/usage` is a
 * local command (no model call, no usage spent) that makes Claude Code renew and save it. At most every 10 minutes,
 * since it starts a process.
 */
async function renewedClaudeToken(): Promise<string | null> {
  if (Date.now() - lastRenewal < 600_000) return null;
  const cli = await findCLI('claude');
  if (!cli) return null;
  lastRenewal = Date.now();
  await run(cli, ['-p', '/usage'], 60_000, os.tmpdir()); // a neutral folder: no project settings are loaded
  const json = readFile(claudeCredentialsPath());
  return json ? claudeTokenFromCredentials(json, Date.now()) : null;
}

const fetchClaudeUsage = (token: string) => fetch('https://api.anthropic.com/api/oauth/usage', {
  headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
  signal: AbortSignal.timeout(15_000),
});

async function readClaude(now: number): Promise<UsageSnapshot | null> {
  const json = readFile(claudeCredentialsPath());
  if (!json) return emptySnapshot('claude', 'setupRequired', 'Press Connect to sign in to Claude Code.', now);
  const token = claudeTokenFromCredentials(json, now) ?? (await renewedClaudeToken());
  if (!token) return emptySnapshot('claude', 'stale', 'Updates the next time Claude Code runs.', now);
  let resp: Response;
  try {
    resp = await fetchClaudeUsage(token);
    // A token can be rejected before its stated expiry (renewed elsewhere, revoked): renew once and retry.
    if (resp.status === 401 || resp.status === 403) {
      const fresh = await renewedClaudeToken();
      if (fresh && fresh !== token) resp = await fetchClaudeUsage(fresh);
    }
  } catch {
    return null; // offline: keep the last good snapshot
  }
  if (resp.status === 401 || resp.status === 403) return emptySnapshot('claude', 'stale', 'Updates the next time Claude Code runs.', now);
  if (!resp.ok) return emptySnapshot('claude', 'unavailable', `Claude usage is unavailable right now (HTTP ${resp.status}).`, now);
  try { return claudeSnapshot(await resp.json(), now, now); } catch { return emptySnapshot('claude', 'unavailable', 'Claude returned an unexpected response.', now); }
}

const fetchCodexUsage = (token: string, account: string | null) => fetch('https://chatgpt.com/backend-api/wham/usage', {
  headers: { Authorization: `Bearer ${token}`, ...(account ? { 'ChatGPT-Account-Id': account } : {}) },
  signal: AbortSignal.timeout(15_000),
});

const fetchCursorUsage = (cookie: string) => fetch('https://cursor.com/api/usage-summary', { headers: { Cookie: `WorkosCursorSessionToken=${cookie}` }, signal: AbortSignal.timeout(15_000) });

/** Account usage endpoint first: exact and current. */
async function readCodexAPI(now: number): Promise<UsageSnapshot | null> {
  const json = readFile(path.join(codexHome(), 'auth.json'));
  const auth = json ? codexAuthFromFile(json) : null;
  if (!auth) return null;
  try {
    const r = await fetchCodexUsage(auth.access, auth.account);
    return r.ok ? codexSnapshotFromAPI(await r.json(), now) : null;
  } catch {
    return null;
  }
}

/** The offline fallback: the newest rate-limit snapshot in the local session logs. */
function readCodexLogs(now: number): UsageSnapshot {
  const dir = path.join(codexHome(), 'sessions');
  if (!fs.existsSync(dir)) return emptySnapshot('codex', 'unavailable', 'No Codex usage yet. Use Codex once and the meter fills in.', now);
  for (const file of newestRollouts(dir, 8)) {
    try {
      const snap = codexSnapshotFromTail(tail(file, 2_000_000), fs.statSync(file).mtimeMs, now);
      if (snap) return snap;
    } catch { /* unreadable file, try the next */ }
  }
  return emptySnapshot('codex', 'unavailable', 'No Codex limits reported yet.', now);
}

async function readCursor(now: number): Promise<UsageSnapshot | null> {
  const token = await readCursorAccessToken();
  const c = token ? cursorCookie(token, now) : null;
  // Without the app session (only the CLI), Cursor shares no usage: the meter links to the dashboard instead.
  if (!c) return emptySnapshot('cursor', 'unavailable', 'Open the Cursor app once so BOO can read your plan usage.', now);
  try {
    const r = await fetchCursorUsage(c.cookie);
    if (!r.ok) return emptySnapshot('cursor', 'unavailable', 'Cursor did not share usage right now.', now);
    return cursorSnapshotFromAPI(await r.json(), now) ?? emptySnapshot('cursor', 'unavailable', 'Cursor did not share usage right now.', now);
  } catch {
    return null;
  }
}

/** Date-ordered layout YYYY/MM/DD/rollout-*.jsonl, so name order is time order. */
function newestRollouts(root: string, limit: number): string[] {
  const kids = (d: string) => { try { return fs.readdirSync(d).sort().reverse().map((n) => path.join(d, n)); } catch { return []; } };
  const out: string[] = [];
  for (const y of kids(root)) for (const m of kids(y)) for (const d of kids(m)) {
    for (const f of kids(d)) { if (f.endsWith('.jsonl')) { out.push(f); if (out.length >= limit) return out; } }
  }
  return out;
}

function tail(file: string, bytes: number): string {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}
