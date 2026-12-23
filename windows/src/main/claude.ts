import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { ClaudeAlert, ClaudeView } from '../shared/types';
import {
  ANSWER_SECONDS, ClaudeBoard, curlConfig, decision, FLASH_MS, hasHooks, HOOK_FILE, isScripted, wasInterrupted, windowsCommand, withHooks,
  type Answer, type HookInput,
} from '../core/claude';

const MAX_BODY = 8 * 1024 * 1024;

/**
 * Running Claude Code sessions (port of ClaudeService.swift). A hook in Claude Code's own settings, added only when the user
 * connects, posts what happens to a server on 127.0.0.1. A permission request stays open until it is answered here or in Claude.
 */
export class ClaudeService {
  private board = new ClaudeBoard();
  private waiting = new Map<string, http.ServerResponse>();
  private server: http.Server | null = null;
  private token = '';
  private connected = false;
  private error: string | null = null;
  private flash: ClaudeAlert | null = null;
  private dismissed = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private readonly curlFile: string;
  private readonly configDir: string;

  constructor(
    dataDir: string,
    private changed: () => void,
    private onAlert: (a: ClaudeAlert) => void,
    configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'),
    private command = windowsCommand,
  ) {
    this.curlFile = path.join(dataDir, HOOK_FILE);
    this.configDir = configDir;
  }

  private get settings() { return path.join(this.configDir, 'settings.json'); }

  get view(): ClaudeView {
    return { connected: this.connected, error: this.error, tasks: this.board.view(Date.now()), alert: this.alert() };
  }

  /** What the pill shows: the oldest unanswered request, or for a few seconds that a task finished. */
  private alert(): ClaudeAlert | null {
    const p = this.board.pending.find((x) => !this.dismissed.has(x.id));
    const t = p && this.board.tasks.find((x) => x.id === p.taskID);
    if (p && t) return { kind: 'permission', taskID: t.id, title: t.title, folder: t.folder, note: '', at: 0, request: t.requests.find((r) => r.id === p.id) };
    return this.flash;
  }

  // ---------- connecting ----------

  /** BOO's hooks in settings.json are what "connected" means, so removing them by hand disconnects too. */
  async start() {
    let text = '';
    try { text = fs.readFileSync(this.settings, 'utf8'); } catch { /* no Claude Code here, or no settings yet */ }
    if (hasHooks(text)) await this.connect();
  }

  async connect() {
    this.error = null;
    try {
      if (!fs.existsSync(this.configDir)) throw new Error('Claude Code isn’t set up on this computer yet.');
      await this.listen();
      this.write(this.command(this.curlFile));
      this.connected = true;
    } catch (e) {
      this.error = e instanceof SyntaxError || /not an? object/.test(String(e)) ? 'Claude Code’s settings.json isn’t valid JSON, so BOO left it alone.' : (e as Error).message;
      this.stop();
    }
    this.changed();
  }

  disconnect() {
    this.error = null;
    try { if (hasHooks(fs.readFileSync(this.settings, 'utf8'))) this.write(null); } catch (e) {
      // Without the hook file the leftover hooks do nothing.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.error = 'BOO couldn’t change Claude Code’s settings.json. Its hooks there do nothing now.';
    }
    this.stop();
    this.changed();
  }

  private write(command: string | null) {
    // A settings file kept elsewhere and linked here stays a link.
    const file = fs.existsSync(this.settings) ? fs.realpathSync(this.settings) : this.settings;
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const after = withHooks(before, command);
    if (after === before) return;
    if (before && !hasHooks(before)) fs.copyFileSync(file, `${file}.boo-backup`);
    const tmp = `${file}.boo-tmp`;
    fs.writeFileSync(tmp, after, { mode: before ? fs.statSync(file).mode : 0o600 });
    fs.renameSync(tmp, file);
  }

  /** Quitting, or disconnected: sessions that wait for an answer fall back to Claude's own prompt. */
  stop() {
    this.connected = false;
    fs.rmSync(this.curlFile, { force: true });
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const r of this.waiting.values()) r.end();
    this.waiting.clear();
    this.server?.close();
    this.server = null;
    this.board = new ClaudeBoard();
    this.flash = null;
  }

  private async listen() {
    if (this.server) return;
    this.token = crypto.randomBytes(24).toString('hex');
    const server = http.createServer((q, s) => this.receive(q, s));
    server.requestTimeout = 30_000; // for reading a request; an unanswered one may stay open far longer
    await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
    this.server = server;
    fs.mkdirSync(path.dirname(this.curlFile), { recursive: true });
    fs.writeFileSync(this.curlFile, curlConfig((server.address() as { port: number }).port, this.token), { mode: 0o600 });
    this.timer = setInterval(() => this.prune(), 10_000);
  }

  // ---------- hooks ----------

  private receive(q: http.IncomingMessage, s: http.ServerResponse) {
    const given = Buffer.from(String(q.headers['x-boo-token'] ?? '')), own = Buffer.from(this.token);
    if (q.method !== 'POST' || given.length !== own.length || !crypto.timingSafeEqual(given, own)) { s.writeHead(403).end(); q.resume(); return; }
    const parts: Buffer[] = [];
    let size = 0;
    q.on('data', (d: Buffer) => { size += d.length; if (size > MAX_BODY) q.destroy(); else parts.push(d); });
    q.on('end', () => {
      let m: HookInput;
      try { m = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { s.end(); return; }
      if (!m || typeof m !== 'object' || isScripted(String(q.headers['x-boo-entry'] ?? ''))) { s.end(); return; }
      this.handle(m, s);
    });
    q.on('error', () => s.destroy());
  }

  private handle(m: HookInput, s: http.ServerResponse) {
    const id = crypto.randomUUID();
    const { alert, hold } = this.board.hook(m, id, Date.now());
    if (hold) {
      this.waiting.set(id, s);
      // Answered or cancelled in Claude, or its terminal closed.
      s.on('close', () => { if (this.waiting.delete(id)) { this.board.drop(id); this.changed(); } });
      // Just before Claude Code would give up on the hook.
      setTimeout(() => this.release(id), (ANSWER_SECONDS - 60) * 1000).unref();
      const a = this.alert();
      if (a) this.onAlert(a);
    } else {
      s.end();
    }
    this.settle();
    if (alert) this.show(alert);
    this.changed();
  }

  /** Lets go of every hook whose request the board no longer has. */
  private settle() {
    const open = new Set(this.board.pending.map((p) => p.id));
    for (const id of [...this.waiting.keys()]) if (!open.has(id)) this.release(id);
    for (const id of this.dismissed) if (!open.has(id)) this.dismissed.delete(id);
  }

  private release(id: string, body?: object) {
    const s = this.waiting.get(id);
    this.waiting.delete(id);
    this.board.drop(id);
    if (s) { if (body) s.setHeader('content-type', 'application/json'); s.end(body ? JSON.stringify(body) : undefined); }
  }

  private show(a: ClaudeAlert) {
    this.flash = a;
    this.onAlert(a);
    setTimeout(() => { if (this.flash === a) { this.flash = null; this.changed(); } }, FLASH_MS);
  }

  answer(requestID: string, answer: Answer) {
    const p = this.board.pending.find((x) => x.id === requestID);
    if (!p || !['allow', 'always', 'deny'].includes(answer)) return;
    this.release(requestID, decision(answer, p.suggestions));
    this.settle();
    this.changed();
  }

  /** Takes the alert off the pill. A request stays in the tab. */
  dismiss() {
    const a = this.alert();
    if (a?.request) this.dismissed.add(a.request.id); else this.flash = null;
    this.changed();
  }

  remove(taskID: string) { this.board.remove(taskID); this.settle(); this.changed(); }

  /** Rows whose session was interrupted, or closed without saying so. */
  private prune() {
    const now = Date.now();
    let gone = false;
    for (const t of [...this.board.tasks]) {
      if (t.state === 'done' || t.state === 'failed' || t.requests.length) continue;
      const file = this.board.transcripts.get(t.id);
      try {
        const { size, mtimeMs } = fs.statSync(file ?? '');
        const from = Math.max(0, size - 65_536), b = Buffer.alloc(size - from), fd = fs.openSync(file!, 'r');
        try { fs.readSync(fd, b, 0, b.length, from); } finally { fs.closeSync(fd); }
        // shortcut: one command that runs silently for over an hour also leaves the list; its "finished" still comes.
        if (wasInterrupted(b.toString('utf8'), t.since) || now - Math.max(mtimeMs, t.since) > 3600_000) { this.board.remove(t.id); gone = true; }
      } catch { if (now - t.since > 3600_000) { this.board.remove(t.id); gone = true; } }
    }
    if (gone) { this.settle(); this.changed(); }
  }
}
