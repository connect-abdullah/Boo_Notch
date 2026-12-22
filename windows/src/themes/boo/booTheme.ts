import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral';

/** BOO's Settings window: Astryx neutral, with the companion's lavender as the accent (Theme.swift `accent`). */
export const booTheme = defineTheme({
  name: 'boo',
  extends: neutralTheme,
  tokens: {
    '--color-accent': ['#6c5fc7', '#b8adeb'],
    // The window's own dark violet (main.ts) in steps, instead of neutral grey.
    '--color-background-body': ['#f1f1f1', '#17151c'],
    '--color-background-card': ['#ffffff', '#1e1b25'],
    '--color-background-muted': ['#f1f1f1', '#1e1b25'],
    '--color-background-popover': ['#ffffff', '#25212d'],
    '--color-background-surface': ['#ffffff', '#25212d'],
    // The Windows system font, as in the panel; the Mac app uses its system font too.
    '--font-family-body': "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif",
    '--font-family-heading': "'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif",
    '--text-supporting-leading': '1.3333',
  },
  components: {
    item: {'selected': {backgroundColor: 'var(--color-neutral)'}},
  },
});
