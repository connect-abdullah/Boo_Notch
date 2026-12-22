import type { PillThemeID, Preferences } from '../shared/types';

/** Colours of the closed pill (port of PillTheme in Theme.swift). */
export const PILL_THEMES: { id: PillThemeID; title: string; color: string }[] = [
  { id: 'midnight', title: 'Midnight', color: '#120f17' },
  { id: 'graphite', title: 'Graphite', color: '#29292e' },
  { id: 'lavender', title: 'Lavender', color: '#473d73' },
  { id: 'ocean', title: 'Ocean', color: '#1a3d66' },
  { id: 'forest', title: 'Forest', color: '#1c4738' },
  { id: 'rose', title: 'Rose', color: '#6b2b45' },
  { id: 'amber', title: 'Amber', color: '#6b4a1a' },
];

export const pillColor = (id: string) => (PILL_THEMES.find((t) => t.id === id) ?? PILL_THEMES[0]).color;

export const PILL_WIDTH = { min: 120, max: 420, default: 240 };

export function clampPillWidth(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(PILL_WIDTH.min, Math.min(PILL_WIDTH.max, n)) : PILL_WIDTH.default;
}

export const pillWidth = (p: Preferences, music: boolean) => clampPillWidth(music ? p.musicPillWidth : p.pillWidth);
