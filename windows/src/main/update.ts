import { app } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UpdateState } from '../shared/types';
import { isNewer, newestWindowsRelease, RELEASES_REPO, type WindowsRelease } from '../core/update';

/**
 * Updates from GitHub releases (port of UpdateService.swift). BOO checks in the background and when Settings → Support / About opens; one click
 * downloads the installer, checks it against the SHA-256 GitHub publishes, runs it silently and lets it reopen BOO.
 * Any failure leaves the installed app as it was.
 */
class UpdateError extends Error {}

export class UpdateService {
  state: UpdateState = { kind: 'idle' };
  private release: WindowsRelease | null = null;

  constructor(private onChange: () => void) {}

  private set(state: UpdateState) { this.state = state; this.onChange(); }

  /** The portable exe unpacks itself to a temporary folder, so there is no installation to replace. */
  private get canInstall() { return app.isPackaged && process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_FILE; }

  /** At launch and every few hours, for the panel's Update button. An update already found stays on offer. */
  watch() {
    const look = () => { if (this.state.kind !== 'available') void this.check(); };
    setTimeout(look, 10_000);
    setInterval(look, 6 * 3600_000);
  }

  async check() {
    if (this.state.kind === 'checking' || this.state.kind === 'installing') return;
    this.set({ kind: 'checking' });
    try {
      const r = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases?per_page=30`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BOO for Windows' }, signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      this.release = newestWindowsRelease(await r.json());
      if (!this.release) this.set({ kind: 'noRelease' });
      else if (!isNewer(this.release.version, process.env.BOO_VERSION!)) this.set({ kind: 'upToDate' });
      else this.set({ kind: 'available', version: this.release.version, notesURL: this.release.notesURL, canInstall: this.canInstall });
    } catch {
      this.set({ kind: 'failed', message: 'Couldn’t check for updates.' });
    }
  }

  async install() {
    const release = this.release;
    if (this.state.kind !== 'available' || !this.state.canInstall || !release) return;
    this.set({ kind: 'installing', step: 'Downloading…' });
    let dir: string | null = null;
    try {
      if (!release.sha256) throw new UpdateError('This release has no published checksum, so it wasn’t installed.');
      dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'boo-update-'));
      const file = path.join(dir, `BOO-Setup-${release.version}.exe`);
      const hash = await this.download(release.url, file);
      if (hash !== release.sha256) throw new UpdateError('The download doesn’t match the published checksum, so it wasn’t installed.');
      this.set({ kind: 'installing', step: 'Installing…' });
      // electron-builder's installer: silent, over the current installation, then start BOO again.
      const child = spawn(file, ['--updated', '/S', '/currentuser', '--force-run'], { detached: true, stdio: 'ignore' });
      await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      child.unref();
      app.quit();
    } catch (e) {
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
      this.set({ kind: 'failed', message: e instanceof UpdateError ? e.message : 'The update failed. Check your connection and try again.' });
    }
  }

  /** Streams the installer to disk and returns its SHA-256. */
  private async download(url: string, file: string): Promise<string> {
    const r = await fetch(url, { headers: { 'User-Agent': 'BOO for Windows' }, signal: AbortSignal.timeout(15 * 60_000) });
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    const total = Number(r.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    const out = await fs.promises.open(file, 'wx');
    let done = 0, shown = 0;
    try {
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk);
        await out.writeFile(chunk);
        done += chunk.length;
        const percent = total ? Math.floor((done / total) * 100) : 0;
        if (percent >= shown + 5) { shown = percent; this.set({ kind: 'installing', step: `Downloading… ${percent}%` }); }
      }
    } finally {
      await out.close();
    }
    return hash.digest('hex');
  }
}
