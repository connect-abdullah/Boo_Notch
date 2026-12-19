import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral';

/** BOO's Settings window: Astryx neutral, with the companion's lavender as the accent (Theme.swift `accent`). */
export const booTheme = defineTheme({
  name: 'boo',
  extends: neutralTheme,
  tokens: {
    '--color-accent': ['#6c5fc7', '#b8adeb'],
  },
});
