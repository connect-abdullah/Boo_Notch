import { app } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import type { MusicView, Preferences, TimerState } from '../shared/types';
import { parseLyrics, type LyricsState } from '../core/lyrics';

/**
 * Now playing (port of NowPlayingService) and Focus → Do Not Disturb (port of FocusSystemSync), both through the
 * WinRT helper script (helpers/winrt.ps1). Music comes from the Windows media sessions, so Spotify, Apple Music
 * for Windows and anything else in the volume flyout show up; BOO never launches a music app.
 */
interface MediaMsg { type: 'media'; active: boolean; key?: string; source?: string; title?: string; artist?: string; album?: string; duration?: number; position?: number; positionAt?: number; playing?: boolean }

export class MusicService {
  view: MusicView = { active: false, playing: false, key: null, source: null, title: '', artist: '', album: '', duration: 0, position: 0, positionAt: 0, lastPlayingAt: 0 };
  art: string | null = null;
  lyrics: LyricsState = { kind: 'unavailable' };
  focusSupported = false;
  focusActive = false;
  private child: ChildProcessWithoutNullStreams | null = null;
  private buf = '';
  private restarts = 0;
  private lyricsKey: string | null = null;
  private stopped = false;

  constructor(
    private prefs: () => Preferences,
    private setOwned: (owned: boolean) => void,
    private onChange: () => void,
    private onArt: (data: string | null) => void,
  ) {}

  /** The helper runs while music or Focus sync is wanted. */
  sync() {
    const want = this.prefs().musicEnabled || this.prefs().focusDNDSync;
    if (want && !this.child) this.start();
    if (!want && this.child) this.stop();
  }

  private helperPath(): string {
    // Packaged: helpers are unpacked next to app.asar so PowerShell can read them.
    const p = path.join(__dirname, 'helpers', 'winrt.ps1');
    return app.isPackaged ? p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`) : p;
  }

  private start() {
    const file = this.helperPath();
    if (!fs.existsSync(file)) return;
    this.stopped = false;
    // BOO_MUSIC_ONLY (development only) pins the helper to one player.
    if (app.isPackaged) delete process.env.BOO_MUSIC_ONLY;
    const env = { ...process.env, BOO_MUSIC_SOURCES: this.prefs().musicAllPlayers ? 'all' : 'music', BOO_FOCUS_LAF_TOKEN: process.env.BOO_FOCUS_LAF_TOKEN ?? '', BOO_FOCUS_LAF_ATTESTATION: process.env.BOO_FOCUS_LAF_ATTESTATION ?? '' };
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, env });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d: string) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this.handle(line);
      }
    });
    child.on('exit', () => {
      this.child = null;
      if (this.stopped) return;
      // Restart with a growing pause, so a broken PowerShell never spins.
      const wait = Math.min(60_000, 2000 * 2 ** this.restarts++);
      setTimeout(() => this.sync(), wait);
    });
  }

  stop() {
    this.stopped = true;
    if (this.child) { this.child.stdin.end(); this.child.kill(); this.child = null; }
  }

  /** Music apps only, or every player (browsers too). */
  setSources() { this.send(`sources ${this.prefs().musicAllPlayers ? 'all' : 'music'}`); }

  private send(cmd: string) {
    if (this.child?.stdin.writable) this.child.stdin.write(cmd + '\n');
  }

  private handle(line: string) {
    let msg: any;
    try { msg = JSON.parse(line); } catch { return; }
    this.restarts = 0;
    if (msg.type === 'media') this.applyMedia(msg as MediaMsg);
    else if (msg.type === 'art') { this.art = msg.data ?? null; this.onArt(this.art); }
    else if (msg.type === 'focus') { this.focusSupported = !!msg.supported; this.focusActive = !!msg.active; this.onChange(); }
  }

  private applyMedia(m: MediaMsg) {
    const v = this.view;
    if (!m.active) {
      if (v.active) { this.view = { ...v, active: false, playing: false }; this.onChange(); }
      return;
    }
    const playing = !!m.playing;
    this.view = {
      active: true, playing, key: m.key ?? null, source: m.source ?? null, title: m.title ?? '', artist: m.artist ?? '', album: m.album ?? '',
      duration: m.duration ?? 0, position: m.position ?? 0, positionAt: m.positionAt ?? Date.now(), lastPlayingAt: playing ? Date.now() : v.lastPlayingAt,
    };
    if (m.key && m.key !== this.lyricsKey) { this.lyricsKey = m.key; void this.loadLyrics(); }
    this.onChange();
  }

  /** LRCLIB: a free lyrics database that needs no account. It receives the song, artist, album and length, nothing else. */
  private async loadLyrics() {
    const v = this.view, key = this.lyricsKey;
    if (!v.title) { this.lyrics = { kind: 'unavailable' }; return; }
    this.lyrics = { kind: 'loading' };
    this.onChange();
    const q = new URLSearchParams({ track_name: v.title, artist_name: v.artist, album_name: v.album, duration: String(Math.round(v.duration)) });
    let next: LyricsState;
    try {
      const r = await fetch(`https://lrclib.net/api/get?${q}`, { headers: { 'User-Agent': 'BOO for Windows (https://github.com/connect-abdullah/Boo_Notch)' }, signal: AbortSignal.timeout(10_000) });
      next = r.status === 404 ? { kind: 'none' } : r.ok ? parseLyrics(await r.json()) : { kind: 'unavailable' };
    } catch {
      next = { kind: 'unavailable' };
    }
    if (key === this.lyricsKey) { this.lyrics = next; this.onChange(); }
  }

  togglePlay() {
    // Answer at once; the helper confirms within a second.
    this.view = { ...this.view, playing: !this.view.playing, position: this.positionNow(), positionAt: Date.now(), lastPlayingAt: Date.now() };
    this.onChange();
    this.send('playpause');
  }
  next() { this.send('next'); }
  previous() { this.send('prev'); }
  seek(seconds: number) {
    const t = Math.max(0, Math.min(this.view.duration || seconds, seconds));
    this.view = { ...this.view, position: t, positionAt: Date.now() };
    this.onChange();
    this.send(`seek ${t.toFixed(2)}`);
  }

  positionNow(now = Date.now()): number {
    const v = this.view;
    const p = v.playing ? v.position + (now - v.positionAt) / 1000 : v.position;
    return Math.max(0, Math.min(v.duration || p, p));
  }

  // ---- Focus → Do Not Disturb ----

  /** Turns Windows Focus (Do Not Disturb) on while a focus session runs, and off when it stops. Never turns off a
   *  Focus the user started themselves: only one BOO started, remembered across a crash. */
  handleTimer(state: TimerState, minutesLeft: number) {
    if (!this.prefs().focusDNDSync || !this.focusSupported) return;
    const owned = !!this.prefs().focusDNDOwned;
    if (state.kind === 'runningFocus') {
      if (!this.focusActive && !owned) { this.setOwned(true); this.send(`focus-start ${Math.max(1, Math.ceil(minutesLeft))}`); }
    } else if (owned) {
      this.setOwned(false);
      this.send('focus-stop');
    }
  }

  /** Crash recovery and quit: if BOO turned Focus on and it is still on, turn it off. */
  releaseFocus() {
    if (this.prefs().focusDNDOwned) { this.setOwned(false); this.send('focus-stop'); }
  }
}
