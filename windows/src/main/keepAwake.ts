import { powerSaveBlocker } from 'electron';
import type { KeepAwakeView, Preferences } from '../shared/types';
import { readLid, writeLid } from './lid';

/**
 * Keep Awake (port of KeepAwakeManager). Uses Electron's powerSaveBlocker, which maps to
 * SetThreadExecutionState on Windows: "prevent-display-sleep" keeps the screen on,
 * "prevent-app-suspension" only keeps the PC from idling to sleep. With "Stay awake with the lid
 * closed" on, the lid is also held (see lid.ts), as the Mac build does with pmset.
 */
export class KeepAwake {
  isActive = false;
  endsAt: number | null = null;
  selectedHours = 4;
  statusText = 'Your PC sleeps as usual';
  hasLid = false;
  lidHeld = false;
  private blockerID: number | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private prefs: () => Preferences,
    private setLidRestore: (v: { ac: number; dc: number } | null) => void,
    private onChange: () => void,
  ) {}

  /** Finds out whether there is a lid, and undoes a lid hold left behind by a crash. */
  async init() {
    const restore = this.prefs().lidRestore;
    if (restore) { await writeLid(restore); this.setLidRestore(null); }
    this.hasLid = (await readLid()) !== null;
    this.onChange();
  }

  start(hours = this.selectedHours) {
    this.release(false);
    const type = this.prefs().keepScreenOn ? 'prevent-display-sleep' : 'prevent-app-suspension';
    this.blockerID = powerSaveBlocker.start(type);
    this.isActive = powerSaveBlocker.isStarted(this.blockerID);
    this.endsAt = Date.now() + hours * 3600_000;
    const until = new Date(this.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    this.statusText = this.isActive ? `Awake until ${until}` : 'Windows did not accept the request';
    this.timer = setInterval(() => {
      if (this.endsAt && Date.now() >= this.endsAt) this.stop();
    }, 5000);
    if (this.isActive && this.hasLid && this.prefs().attemptLidClosedAwake) void this.holdLid();
    this.onChange();
  }

  private async holdLid() {
    if (this.lidHeld) return;
    const cur = await readLid();
    if (!cur || !this.isActive) return;
    this.setLidRestore(cur); // saved before changing, so a crash can be undone
    if (await writeLid({ ac: 0, dc: 0 })) {
      this.lidHeld = true;
      this.statusText += ' · lid can close';
    } else {
      this.setLidRestore(null);
      this.statusText += ' · could not hold the lid';
    }
    this.onChange();
  }

  private async releaseLid() {
    if (!this.lidHeld) return;
    const restore = this.prefs().lidRestore;
    this.lidHeld = false;
    if (restore && (await writeLid(restore))) this.setLidRestore(null);
  }

  /** Re-applies the blocker type when "Keep the screen on" changes mid-session. */
  refresh() {
    if (!this.isActive || !this.endsAt) return;
    this.start(Math.max(0.01, (this.endsAt - Date.now()) / 3600_000));
  }

  stop() {
    this.release(true);
  }

  /** Called on quit: the lid must be put back before the process ends. */
  async shutdown() {
    this.release(false);
    await this.releaseLid();
  }

  private release(notify: boolean) {
    if (this.blockerID !== null && powerSaveBlocker.isStarted(this.blockerID)) powerSaveBlocker.stop(this.blockerID);
    this.blockerID = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.isActive = false;
    this.endsAt = null;
    this.statusText = 'Your PC sleeps as usual';
    if (notify) { void this.releaseLid(); this.onChange(); }
  }

  /** "Keep awake during focus": covers the session plus a few minutes. */
  handleFocusStarted() {
    const p = this.prefs();
    if (p.keepAwakeDuringFocus && !this.isActive) this.start(p.focusMinutes / 60 + 0.1);
  }

  view(): KeepAwakeView {
    return { isActive: this.isActive, endsAt: this.endsAt, selectedHours: this.selectedHours, statusText: this.statusText, hasLid: this.hasLid, lidHeld: this.lidHeld };
  }
}
