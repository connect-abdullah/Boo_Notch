import type { MusicView } from '../shared/types';

/** What the player last reported about the current song. */
export interface PlayerReport { key: string | null; playing: boolean; position: number; positionAt: number }

/** What the user just did, which a slower player must not undo. */
export interface Pending { playingUntil: number; commandAt: number }

export function positionAt(v: Pick<MusicView, 'playing' | 'position' | 'positionAt' | 'duration'>, now: number): number {
  const p = v.playing ? v.position + (now - v.positionAt) / 1000 : v.position;
  return Math.max(0, Math.min(v.duration || p, p));
}

/**
 * Merges a player report into what is on screen. After a click the player takes a moment to catch up: until then a
 * report of the old play state is ignored, and so is any position stamped before the click, so the bar never jumps back.
 */
export function reconcile(v: MusicView, r: PlayerReport, pending: Pending, now: number): PlayerReport {
  if (!v.active || r.key !== v.key) return r;
  const playing = now < pending.playingUntil ? v.playing : r.playing;
  if (r.positionAt >= pending.commandAt) return { ...r, playing };
  return { key: r.key, playing, position: positionAt(v, now), positionAt: now };
}
