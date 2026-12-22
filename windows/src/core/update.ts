/** Finding the newest Windows build among GitHub releases (port of the pure half of UpdateService.swift). */
export interface WindowsRelease { version: string; url: string; notesURL: string; sha256: string | null }

export const RELEASES_REPO = 'connect-abdullah/Boo_Notch';

export function isNewer(version: string, than: string): boolean {
  const p = (s: string) => s.split('.').map((n) => parseInt(n, 10) || 0);
  const [a, b] = [p(version), p(than)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

/**
 * The highest-versioned published release that carries a Windows installer. Mac and Windows share one release list, so the
 * newest release may hold only a DMG; the version comes from the installer's own name. Drafts and pre-releases don't count.
 */
export function newestWindowsRelease(releases: unknown): WindowsRelease | null {
  let best: WindowsRelease | null = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft || r.prerelease || !Array.isArray(r.assets)) continue;
    for (const a of r.assets) {
      const m = /^BOO-Setup-(\d+(?:\.\d+)*)\.exe$/.exec(String(a?.name));
      if (!m || (best && !isNewer(m[1], best.version))) continue;
      const url = String(a.browser_download_url);
      if (!url.startsWith(`https://github.com/${RELEASES_REPO}/releases/download/`)) continue;
      best = { version: m[1], url, notesURL: String(r.html_url), sha256: /^sha256:([0-9a-f]{64})$/.exec(String(a.digest))?.[1] ?? null };
    }
  }
  return best;
}
