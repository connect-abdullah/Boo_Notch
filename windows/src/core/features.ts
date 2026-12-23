import type { FeatureID, FeaturePreset, Preferences } from '../shared/types';

/** Every part of BOO that can be switched off (port of Feature.swift). On unless listed in `disabledFeatures`. */
export const FEATURES: { id: FeatureID; title: string; detail: string }[] = [
  { id: 'tasks', title: 'Tasks', detail: 'Task list card.' },
  { id: 'focus', title: 'Focus timer', detail: 'Pomodoro card, and the running timer in the pill. Turning it off stops a running timer.' },
  { id: 'reminders', title: 'Reminders', detail: 'Reminders card and its notifications.' },
  { id: 'notepad', title: 'Notepad', detail: 'Daily notepad card.' },
  { id: 'calendar', title: 'Calendar & meetings', detail: 'Calendar card, and meeting alerts in the pill. Off stops calendar syncing.' },
  { id: 'companion', title: 'Companion', detail: 'The animated companion in the header and the pill.' },
  { id: 'buddyPass', title: 'Buddy Pass', detail: 'Buddy Pass button.' },
  { id: 'insights', title: 'Insights', detail: 'Insights tab.' },
  { id: 'usageMeters', title: 'Usage meters', detail: 'Claude, Codex and Cursor meters. Off stops usage refreshes.' },
  { id: 'keepAwake', title: 'Keep Awake', detail: 'Keep Awake tab. Turning it off lets the PC sleep again.' },
  { id: 'files', title: 'Files', detail: 'Drop shelf and sharing tab. Dragging a file onto the pill opens it.' },
  { id: 'claude', title: 'Claude Code', detail: 'Tab with running tasks, and alerts in the pill. Off also disconnects it.' },
  { id: 'hotkey', title: 'Global shortcut', detail: 'Opens and closes BOO from any app. Set the keys in General.' },
];

const PRESETS: Record<FeaturePreset, FeatureID[]> = {
  minimal: [],
  balanced: ['tasks', 'focus', 'notepad', 'calendar', 'companion', 'files', 'hotkey'],
  everything: FEATURES.map((f) => f.id),
};

export const isOn = (p: Preferences, f: FeatureID) => !p.disabledFeatures.includes(f);

/** Turns exactly the preset's features on and the rest off. */
export function presetPreferences(preset: FeaturePreset): Pick<Preferences, 'disabledFeatures' | 'musicEnabled' | 'soundEffects'> {
  const on = PRESETS[preset];
  return { disabledFeatures: FEATURES.map((f) => f.id).filter((id) => !on.includes(id)), musicEnabled: true, soundEffects: preset !== 'minimal' };
}

export type Tab = 'cards' | 'insights' | 'keepAwake' | 'music' | 'files' | 'claude';

/** The tab actually on screen. With every card switched off the main tab would be blank, so the first available tab takes its place. */
export function shownTab(p: Preferences, tab: Tab): Tab {
  const available = (t: Tab) => (t === 'music' ? p.musicEnabled : t !== 'cards' && isOn(p, t));
  if (available(tab)) return tab;
  const hasCards = (['tasks', 'focus', 'reminders', 'notepad', 'calendar'] as FeatureID[]).some((f) => isOn(p, f));
  return hasCards ? 'cards' : (['music', 'files', 'claude', 'insights', 'keepAwake'] as Tab[]).find(available) ?? 'cards';
}
