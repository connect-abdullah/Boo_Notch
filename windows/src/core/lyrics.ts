/** Lyrics, port of NowPlayingService.parseLyrics / parseLRC. LRCLIB answers with synced (LRC) or plain lyrics. */
export interface LyricLine { time: number; text: string }
export type LyricsState =
  | { kind: 'loading' }
  | { kind: 'synced'; lines: LyricLine[] }
  | { kind: 'plain'; text: string }
  /** The source answered: this song has no lyrics. */
  | { kind: 'none' }
  /** The source couldn't be reached: the lyrics section is removed instead of showing an error. */
  | { kind: 'unavailable' };

/** `[mm:ss.xx] words`; a line may carry several stamps. Tags like `[ar:…]` don't match and are skipped. */
export function parseLRC(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const line of lrc.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const last = stamps[stamps.length - 1];
    const text = line.slice(last.index! + last[0].length).trim();
    for (const m of stamps) out.push({ time: Number(m[1]) * 60 + Number(m[2]), text });
  }
  return out.sort((a, b) => a.time - b.time);
}

export function parseLyrics(obj: unknown): LyricsState {
  const o = (obj && typeof obj === 'object' ? obj : {}) as Record<string, unknown>;
  if (typeof o.syncedLyrics === 'string') {
    const lines = parseLRC(o.syncedLyrics);
    if (lines.length) return { kind: 'synced', lines };
  }
  if (typeof o.plainLyrics === 'string' && o.plainLyrics.trim()) return { kind: 'plain', text: o.plainLyrics.trim() };
  return { kind: 'none' };
}

/** The title without its version: "Song - Cover", "Song - Remastered 2011". */
export const baseTitle = (title: string) => title.split(' - ')[0].trim() || title;

/**
 * The first timed result for the same recording. Within 2 s of the song's length, as LRCLIB's own exact match: timings
 * from a longer or shorter version (another intro, an edit) would run ahead of or behind the song.
 */
export function timedMatch(results: unknown, duration: number): LyricLine[] | null {
  for (const r of Array.isArray(results) ? results : []) {
    if (typeof r?.duration !== 'number' || Math.abs(r.duration - duration) > 2 || typeof r.syncedLyrics !== 'string') continue;
    const lines = parseLRC(r.syncedLyrics);
    if (lines.length) return lines;
  }
  return null;
}

/** The index of the line being sung at `t` seconds, or -1 before the first. */
export function currentLine(lines: LyricLine[], t: number): number {
  let i = -1;
  for (let k = 0; k < lines.length && lines[k].time <= t; k++) i = k;
  return i;
}
