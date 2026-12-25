import { BrowserWindow, screen, type Rectangle } from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { Preferences } from '../shared/types';
import { PILL_WIDTH } from '../core/pill';
import { helperPath } from './music';

const EXPANDED_W = 968; // 960 panel + 4px shadow margin each side, like the Mac panel's padding
const EXPANDED_H = 348;
const COLLAPSED_H = 34;
const ALERT_MAX_H = 260;

/**
 * The Windows stand-in for the notch: a frameless, transparent, always-on-top window centred on the top edge
 * of the primary display. Collapsed it is exactly as wide as the pill (so it never blocks clicks beside it);
 * expanded it grows into the full panel. Port of NotchWindowController.
 */
export class NotchWindow {
  readonly win: BrowserWindow;
  expanded = false;
  private collapsedWidth = PILL_WIDTH.default;
  /** Taller than the pill while an alert with buttons hangs from it. */
  private collapsedHeight = COLLAPSED_H;
  /** The panel is shrinking back into the pill; the window keeps its size until the page says it is done. */
  private closing: NodeJS.Timeout | null = null;
  /** After closing, hovering opens again only once the pointer has left the pill. */
  private hoverArmed = true;
  /** A text field has focus: leaving with the pointer does not close the panel (a click elsewhere still does). */
  private pinned = false;
  /** A dialog BOO opened is up: nothing closes the panel. */
  private holdOpen = false;
  private hoverSince: number | null = null;
  private outsideSince: number | null = null;
  private enteredSinceExpand = false;
  private expandedAt = 0;
  private poll: NodeJS.Timeout;
  /** Another app fills this display (a film, a game, F11): BOO steps aside until it is gone, like the Mac's. */
  private covered = false;

  constructor(private prefs: () => Preferences, private onExpandedChange: (expanded: boolean) => void, devTools: boolean) {
    this.win = new BrowserWindow({
      width: this.collapsedWidth,
      height: COLLAPSED_H,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: true,
      title: 'BOO',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        devTools,
      },
    });
    // Above normal and topmost windows, including the taskbar.
    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setVisibleOnAllWorkspaces(true);
    this.applyContentProtection();
    this.win.loadFile(path.join(__dirname, 'renderer', 'notch.html'));
    this.win.once('ready-to-show', () => { this.refreshShown(); this.watchScreen(); });
    this.win.on('blur', () => {
      // Clicking anywhere else closes the panel, unless a dialog or text field is holding it open.
      // Focus can bounce right after a hotkey or tray open (the launching app regains it): ignore that.
      if (Date.now() - this.expandedAt < 600) return;
      setTimeout(() => {
        if (this.expanded && !this.holdOpen && !this.win.isFocused() && !this.cursorInside(16)) this.collapse();
      }, 120);
    });
    screen.on('display-metrics-changed', () => this.layout());
    screen.on('display-added', () => this.layout());
    screen.on('display-removed', () => this.layout());
    this.poll = setInterval(() => this.trackPointer(), 80);
  }

  /** Full screen and staying on top are read by helpers/screen.ps1. Without PowerShell the pill simply stays visible. */
  private watchScreen(failures = 0) {
    if (process.platform !== 'win32' || this.win.isDestroyed()) return;
    const pill = this.win.getNativeWindowHandle().readBigInt64LE().toString();
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath('screen.ps1'), '-Pill', pill],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d: string) => { this.covered = d.trim().endsWith('true'); this.refreshShown(); });
    child.on('error', () => { /* 'close' follows */ });
    child.on('close', () => {
      if (this.win.isDestroyed()) return;
      if (this.covered) { this.covered = false; this.refreshShown(); }
      // Restart with a growing pause, so a broken PowerShell never spins.
      setTimeout(() => this.watchScreen(failures + 1), Math.min(60_000, 2000 * 2 ** failures));
    });
  }

  applyContentProtection() {
    // Windows 10 2004+ excludes the window from screen capture and screen sharing (WDA_EXCLUDEFROMCAPTURE).
    this.win.setContentProtection(this.prefs().hideFromScreenCapture);
  }

  private displayID = 0;

  /** The primary display, or with "Follow the active display" the one the pointer is on (the Mac's followActiveDisplay). */
  private display() {
    return this.prefs().followActiveDisplay ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) : screen.getPrimaryDisplay();
  }

  private bounds(): Rectangle {
    const d = this.display().bounds;
    const big = this.expanded || this.closing;
    const w = big ? Math.min(EXPANDED_W, d.width) : this.collapsedWidth;
    const h = big ? Math.min(EXPANDED_H, this.display().workArea.height) : this.collapsedHeight;
    return { x: Math.round(d.x + (d.width - w) / 2), y: d.y, width: w, height: h };
  }

  layout() {
    if (this.win.isDestroyed()) return;
    this.displayID = this.display().id;
    this.win.setBounds(this.bounds());
  }

  /** The renderer measures the pill, or the alert in its place, and reports its size. */
  setCollapsedSize(width: number, height: number) {
    const w = Math.max(PILL_WIDTH.min, Math.min(PILL_WIDTH.max, Math.ceil(width)));
    const h = Math.max(COLLAPSED_H, Math.min(ALERT_MAX_H, Math.ceil(height)));
    if (w === this.collapsedWidth && h === this.collapsedHeight) return;
    // The pointer that just pressed Allow is still on the pill: it must leave before hovering opens the panel.
    if (h < this.collapsedHeight) this.hoverArmed = false;
    this.collapsedWidth = w;
    this.collapsedHeight = h;
    if (!this.expanded) this.layout();
  }

  setPinned(p: boolean) { this.pinned = p; }

  private hoverBlocked = false;
  /** The pointer is on the pill's play/pause control: hovering must not open the panel. */
  setHoverBlocked(on: boolean) { this.hoverBlocked = on; if (on) this.hoverSince = null; }

  setHoldOpen(h: boolean) { this.holdOpen = h; }

  expand(focus = false) {
    if (!this.expanded) {
      this.expanded = true;
      this.stopClosing();
      this.expandedAt = Date.now();
      this.enteredSinceExpand = this.cursorInside(0);
      this.outsideSince = null;
      this.layout();
      this.onExpandedChange(true);
    }
    if (!this.win.isVisible()) this.win.showInactive();
    if (focus) this.win.focus();
  }

  collapse() {
    if (!this.expanded) return;
    this.expanded = false;
    this.pinned = false;
    this.holdOpen = false;
    this.hoverSince = null;
    this.hoverArmed = false;
    // The page animates the panel back into the pill, then the window shrinks around it. Clicks already pass through.
    this.win.setIgnoreMouseEvents(true);
    this.closing = setTimeout(() => this.finishCollapse(), 700); // in case the page never answers
    this.onExpandedChange(false);
  }

  private stopClosing() {
    if (!this.closing) return;
    clearTimeout(this.closing);
    this.closing = null;
    this.win.setIgnoreMouseEvents(false);
  }

  /** The panel has finished closing on screen. */
  finishCollapse() {
    if (this.expanded || !this.closing || this.win.isDestroyed()) return;
    this.stopClosing();
    this.layout();
    if (this.covered) this.win.hide(); // opened by the shortcut over a full-screen app
  }

  toggle() {
    if (this.expanded) this.collapse();
    else this.expand(true);
  }

  /** Shows the pill, or hides it whole: Hide BOO, or a full-screen app. The tray and the hotkey still open it. */
  refreshShown() {
    if (this.win.isDestroyed()) return;
    if (this.prefs().showPill && !this.covered) { this.layout(); this.win.showInactive(); }
    else { this.collapse(); this.finishCollapse(); this.win.hide(); }
  }

  private cursorInside(margin: number): boolean {
    if (this.win.isDestroyed()) return false;
    const p = screen.getCursorScreenPoint();
    const b = this.win.getBounds();
    return p.x >= b.x - margin && p.x <= b.x + b.width + margin && p.y >= b.y - margin && p.y <= b.y + b.height + margin;
  }

  /** Hover-to-open and leave-to-close, polled because a transparent topmost window gets no reliable mouseleave. */
  private trackPointer() {
    if (this.win.isDestroyed() || this.closing) return;
    // The pill moves to whichever display the pointer goes to, but never while it is open. Hidden by a full-screen app, it still follows.
    if (!this.expanded && this.prefs().followActiveDisplay && this.display().id !== this.displayID) this.layout();
    if (!this.win.isVisible()) return;
    const now = Date.now();
    if (!this.expanded) {
      if (!this.prefs().openOnHover) { this.hoverSince = null; return; }
      const inside = this.cursorInside(0);
      // A pill button that vanished under the pointer never reports it left, so leaving the pill lifts its block too.
      if (!inside) { this.hoverArmed = true; this.hoverBlocked = false; }
      if (inside && this.hoverArmed && !this.hoverBlocked && this.collapsedHeight === COLLAPSED_H) {
        this.hoverSince ??= now;
        if (now - this.hoverSince >= this.prefs().hoverDelayMs) this.expand(false);
      } else {
        this.hoverSince = null;
      }
      return;
    }
    if (this.cursorInside(12)) {
      this.enteredSinceExpand = true;
      this.outsideSince = null;
      return;
    }
    // Opened by hotkey or tray: stay until the pointer has visited the panel once.
    if (this.pinned || this.holdOpen || !this.enteredSinceExpand) { this.outsideSince = null; return; }
    this.outsideSince ??= now;
    if (now - this.outsideSince > 350) this.collapse();
  }

  destroy() {
    clearInterval(this.poll);
    if (!this.win.isDestroyed()) this.win.destroy();
  }
}
