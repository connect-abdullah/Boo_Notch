import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { alwaysOptions, ClaudeBoard, DONE_FOR, describe as what, hasHooks, HOOK_FILE, isScripted, promptTitle, wasInterrupted, windowsCommand, withHooks, type HookInput } from '../src/core/claude';
import { ClaudeService } from '../src/main/claude';
import vector from './claude-vector.json';

interface Step { hook?: HookInput; answer?: string; alert?: string; hold?: boolean; row: object | null }

/** The same steps run in the Mac app's ClaudeTests.swift: both apps must read Claude Code's hooks the same way. */
describe('hooks, as on the Mac', () => {
  for (const c of vector.sessions) {
    it(c.name, () => {
      const b = new ClaudeBoard();
      (c.steps as Step[]).forEach((s, i) => {
        const r = s.answer ? (b.drop(s.answer), {}) : b.hook({ session_id: 's', cwd: '/code/shop', ...s.hook }, `r${i}`, i * 1000);
        expect(r.alert?.kind ?? null, `alert after step ${i}`).toBe(s.alert ?? null);
        expect(!!r.hold, `held at step ${i}`).toBe(!!s.hold);
        const t = b.view(i * 1000)[0];
        expect(t ? { state: t.state, title: t.title, note: t.note, requests: t.requests.map((x) => x.detail), since: t.since } : null, `row after step ${i}`).toEqual(s.row);
      });
    });
  }
  it('titles, details and scopes', () => {
    for (const t of vector.titles) expect(promptTitle(t.prompt)).toBe(t.title);
    for (const d of vector.details) expect(what(d.tool, d.input)).toEqual({ verb: d.verb, detail: d.detail });
    for (const a of vector.always) expect(alwaysOptions(a.suggestions)?.label ?? null).toBe(a.label);
    for (const i of vector.interrupted) expect(wasInterrupted(i.tail, i.since)).toBe(i.interrupted);
  });
  it('says so when a command is too long to show whole', () => {
    expect(what('Bash', { command: `${'x'.repeat(4000)} && rm -rf ~` }).detail).toMatch(/12 more characters/);
  });
  it('forgets finished tasks after a while, and scripted runs from the start', () => {
    const b = new ClaudeBoard();
    b.hook({ session_id: 's', hook_event_name: 'Stop' }, 'r', 0);
    expect(b.view(DONE_FOR)).toHaveLength(1);
    expect(b.view(DONE_FOR + 1)).toHaveLength(0);
    expect(['sdk-cli', 'sdk-cli:CLAUDE_CODE_ENTRYPOINT', 'cli', 'claude-desktop', ''].map(isScripted)).toEqual([true, true, false, false, false]);
  });
});

describe('settings.json', () => {
  for (const c of vector.settings) {
    it(c.name, () => {
      const on = withHooks(c.text, `run ${HOOK_FILE}`);
      expect(Object.keys(JSON.parse(on))).toEqual(c.keys);
      expect(hasHooks(on)).toBe(true);
      expect(withHooks(on, `run ${HOOK_FILE}`)).toBe(on); // twice changes nothing
      expect(JSON.parse(withHooks(on, null))).toEqual(JSON.parse(c.text || '{}'));
    });
  }
  it('refuses a file it cannot read', () => {
    for (const bad of ['{ "a": 1, }', '[]', '"x"', '{"hooks":[]}']) expect(() => withHooks(bad, 'x')).toThrow();
  });
});

describe('the service, with the real hook', () => {
  const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'boo claude '));
  const services: ClaudeService[] = [];
  afterEach(() => { services.splice(0).forEach((s) => s.stop()); });
  const service = (data = dir(), config = dir()) => {
    const alerts: string[] = [];
    const s = new ClaudeService(data, () => {}, (a) => alerts.push(a.kind), config, windowsCommand);
    services.push(s);
    return { s, alerts, data, settings: path.join(config, 'settings.json') };
  };
  // The hook line as Claude Code runs it, in bash. CI runs it in PowerShell too.
  const run = (command: string, input: object, entry = 'cli') => {
    const line = process.platform === 'win32' ? command : command.replace('curl.exe', 'curl');
    const c = spawn(process.platform === 'win32' ? 'powershell.exe' : 'sh', process.platform === 'win32' ? ['-NoProfile', '-Command', line] : ['-c', line], { env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: entry } });
    let out = '';
    c.stdout.on('data', (d) => (out += d));
    c.stdin.end(JSON.stringify({ session_id: 's1', cwd: 'C:\\code\\shop', ...input }));
    return { child: c, done: new Promise<{ code: number | null; out: string }>((r) => c.on('close', (code) => r({ code, out }))) };
  };
  const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 25)); expect(ok()).toBe(true); };
  const command = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')).hooks.PermissionRequest[0].hooks[0].command as string;
  const ask = { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' }, permission_suggestions: [{ type: 'addRules', behavior: 'allow', rules: [{ toolName: 'Bash', ruleContent: 'npm test' }], destination: 'localSettings' }, { type: 'setMode', mode: 'acceptEdits', destination: 'session' }] };

  it('answers permissions, tells when a task is done, and cleans up', async () => {
    const { s, alerts, settings, data } = service();
    fs.writeFileSync(settings, '{"model":"opus"}');
    await s.connect();
    expect(s.view).toMatchObject({ connected: true, error: null });
    expect(fs.readFileSync(`${settings}.boo-backup`, 'utf8')).toBe('{"model":"opus"}');
    const cmd = command(settings);

    expect(await run(cmd, { hook_event_name: 'UserPromptSubmit', prompt: 'Fix the cart – ünïcode' }).done).toEqual({ code: 0, out: '' });
    expect(s.view.tasks[0]).toMatchObject({ title: 'Fix the cart – ünïcode', folder: 'shop', state: 'running' });

    for (const [answer, reply] of [['allow', { behavior: 'allow' }], ['deny', { behavior: 'deny', message: 'The user denied this from BOO.' }], ['always', { behavior: 'allow', updatedPermissions: [ask.permission_suggestions[0]] }]] as const) {
      const asked = run(cmd, ask);
      await until(() => !!s.view.alert?.request);
      expect(s.view.alert).toMatchObject({ kind: 'permission', request: { verb: 'Run', detail: 'npm test', always: 'Bash(npm test)' } });
      s.answer(s.view.alert!.request!.id, answer);
      const { code, out } = await asked.done;
      expect(code).toBe(0);
      expect(JSON.parse(out)).toEqual({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: reply } });
      expect(s.view.tasks[0]).toMatchObject({ state: 'running', requests: [] });
    }

    // Dismissed from the pill it stays in the tab; answered in the terminal, the hook is let go without an answer.
    const asked = run(cmd, ask);
    await until(() => !!s.view.alert);
    s.dismiss();
    expect(s.view.alert).toBeNull();
    expect(s.view.tasks[0].requests).toHaveLength(1);
    await run(cmd, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' } }).done;
    expect(await asked.done).toEqual({ code: 0, out: '' });

    await run(cmd, { hook_event_name: 'Stop', last_assistant_message: 'Fixed.' }).done;
    expect(s.view).toMatchObject({ alert: { kind: 'done', note: 'Fixed.' }, tasks: [{ state: 'done' }] });
    expect(alerts).toEqual(['permission', 'permission', 'permission', 'permission', 'done']);

    await run(cmd, { session_id: 's2', hook_event_name: 'UserPromptSubmit', prompt: 'x' }, 'sdk-cli').done;
    expect(s.view.tasks).toHaveLength(1);

    s.disconnect();
    expect(JSON.parse(fs.readFileSync(settings, 'utf8'))).toEqual({ model: 'opus' });
    expect(fs.existsSync(path.join(data, HOOK_FILE))).toBe(false);
    expect(await run(cmd, ask).done).toEqual({ code: 0, out: '' }); // a session that still has the hook carries on
  }, 60_000);

  it('drops a request whose terminal is gone, and lets go of the rest when BOO quits', async () => {
    const { s, settings } = service();
    await s.connect();
    const cmd = command(settings);
    if (process.platform !== 'win32') {
      const port = /127\.0\.0\.1:(\d+)/.exec(fs.readFileSync(cmdFile(cmd), 'utf8'))![1];
      const token = /Token: (\w+)/.exec(fs.readFileSync(cmdFile(cmd), 'utf8'))![1];
      const c = execFile('curl', ['-s', '-H', `X-Boo-Token: ${token}`, '-d', JSON.stringify({ session_id: 's', ...ask }), `http://127.0.0.1:${port}/claude`]);
      await until(() => s.view.tasks[0]?.requests.length === 1);
      c.kill();
      await until(() => s.view.tasks[0]?.requests.length === 0);
    }
    const asked = run(cmd, ask);
    await until(() => !!s.view.alert);
    s.stop();
    expect(await asked.done).toEqual({ code: 0, out: '' });
  }, 60_000);
  const cmdFile = (cmd: string) => /-K "([^"]+)"/.exec(cmd)![1];

  it('needs the token, connects again by itself, and never touches a broken settings file', async () => {
    const a = service();
    await a.s.connect();
    const port = /127\.0\.0\.1:(\d+)/.exec(fs.readFileSync(path.join(a.data, HOOK_FILE), 'utf8'))![1];
    const r = await fetch(`http://127.0.0.1:${port}/claude`, { method: 'POST', body: JSON.stringify({ session_id: 's', hook_event_name: 'Stop' }), headers: { 'X-Boo-Token': 'x' } });
    expect(r.status).toBe(403);
    expect(a.s.view.tasks).toEqual([]);
    a.s.stop();
    const b = service(a.data, path.dirname(a.settings));
    await b.s.start();
    expect(b.s.view.connected).toBe(true);

    const c = service();
    await c.s.start();
    expect(c.s.view.connected).toBe(false);
    expect(fs.existsSync(c.settings)).toBe(false); // looking changes nothing
    fs.writeFileSync(c.settings, '{ broken');
    await c.s.connect();
    expect(c.s.view).toMatchObject({ connected: false, error: expect.stringContaining('valid JSON') });
    expect(fs.readFileSync(c.settings, 'utf8')).toBe('{ broken');
  });
});
