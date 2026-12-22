import { app, type NativeImage, type WebContents } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ShelfFile } from '../shared/types';

/**
 * Files dropped on BOO, kept until they are dragged out, shared or cleared (port of FileShelfService). They stay where
 * they are on disk; one that disappears leaves the shelf. AirDrop's place is taken by the Windows Share sheet, which
 * offers Nearby Sharing and the apps installed on the PC.
 */
export class FileShelf {
  files: ShelfFile[] = [];
  private icons = new Map<string, NativeImage>();

  constructor(private onChange: () => void, private fallbackIcon: NativeImage) {}

  async add(paths: string[]) {
    const fresh = [...new Set(paths)].filter((p) => usable(p) && !this.files.some((f) => f.path === p));
    if (!fresh.length) return;
    this.files = [...this.files, ...fresh.map((p) => ({ path: p, name: path.basename(p) || p, icon: null }))];
    this.onChange();
    for (const p of fresh) {
      const icon = await app.getFileIcon(p, { size: 'large' }).catch(() => null);
      if (!icon || icon.isEmpty()) continue;
      this.icons.set(p, icon);
      this.files = this.files.map((f) => (f.path === p ? { ...f, icon: icon.toDataURL() } : f));
    }
    this.onChange();
  }

  remove(p: string) { this.keep((f) => f.path !== p); }
  clear() { this.keep(() => false); }
  /** Drops files that no longer exist. */
  prune() { this.keep((f) => fs.existsSync(f.path)); }

  private keep(test: (f: ShelfFile) => boolean) {
    const left = this.files.filter(test);
    if (left.length === this.files.length) return;
    this.files = left;
    for (const p of [...this.icons.keys()]) if (!left.some((f) => f.path === p)) this.icons.delete(p);
    this.onChange();
  }

  /** Hands a shelf file to Windows' own drag and drop. Only files on the shelf can be dragged. */
  startDrag(sender: WebContents, p: string) {
    this.prune();
    if (this.files.some((f) => f.path === p)) sender.startDrag({ file: p, icon: this.icons.get(p) ?? this.fallbackIcon });
  }
}

const usable = (p: unknown): p is string => typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p);

/** Opens the Windows Share sheet for these files. Resolves false when Windows couldn't open it. */
export function shareFiles(helper: string, paths: string[]): Promise<boolean> {
  const files = paths.filter(usable);
  if (!files.length) return Promise.resolve(false);
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
    child.stdin.on('error', () => { /* the helper ended early; its exit code says so */ });
    child.stdin.end(JSON.stringify(files));
  });
}
