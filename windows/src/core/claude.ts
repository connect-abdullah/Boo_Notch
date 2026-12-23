import type { ClaudeAlert, ClaudeRequest, ClaudeTask } from '../shared/types';

/**
 * Claude Code sessions, as its hooks report them (port of ClaudeTasks.swift; keep the two in step).
 * Format: https://code.claude.com/docs/en/hooks
 */
export interface HookInput {
  hook_event_name?: string;
  session_id?: string;
  transcript_path?: string;
  cwd?: string;
  prompt?: string;
  tool_name?: string;
  tool_input?: unknown;
  permission_suggestions?: unknown;
  last_assistant_message?: string;
  background_tasks?: unknown;
}

/** A finished task stays listed this long. */
export const DONE_FOR = 30 * 60_000;
/** How long "Claude finished" stays on the pill. */
export const FLASH_MS = 7000;
const DETAIL_MAX = 4000;

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Text from a session is shown next to Allow: nothing in it may hide or reorder the rest. */
export const plain = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');

/** The first line of what was asked, without the context an editor adds. Empty when no person typed it. */
export function promptTitle(prompt: string): string {
  const own = prompt
    .replace(/<(ide_[a-z_]+|system-reminder|task-notification)[^>]*>[\s\S]*?(<\/\1>|$)/g, '')
    .replace(/<\/?pasted_content[^>]*>/g, '');
  return plain(own).trim().split('\n')[0].slice(0, 200);
}

/** What the tool would do, in one word and the text that matters. */
export function describe(tool: string, input: unknown): { verb: string; detail: string } {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const verbs: Record<string, [string, string]> = {
    Bash: ['Run', 'command'], PowerShell: ['Run', 'command'], Monitor: ['Run', 'command'], Edit: ['Edit', 'file_path'], Write: ['Write', 'file_path'],
    Read: ['Read', 'file_path'], NotebookEdit: ['Edit', 'notebook_path'], WebFetch: ['Open', 'url'], WebSearch: ['Search', 'query'],
  };
  const known = Object.hasOwn(verbs, tool) ? verbs[tool] : undefined;
  let detail = known ? str(i[known[1]]) : '';
  const verb = detail ? known![0] : tool.replace(/^mcp__/, '').replace(/__/g, ' › ');
  if (!detail) detail = Object.keys(i).length ? JSON.stringify(i) : '';
  detail = plain(detail).trim();
  if (detail.length > DETAIL_MAX) detail = `${detail.slice(0, DETAIL_MAX)}\n… ${detail.length - DETAIL_MAX} more characters. Read them in Claude before you allow this.`;
  return { verb: plain(verb), detail };
}

type Suggestion = { type?: string; behavior?: string; rules?: { toolName?: string; ruleContent?: string }[]; directories?: string[] };

/** The part of Claude's own suggestions behind "Always allow": rules and folders, never a change of permission mode. */
export function alwaysOptions(suggestions: unknown): { label: string; updates: unknown[] } | null {
  const updates = (Array.isArray(suggestions) ? suggestions as Suggestion[] : [])
    .filter((s) => (s?.type === 'addRules' && s.behavior === 'allow' && Array.isArray(s.rules)) || (s?.type === 'addDirectories' && Array.isArray(s.directories)));
  const names = updates.flatMap((s) => s.type === 'addRules' ? s.rules!.map((r) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : str(r.toolName))) : s.directories!.map((d) => `files in ${d}`));
  return names.length ? { label: plain(names.join(', ')), updates } : null;
}

export type Answer = 'allow' | 'always' | 'deny';

/** The hook's reply for an answer given in BOO. */
export function decision(answer: Answer, suggestions: unknown): object {
  const d = answer === 'deny' ? { behavior: 'deny', message: 'The user denied this from BOO.' }
    : answer === 'always' ? { behavior: 'allow', updatedPermissions: alwaysOptions(suggestions)?.updates ?? [] }
    : { behavior: 'allow' };
  return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: d } };
}

/** These need an answer typed or picked in Claude itself, so BOO only points to them. */
const ASKS: Record<string, string> = { AskUserQuestion: 'Claude has a question for you', ExitPlanMode: 'A plan is ready for you to read' };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a session is waiting on, with what the hook needs to match and answer it. */
export interface Pending extends ClaudeRequest { taskID: string; input: unknown; suggestions: unknown }

/** Everything known about running sessions. `hook` returns what to tell the user, if anything, and what no longer needs an answer. */
export class ClaudeBoard {
  tasks: ClaudeTask[] = [];
  pending: Pending[] = [];
  readonly transcripts = new Map<string, string>();

  private upsert(id: string, m: HookInput, now: number): ClaudeTask {
    if (m.transcript_path) this.transcripts.set(id, m.transcript_path);
    const folder = plain(str(m.cwd).split(/[\\/]/).filter(Boolean).pop() ?? '');
    let t = this.tasks.find((x) => x.id === id);
    if (!t) { t = { id, title: folder || 'Claude Code', folder, state: 'running', since: now, note: '', requests: [] }; this.tasks.push(t); }
    return t;
  }

  hook(m: HookInput, requestID: string, now: number): { alert?: ClaudeAlert; hold?: boolean } {
    const id = str(m.session_id);
    if (!id) return {};
    const alert = (kind: ClaudeAlert['kind'], t: ClaudeTask): ClaudeAlert => ({ kind, taskID: t.id, title: t.title, folder: t.folder, note: t.note, at: now });
    switch (m.hook_event_name) {
      case 'UserPromptSubmit': {
        const known = this.tasks.some((x) => x.id === id);
        const t = this.upsert(id, m, now);
        const title = promptTitle(str(m.prompt));
        if (title) t.title = title;
        // A background agent reporting back continues the same task: only a new prompt restarts its clock.
        if (title || !known || t.state !== 'running') t.since = now;
        this.set(t, 'running', '');
        return {};
      }
      case 'PermissionRequest': {
        const t = this.upsert(id, m, now);
        const tool = str(m.tool_name);
        if (Object.hasOwn(ASKS, tool)) { this.set(t, 'waiting', ASKS[tool]); return { alert: alert('question', t) }; }
        t.note = '';
        const { verb, detail } = describe(tool, m.tool_input);
        this.pending.push({ id: requestID, taskID: id, tool, verb, detail, always: alwaysOptions(m.permission_suggestions)?.label ?? null, input: m.tool_input, suggestions: m.permission_suggestions });
        this.refresh(t);
        return { hold: true };
      }
      case 'PostToolUse': case 'PostToolUseFailure': {
        // It ran, so it was answered in Claude itself.
        const t = this.tasks.find((x) => x.id === id);
        if (!t) return {};
        const done = this.pending.find((p) => p.taskID === id && p.tool === m.tool_name && same(p.input, m.tool_input));
        if (done) this.drop(done.id);
        else if (t.state === 'waiting' && !t.requests.length) this.set(t, 'running', ''); // the question or plan was dealt with
        return {};
      }
      case 'Stop': {
        const t = this.upsert(id, m, now);
        this.dropAll(id);
        // Its agents are still working and will wake it up: not done yet. (A background shell may run forever, so it doesn't count.)
        const busy = (Array.isArray(m.background_tasks) ? m.background_tasks : []).some((b) => ['subagent', 'workflow', 'teammate'].includes(b?.type));
        if (busy) { this.set(t, 'running', ''); return {}; }
        t.since = now;
        this.set(t, 'done', plain(str(m.last_assistant_message)).trim().slice(0, 300));
        return { alert: alert('done', t) };
      }
      case 'StopFailure': {
        const t = this.upsert(id, m, now);
        this.dropAll(id);
        t.since = now;
        this.set(t, 'failed', plain(str(m.last_assistant_message)).trim().slice(0, 300));
        return { alert: alert('failed', t) };
      }
      case 'SessionEnd': this.remove(id); return {};
      default: return {};
    }
  }

  private set(t: ClaudeTask, state: ClaudeTask['state'], note: string) { t.state = state; t.note = note; this.refresh(t); }

  /** Keeps a task's requests and state in line with what is pending. */
  private refresh(t: ClaudeTask) {
    t.requests = this.pending.filter((p) => p.taskID === t.id).map(({ id, tool, verb, detail, always }) => ({ id, tool, verb, detail, always }));
    if (t.requests.length) t.state = 'waiting';
    else if (t.state === 'waiting' && !t.note) t.state = 'running';
  }

  /** Forgets a request: answered here, answered in Claude, or its session hung up. */
  drop(requestID: string): Pending | undefined {
    const p = this.pending.find((x) => x.id === requestID);
    if (!p) return undefined;
    this.pending = this.pending.filter((x) => x !== p);
    const t = this.tasks.find((x) => x.id === p.taskID);
    if (t) this.refresh(t);
    return p;
  }

  private dropAll(id: string) { this.pending = this.pending.filter((p) => p.taskID !== id); }

  remove(id: string) {
    this.dropAll(id);
    this.transcripts.delete(id);
    this.tasks = this.tasks.filter((t) => t.id !== id);
  }

  /** Newest first, with the ones that need the user on top. Old finished ones go. */
  view(now: number): ClaudeTask[] {
    for (const t of this.tasks) if ((t.state === 'done' || t.state === 'failed') && now - t.since > DONE_FOR) this.remove(t.id);
    const rank = { waiting: 0, running: 1, failed: 2, done: 2 };
    return [...this.tasks].sort((a, b) => rank[a.state] - rank[b.state] || b.since - a.since);
  }
}

/**
 * True when the end of a transcript shows the turn was interrupted after `since`. Esc runs no hook that every
 * version of Claude Code knows, and one it doesn't know makes older versions open with a warning.
 */
export function wasInterrupted(tail: string, since: number): boolean {
  for (const line of tail.split('\n').reverse()) {
    let e: { type?: string; timestamp?: string; message?: unknown };
    try { e = JSON.parse(line); } catch { continue; } // the first line of a tail is cut
    if (e?.type !== 'user' && e?.type !== 'assistant') continue;
    return e.type === 'user' && Date.parse(e.timestamp ?? '') > since && JSON.stringify(e.message ?? '').includes('[Request interrupted by user');
  }
  return false;
}

// ---------- Claude Code's settings.json ----------

/** Every hook BOO adds names this file, which is how it finds its own again. */
export const HOOK_FILE = 'claude-hook.curl';
const EVENTS = ['UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'StopFailure', 'SessionEnd'];
/** Claude Code waits this long for an answer from BOO; its own prompt is on screen all along. */
export const ANSWER_SECONDS = 3600;

type Handler = { type: string; command?: string; timeout?: number; async?: boolean };
const isOurs = (h: Handler) => str(h?.command).includes(HOOK_FILE);

/**
 * settings.json with BOO's hooks (`command`) or without them (null). Everything else keeps its place.
 * Throws when the file isn't a JSON object, so it is never overwritten.
 */
export function withHooks(text: string, command: string | null): string {
  const root = text.trim() ? JSON.parse(text.replace(/^\ufeff/, '')) : {};
  if (!root || typeof root !== 'object' || Array.isArray(root)) throw new Error('not an object');
  const hooks = root.hooks ?? {};
  if (typeof hooks !== 'object' || Array.isArray(hooks)) throw new Error('hooks is not an object');
  for (const event of Object.keys(hooks)) {
    if (!Array.isArray(hooks[event])) continue;
    const mine = (g: { hooks?: Handler[] }) => Array.isArray(g?.hooks) && g.hooks.some(isOurs);
    if (!hooks[event].some(mine)) continue;
    hooks[event] = hooks[event].map((g: { hooks: Handler[] }) => (mine(g) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) } : g)).filter((g: { hooks?: Handler[] }) => !Array.isArray(g?.hooks) || g.hooks.length);
    if (!hooks[event].length) delete hooks[event];
  }
  if (command) {
    for (const event of EVENTS) {
      const h: Handler = { type: 'command', command, timeout: event === 'PermissionRequest' ? ANSWER_SECONDS : 5 };
      if (event.startsWith('PostToolUse')) h.async = true; // runs on every tool call, so Claude never waits for it
      hooks[event] = [...(hooks[event] ?? []), { hooks: [h] }];
    }
  }
  if (Object.keys(hooks).length) root.hooks = hooks; else delete root.hooks;
  return `${JSON.stringify(root, null, 2)}\n`;
}

export const hasHooks = (text: string) => text.includes(HOOK_FILE);

/**
 * The hook on Windows. Claude Code runs it in Git Bash, or in PowerShell on a PC without Git, and this line means the same in
 * both. `$env:X` is "" + ":X" in bash and the value in PowerShell; the part before ":" is read. It always exits 0, so
 * Claude carries on as usual while BOO is closed.
 */
export const windowsCommand = (curlFile: string) =>
  `curl.exe -q -K "${curlFile.replace(/\\/g, '/')}" -H "X-Boo-Entry: $CLAUDE_CODE_ENTRYPOINT$env:CLAUDE_CODE_ENTRYPOINT"; exit 0`;

/** Where the hook sends what Claude Code tells it, and the token that proves it comes from this user's own hook. */
export const curlConfig = (port: number, token: string) =>
  [`url = "http://127.0.0.1:${port}/claude"`, `header = "X-Boo-Token: ${token}"`, 'header = "Content-Type: application/json"', 'header = "Expect:"',
    'data-binary = "@-"', 'noproxy = "*"', 'silent', 'fail', ''].join('\n');

/** Runs started by a script or an SDK (`claude -p`) have nobody waiting for them: they never show, and are never held up. */
export const isScripted = (entry: string) => entry.split(':')[0].startsWith('sdk-');
