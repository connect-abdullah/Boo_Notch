import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import { Theme } from '@astryxdesign/core/theme';
import { VStack, HStack, StackItem, Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Slider } from '@astryxdesign/core/Slider';
import { Switch } from '@astryxdesign/core/Switch';
import { Divider } from '@astryxdesign/core/Divider';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import {
  Cog6ToothIcon, ClockIcon, ListBulletIcon, BellIcon, CalendarDaysIcon, FaceSmileIcon, IdentificationIcon,
  ChartBarIcon, SunIcon, ShieldCheckIcon, SparklesIcon, InformationCircleIcon, Squares2X2Icon,
} from '@heroicons/react/24/outline';
import { themes, defaultThemeSlug } from '../../astryx-themes';
import type { AppState, FeatureID, FeaturePreset, ICSSlot, PillThemeID, Preferences, UsageProviderID } from '../../shared/types';
import { SOUND_NAMES } from '../../shared/types';
import { act, useAppState } from '../api';
import { playSound } from '../sound';
import { CompanionFace } from '../components/Companion';
import { BuddyPass } from '../components/BuddyCard';
import { FEATURES, isOn } from '../../core/features';
import { PILL_THEMES, PILL_WIDTH } from '../../core/pill';
import { CompanionPage } from './CompanionPage';
import { PROVIDER_NAMES, resetLabel } from '../../core/usage';

/**
 * The Settings window, built on the Astryx `settings-sidebar` template: a persistent section list beside
 * the pane it switches, and rows that edit in place. The same sections as the Mac build's SettingsSection.
 */
type Section = 'general' | 'features' | 'focus' | 'tasks' | 'reminders' | 'calendar' | 'companion' | 'buddyPass' | 'providers' | 'keepAwake' | 'privacy' | 'whatsNew' | 'about';

const SECTIONS: { id: Section; title: string; icon: typeof Cog6ToothIcon }[] = [
  { id: 'general', title: 'General', icon: Cog6ToothIcon },
  { id: 'features', title: 'Features', icon: Squares2X2Icon },
  { id: 'focus', title: 'Focus', icon: ClockIcon },
  { id: 'tasks', title: 'Tasks', icon: ListBulletIcon },
  { id: 'reminders', title: 'Reminders', icon: BellIcon },
  { id: 'calendar', title: 'Calendar', icon: CalendarDaysIcon },
  { id: 'companion', title: 'Companion', icon: FaceSmileIcon },
  { id: 'buddyPass', title: 'Buddy Pass', icon: IdentificationIcon },
  { id: 'providers', title: 'Provider Accounts', icon: ChartBarIcon },
  { id: 'keepAwake', title: 'Keep Awake', icon: SunIcon },
  { id: 'privacy', title: 'Privacy', icon: ShieldCheckIcon },
  { id: 'whatsNew', title: "What's New", icon: SparklesIcon },
  { id: 'about', title: 'Support / About', icon: InformationCircleIcon },
];

// From the template: the page fills the window, rows and the nav keep its padding.
const fillViewport: CSSProperties = { minHeight: '100dvh' };
const rowPadding: CSSProperties = { paddingBlock: 'var(--spacing-3)' };
const sideNavPadding: CSSProperties = { paddingBlock: 'var(--spacing-4)', paddingInline: 'var(--spacing-3)' };
const sideNavHeading: CSSProperties = { marginInline: 'var(--spacing-4)' };
const codeStyle: CSSProperties = { fontFamily: 'var(--font-family-mono, monospace)', letterSpacing: '0.2em' };

function initialSection(): Section {
  const h = location.hash.replace('#', '') as Section;
  return SECTIONS.some((s) => s.id === h) ? h : 'general';
}

function App() {
  const state = useAppState();
  const [section, setSection] = useState<Section>(initialSection);
  useEffect(() => window.boo.onSettingsSection((s) => { if (SECTIONS.some((x) => x.id === s)) setSection(s as Section); }), []);
  if (!state) return null;
  const title = SECTIONS.find((s) => s.id === section)!.title;

  const navList = (
    <VStack gap={4} style={sideNavPadding}>
      <HStack gap={2} vAlign="center" style={sideNavHeading}>
        <CompanionFace lookID={state.companion.appearanceID} size={20} outfit={state.companion.outfit} mood={state.companion.mood} />
        <Heading level={2} accessibilityLevel={1}>{state.companion.name}</Heading>
      </HStack>
      <List density="compact">
        {SECTIONS.map((s) => (
          <ListItem key={s.id} label={s.title} startContent={<Icon icon={s.icon} />} isSelected={s.id === section}
            aria-current={s.id === section ? 'page' : undefined} onClick={() => setSection(s.id)} />
        ))}
      </List>
    </VStack>
  );

  return (
    <Layout height="fill" contentWidth={760} style={fillViewport}
      start={<LayoutPanel hasDivider padding={0}>{navList}</LayoutPanel>}
      content={
        <LayoutContent role="main" padding={5}>
          <VStack gap={6}>
            <Heading level={2}>{title}</Heading>
            {section === 'general' && <General s={state} />}
            {section === 'features' && <Features s={state} />}
            {section === 'focus' && <Focus s={state} />}
            {section === 'tasks' && <Tasks s={state} />}
            {section === 'reminders' && <Reminders s={state} />}
            {section === 'calendar' && <Calendar s={state} />}
            {section === 'companion' && <CompanionPage s={state} />}
            {section === 'buddyPass' && <BuddyPass state={state} width={460} />}
            {section === 'providers' && <Providers s={state} />}
            {section === 'keepAwake' && <KeepAwake s={state} />}
            {section === 'privacy' && <Privacy s={state} />}
            {section === 'whatsNew' && <WhatsNew />}
            {section === 'about' && <About s={state} />}
          </VStack>
        </LayoutContent>
      }
    />
  );
}

// ---------- rows ----------

function Group({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <VStack gap={1}>
      {title && <Text type="body" weight="semibold" display="block">{title}</Text>}
      <Card padding={3}><VStack gap={0}>{children}</VStack></Card>
      {footer && <Text type="supporting" color="secondary" display="block">{footer}</Text>}
    </VStack>
  );
}

function Row({ label, description, children, last }: { label: string; description?: ReactNode; children?: ReactNode; last?: boolean }) {
  return (
    <>
      <HStack hAlign="between" vAlign="center" gap={4} style={rowPadding}>
        <StackItem size="fill">
          <VStack gap={0}>
            <Text type="body" display="block">{label}</Text>
            {description && <Text type="supporting" color="secondary" display="block">{description}</Text>}
          </VStack>
        </StackItem>
        {children}
      </HStack>
      {!last && <Divider />}
    </>
  );
}

function Toggle<K extends keyof Preferences>({ s, k, label, description, last }: { s: AppState; k: K; label: string; description?: string; last?: boolean }) {
  return (
    <Row label={label} description={description} last={last}>
      <Switch label={label} isLabelHidden value={s.preferences[k] as unknown as boolean}
        onChange={(v: boolean) => void act.setPreference(k, v as Preferences[K])} />
    </Row>
  );
}

function Num<K extends keyof Preferences>({ s, k, label, min, max, units, last }: { s: AppState; k: K; label: string; min: number; max: number; units?: string; last?: boolean }) {
  return (
    <Row label={label} last={last}>
      <NumberInput label={label} isLabelHidden width={130} min={min} max={max} step={1} isIntegerOnly hasNumberSteppers units={units ?? null}
        value={s.preferences[k] as unknown as number}
        onChange={(v: number) => { if (Number.isFinite(v)) void act.setPreference(k, Math.max(min, Math.min(max, v)) as Preferences[K]); }} />
    </Row>
  );
}

// ---------- sections ----------

function General({ s }: { s: AppState }) {
  return (
    <>
      <Group title="Startup">
        <Toggle s={s} k="launchAtLogin" label="Open BOO when I sign in to Windows" />
        <Toggle s={s} k="showTrayIcon" label="Show BOO in the system tray" description="Click it to open the panel, right-click for quick actions." />
        <Toggle s={s} k="showPill" label="Show the BOO pill at the top of the screen" description="Off hides BOO. Bring it back from the tray or with the shortcut. BOO keeps either the pill or the tray icon on, so it never disappears for good." last />
      </Group>
      <Group title="The pill">
        <Toggle s={s} k="openOnHover" label="Open on hover" />
        <Row label="Hover delay">
          <Slider label="Hover delay" isLabelHidden width={200} min={0} max={800} step={50} valueDisplay="text" isDisabled={!s.preferences.openOnHover}
            formatValue={(v: number) => `${v} ms`} value={s.preferences.hoverDelayMs} onChange={(v: number) => void act.setPreference('hoverDelayMs', v)} />
        </Row>
        <Toggle s={s} k="followActiveDisplay" label="Follow the display I’m using" description="Off keeps the pill on the main display." />
        <Toggle s={s} k="showCompanionCollapsed" label="Show the companion in the pill" />
        <Row label="Pill color">
          <HStack gap={2} vAlign="center">
            <span className="swatch" style={{ background: PILL_THEMES.find((t) => t.id === s.preferences.pillTheme)?.color }} />
            <Selector label="Pill color" isLabelHidden width={150} options={PILL_THEMES.map((t) => ({ label: t.title, value: t.id }))} value={s.preferences.pillTheme}
              onChange={(v: string | null) => { if (v) void act.setPreference('pillTheme', v as PillThemeID); }} />
          </HStack>
        </Row>
        <WidthRow s={s} k="pillWidth" label="Pill width" />
        <WidthRow s={s} k="musicPillWidth" label="Pill width while music plays" />
        <HotkeyRow s={s} />
        <Toggle s={s} k="hideFromScreenCapture" label="Hide BOO from screenshots and screen sharing" />
        <Toggle s={s} k="reduceMotion" label="Reduce motion" last />
      </Group>
      <Group title="Music" footer="Shows what Spotify or Apple Music is playing, from Windows’ own media controls. Lyrics come from lrclib.net, which only receives the song, artist and album.">
        <Toggle s={s} k="musicEnabled" label="Music player" description="A Music tab in the panel, and waves in the pill while a song plays." />
        <Toggle s={s} k="musicAllPlayers" label="Also show browsers and other players" description="Off: Spotify, Apple Music and Media Player only, so a video in your browser is left alone." last />
      </Group>
      <Group title="Sounds">
        <Toggle s={s} k="soundEffects" label="Sound effects" />
        <SoundRow s={s} k="taskDoneSound" label="Task done" />
        <SoundRow s={s} k="timerDoneSound" label="Focus done" />
        <SoundRow s={s} k="breakDoneSound" label="Break done" last />
      </Group>
    </>
  );
}

function SoundRow({ s, k, label, last }: { s: AppState; k: 'taskDoneSound' | 'timerDoneSound' | 'breakDoneSound'; label: string; last?: boolean }) {
  return (
    <Row label={label} last={last}>
      <HStack gap={2} vAlign="center">
        <Selector label={label} isLabelHidden width={140} isDisabled={!s.preferences.soundEffects}
          options={SOUND_NAMES.map((n) => ({ label: n, value: n }))} value={s.preferences[k]}
          onChange={(v: string | null) => { if (!v) return; void act.setPreference(k, v as Preferences[typeof k]); playSound(v as Preferences[typeof k]); }} />
        <Button label="Play" variant="ghost" size="sm" isDisabled={!s.preferences.soundEffects} onClick={() => playSound(s.preferences[k])} />
      </HStack>
    </Row>
  );
}

function WidthRow({ s, k, label }: { s: AppState; k: 'pillWidth' | 'musicPillWidth'; label: string }) {
  const value = s.preferences[k];
  return (
    <Row label={label}>
      <HStack gap={2} vAlign="center">
        <Slider label={label} isLabelHidden width={200} min={PILL_WIDTH.min} max={PILL_WIDTH.max} step={10} valueDisplay="text" formatValue={(v: number) => `${v} px`}
          value={value} onChange={(v: number) => void act.setPreference(k, v)} />
        <Button label="Reset" variant="ghost" size="sm" isDisabled={value === PILL_WIDTH.default} onClick={() => void act.setPreference(k, PILL_WIDTH.default)} />
      </HStack>
    </Row>
  );
}

const PRESET_BUTTONS: { id: FeaturePreset; label: string }[] = [
  { id: 'minimal', label: 'Minimal' }, { id: 'balanced', label: 'Balanced' }, { id: 'everything', label: 'Everything' },
];

/** Every part of BOO on one page, each with a switch (Mac 1.0.2). */
function Features({ s }: { s: AppState }) {
  const p = s.preferences;
  const set = (id: FeatureID, on: boolean) => void act.setPreference('disabledFeatures', on ? p.disabledFeatures.filter((f) => f !== id) : [...p.disabledFeatures, id]);
  return (
    <>
      <Group title="Presets" footer="Minimal keeps only the pill and music. Turn anything back on below.">
        <HStack gap={2} style={rowPadding}>
          {PRESET_BUTTONS.map((b) => <Button key={b.id} label={b.label} variant="secondary" onClick={() => void act.applyPreset(b.id)} />)}
        </HStack>
      </Group>
      <Group title="Features">
        {FEATURES.map((f) => (
          <Row key={f.id} label={f.title} description={f.detail}>
            <Switch label={f.title} isLabelHidden value={isOn(p, f.id)} onChange={(on: boolean) => set(f.id, on)} />
          </Row>
        ))}
        <Toggle s={s} k="musicEnabled" label="Music player" description="Music tab, and waves in the pill while a song plays." />
        <Toggle s={s} k="soundEffects" label="Sound effects" />
        <Toggle s={s} k="showTrayIcon" label="BOO in the system tray" last />
      </Group>
    </>
  );
}

/** Records a shortcut as an Electron accelerator, e.g. Control+Alt+B. */
function HotkeyRow({ s }: { s: AppState }) {
  const [recording, setRecording] = useState(false);
  const pretty = s.preferences.hotkey ? s.preferences.hotkey.replace(/Control/g, 'Ctrl').replace(/\+/g, ' + ') : 'None';
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.key === 'Escape') { setRecording(false); return; }
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
      const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[];
      if (!mods.length) return; // a bare key would hijack typing everywhere
      const key = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : /^F\d+$/.test(e.key) ? e.key : e.key === ' ' ? 'Space' : null;
      if (!key) return;
      void act.setPreference('hotkey', [...mods, key].join('+'));
      setRecording(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording]);
  return (
    <Row label="Open / close shortcut" description={recording ? 'Press the new keys, or Esc to cancel.' : !isOn(s.preferences, 'hotkey') ? 'Switched off in Features.' : s.hotkeyTaken ? 'Another app already uses these keys. Pick different ones.' : 'Works from any app.'}>
      <HStack gap={2} vAlign="center">
        <Button label={recording ? 'Press keys…' : pretty} variant="secondary" size="sm" onClick={() => setRecording(true)} />
        <Button label="Reset" variant="ghost" size="sm" onClick={() => void act.setPreference('hotkey', 'Control+Alt+B')} />
      </HStack>
    </Row>
  );
}

function Focus({ s }: { s: AppState }) {
  return (
    <>
      <Group title="Focus">
        <Num s={s} k="focusMinutes" label="Focus" min={1} max={180} units="min" />
        <Num s={s} k="shortBreakMinutes" label="Short break" min={1} max={60} units="min" />
        <Num s={s} k="longBreakMinutes" label="Long break" min={1} max={90} units="min" />
        <Num s={s} k="longBreakAfter" label="Long break after" min={1} max={12} units="sessions" />
        <Toggle s={s} k="autoStartBreak" label="Auto-start break" />
        <Toggle s={s} k="autoStartNextFocus" label="Auto-start next focus" />
        <Toggle s={s} k="pauseOnLockSleep" label="Pause on lock / sleep" description="Focus does not resume on its own after you unlock." last />
      </Group>
      <Group title="Do Not Disturb" footer={s.focusSupported
        ? 'BOO never turns off a Do Not Disturb you started yourself.'
        : 'Windows lets only apps Microsoft has approved switch Focus on (a Limited Access Feature). This build is not approved yet, so Windows keeps your Do Not Disturb settings as they are.'}>
        <Toggle s={s} k="focusDNDSync" label="Turn on Do Not Disturb during focus sessions" description={s.focusSupported ? 'Starts Windows Focus with the timer and ends it when the session ends.' : 'Not available in this build.'} last />
      </Group>
      <Group title="Meetings">
        <Num s={s} k="meetingLeadMinutes" label="Show join reminder before a meeting" min={1} max={30} units="min" />
        <Toggle s={s} k="meetingNotifications" label="Windows notification before a meeting" last />
      </Group>
    </>
  );
}

function Tasks({ s }: { s: AppState }) {
  const done = s.tasks.filter((t) => t.isCompleted).length;
  return (
    <Group title="Task list" footer="Tasks stay on this PC. Double-click a task to rename it, drag to reorder, ▶ to focus on it.">
      <Toggle s={s} k="showCompletedTasks" label="Keep completed tasks in the list" description="Struck through, in their place." />
      <Row label={`${done} completed task${done === 1 ? '' : 's'}`} last>
        <Button label="Clear completed" variant="secondary" size="sm" isDisabled={!done} onClick={() => void act.clearCompletedTasks()} />
      </Row>
    </Group>
  );
}

/** Microsoft To Do is the Windows counterpart of Apple Reminders; without it BOO keeps its own reminders. */
function Reminders({ s }: { s: AppState }) {
  const ms = s.microsoft;
  const [clientID, setClientID] = useState(s.preferences.microsoftClientID);
  const enabled = s.preferences.enabledReminderListIDs;
  return (
    <>
      <Text type="body" color="secondary" display="block">
        The Reminders card shows Microsoft To Do, the reminders app built into Windows, the same lists you see in To Do, Outlook and Teams. Without an account, BOO keeps its own reminders on this PC and pops a Windows notification when one is due. Type a time as you add one: “stretch in 20m”, “call mom at 5pm”, “pay rent tomorrow”.
      </Text>
      <Group title="Microsoft To Do" footer="Signing in happens on microsoft.com with a short code. BOO never sees your password; its sign-in is encrypted with your Windows account.">
        {ms.connected ? (
          <>
            <Row label="Connected" description={ms.account ?? undefined}>
              <HStack gap={2}>
                <Button label={ms.syncing ? 'Syncing…' : 'Sync now'} variant="secondary" size="sm" isDisabled={ms.syncing} onClick={() => void act.refreshMicrosoft()} />
                <Button label="Sign out" variant="ghost" size="sm" onClick={() => void act.microsoftSignOut()} />
              </HStack>
            </Row>
            {ms.lists.map((l, i) => (
              <Row key={l.id} label={l.title} description={l.isDefault ? 'Your default list' : undefined} last={i === ms.lists.length - 1}>
                <Switch label={`Show ${l.title}`} isLabelHidden value={enabled.length ? enabled.includes(l.id) : l.isDefault}
                  onChange={(on: boolean) => {
                    const base = enabled.length ? enabled : ms.lists.filter((x) => x.isDefault).map((x) => x.id);
                    void act.setPreference('enabledReminderListIDs', on ? [...new Set([...base, l.id])] : base.filter((x) => x !== l.id));
                  }} />
              </Row>
            ))}
          </>
        ) : ms.pending ? (
          <Row label="Enter this code on microsoft.com" description={`The page opened in your browser: ${ms.pending.url}`} last>
            <HStack gap={2} vAlign="center">
              <Text type="body" weight="semibold" style={codeStyle}>{ms.pending.code}</Text>
              <Button label="Cancel" variant="ghost" size="sm" onClick={() => void act.microsoftCancelSignIn()} />
            </HStack>
          </Row>
        ) : (
          <Row label="Connect your Microsoft account" description={ms.configured ? 'Personal, work or school accounts.' : 'Add the app’s Microsoft client ID below first.'} last>
            <Button label="Connect" variant="primary" size="sm" isDisabled={!ms.configured} onClick={() => void act.microsoftSignIn()} />
          </Row>
        )}
        {ms.error && <Text type="supporting" color="secondary" display="block">{ms.error}</Text>}
      </Group>
      <Group title="Card">
        <Toggle s={s} k="remindersTodayOnly" label="Only show reminders due today or overdue" last />
      </Group>
      <Group title="Advanced" footer="A Microsoft Entra app registration (public client, personal and work accounts, permissions Tasks.ReadWrite and Calendars.Read). Builds made with BOO_MS_CLIENT_ID already have one. See windows/README.md.">
        <Row label="Microsoft client ID" last>
          <HStack gap={2}>
            <TextInput label="Microsoft client ID" isLabelHidden width={300} placeholder="00000000-0000-0000-0000-000000000000" value={clientID} onChange={(v: string) => setClientID(v)} />
            <Button label="Save" variant="secondary" size="sm" isDisabled={clientID.trim() === s.preferences.microsoftClientID} onClick={() => void act.setPreference('microsoftClientID', clientID.trim())} />
          </HStack>
        </Row>
      </Group>
    </>
  );
}

const SLOT_INFO: Record<ICSSlot, { title: string; placeholder: string; steps: string; help?: string }> = {
  google: {
    title: 'Google Calendar', placeholder: 'https://calendar.google.com/calendar/ical/…/basic.ics',
    steps: 'Google Calendar → Settings → your calendar → Integrate calendar → copy “Secret address in iCal format”.',
    help: 'https://calendar.google.com/calendar/u/0/r/settings',
  },
  outlook: {
    title: 'Outlook (iCal link)', placeholder: 'https://outlook.office365.com/owa/calendar/…/calendar.ics',
    steps: 'Outlook on the web → Settings → Calendar → Shared calendars → Publish a calendar → copy the ICS link. Or connect your Microsoft account under Reminders.',
    help: 'https://outlook.office.com/calendar/options/calendar/SharedCalendars',
  },
  apple: {
    title: 'Apple Calendar (iCloud)', placeholder: 'webcal://p01-caldav.icloud.com/published/2/…',
    steps: 'On icloud.com/calendar, share a calendar as Public Calendar and copy the link (webcal:// works).',
    help: 'https://www.icloud.com/calendar/',
  },
  other: { title: 'Other ICS feed', placeholder: 'https://…/calendar.ics', steps: 'Any https:// or webcal:// link that serves an .ics file.' },
};

function Calendar({ s }: { s: AppState }) {
  return (
    <>
      <Text type="body" color="secondary" display="block">
        BOO reads about two weeks of events. Events are read-only: BOO never creates or edits them. Links are encrypted with your Windows account.
      </Text>
      <Group title="Microsoft account" footer={s.microsoft.connected ? undefined : 'Connect it under Reminders to bring in your Outlook / Microsoft 365 calendar too.'}>
        <Toggle s={s} k="showMicrosoftCalendar" label="Show my Outlook / Microsoft 365 calendar" description={s.microsoft.account ?? 'Not connected'} last />
      </Group>
      {s.calendarFeeds.map((f) => <FeedRow key={f.slot} slot={f.slot} configured={f.configured} hint={f.hint} error={f.lastError} />)}
      <Group title="Display">
        <Toggle s={s} k="showEventTitles" label="Show event titles in the pill" description="Off shows “Meeting”, handy when sharing your screen." />
        <Row label={s.calendarSyncing ? 'Syncing…' : s.calendarLastSync ? `Last synced ${new Date(s.calendarLastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet'}
          description={`${s.events.length} events`} last>
          <Button label="Sync now" variant="secondary" size="sm" onClick={() => void act.refreshCalendar()} />
        </Row>
      </Group>
    </>
  );
}

function FeedRow({ slot, configured, hint, error }: { slot: ICSSlot; configured: boolean; hint: string | null; error: string | null }) {
  const info = SLOT_INFO[slot];
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Group title={info.title} footer={info.steps}>
      {configured ? (
        <Row label="Connected" description={error ?? hint ?? undefined} last>
          <Button label="Remove" variant="ghost" size="sm" onClick={() => void act.removeCalendarFeed(slot)} />
        </Row>
      ) : (
        <HStack gap={2} vAlign="end" style={rowPadding}>
          <StackItem size="fill">
            <TextInput label={`${info.title} link`} isLabelHidden placeholder={info.placeholder} value={value} onChange={(v: string) => setValue(v)}
              status={msg ? { type: 'error', message: msg } : undefined} />
          </StackItem>
          <Button label={busy ? 'Checking…' : 'Connect'} variant="primary" isDisabled={!value.trim() || busy} onClick={async () => {
            setBusy(true); setMsg(null);
            const r = await act.setCalendarFeed(slot, value);
            setBusy(false);
            if (r.ok) setValue(''); else setMsg(r.error ?? 'Could not add the calendar.');
          }} />
          {info.help && <Button label="Where is it?" variant="ghost" onClick={() => void act.openURL(info.help!)} />}
        </HStack>
      )}
    </Group>
  );
}

const PROVIDER_HELP: Record<UsageProviderID, string> = {
  claude: 'Your 5-hour and weekly limits, through Claude Code’s own sign-in. Needs a Claude Pro or Max plan. If Claude Code isn’t installed, Connect installs it with Anthropic’s official installer and signs you in.',
  codex: 'Your live limits from your ChatGPT account, with Codex’s session logs as the offline fallback. If Codex isn’t installed, Connect installs it with npm and signs you in.',
  cursor: 'Plan usage for the account signed in to the Cursor app. Without the app, the cursor-agent sign-in still connects, but Cursor shares no numbers then.',
};

const STATE_TEXT: Record<string, string> = {
  connected: 'Connected', signedOut: 'Installed, not signed in', notInstalled: 'Not installed', unknown: 'Checking…', waiting: 'Connecting…', failed: 'Not connected',
};

/** One Connect press per provider (Mac 1.0.1): BOO detects a sign-in, or installs and signs in for you, then carries on by itself. */
function Providers({ s }: { s: AppState }) {
  return (
    <>
      <Text type="body" color="secondary" display="block">Press Connect once: BOO finds your existing sign-in, or installs and signs in with the provider’s own tools in a PowerShell window, then picks it up by itself. BOO never sees a password and never invents a percentage.</Text>
      {(['claude', 'codex', 'cursor'] as UsageProviderID[]).map((id) => {
        const enabled = id === 'claude' ? s.preferences.showClaudeMeter : id === 'codex' ? s.preferences.showCodexMeter : s.preferences.showCursorMeter;
        const p = s.providers[id];
        const snap = s.usage.find((u) => u.provider === id);
        const status = enabled && p.state === 'connected' ? `Connected${snap?.planLabel ? ` · ${snap.planLabel}` : ''}` : STATE_TEXT[p.state];
        return (
          <Group key={id} title={PROVIDER_NAMES[id]} footer={PROVIDER_HELP[id]}>
            <Row label={status} description={p.detail || (p.state === 'failed' ? 'Press Connect to try again.' : undefined)} last={!(enabled && snap)}>
              <HStack gap={2}>
                {p.state === 'waiting' ? (
                  <Button label="Cancel" variant="ghost" size="sm" onClick={() => void act.cancelConnect(id)} />
                ) : enabled ? (
                  <>
                    <Button label="Usage page" variant="ghost" size="sm" onClick={() => void act.openUsagePage(id)} />
                    <Button label="Disconnect" variant="secondary" size="sm" onClick={() => void act.disconnectProvider(id)} />
                  </>
                ) : (
                  <Button label="Connect" variant="primary" size="sm" onClick={() => void act.connectProvider(id)} />
                )}
              </HStack>
            </Row>
            {enabled && snap && (snap.windows.length ? snap.windows.map((w, i) => (
              <Row key={w.name} label={w.name} description={resetLabel(w, Date.now()) ?? undefined} last={i === snap.windows.length - 1 && !snap.statusMessage}>
                <Badge label={w.usedPercent == null ? 'unknown' : `${Math.round(w.usedPercent)}% used`} />
              </Row>
            )) : null)}
            {enabled && snap?.statusMessage && <Row label={snap.statusMessage} last />}
          </Group>
        );
      })}
      <HStack><Button label="Refresh now" variant="secondary" onClick={() => void act.refreshUsage()} /></HStack>
    </>
  );
}

function KeepAwake({ s }: { s: AppState }) {
  const k = s.keepAwake;
  return (
    <Group title="Keep Awake" footer={k.hasLid ? 'With the lid option on, BOO sets “When I close the lid” to “Do nothing” while Keep Awake runs and puts your setting back when it ends, even after a crash.' : 'This PC has no lid setting, so only the timer and screen options apply.'}>
      <Row label={k.statusText}>
        <Button label={k.isActive ? 'Stop' : 'Start'} variant="primary" size="sm" onClick={() => void (k.isActive ? act.stopKeepAwake() : act.startKeepAwake(k.selectedHours))} />
      </Row>
      <Row label="Duration">
        <Slider label="Duration" isLabelHidden width={220} min={0.25} max={12} step={0.25} valueDisplay="text" formatValue={(v: number) => (v < 1 ? `${Math.round(v * 60)} min` : `${v} h`)}
          value={k.selectedHours} onChange={(v: number) => void act.setKeepAwakeHours(v)} />
      </Row>
      <Toggle s={s} k="keepScreenOn" label="Keep the screen on" description="Off lets the display sleep while the PC stays awake." />
      <Toggle s={s} k="keepAwakeDuringFocus" label="Keep awake during focus sessions" last={!k.hasLid} />
      {k.hasLid && <Toggle s={s} k="attemptLidClosedAwake" label="Stay awake with the lid closed" last />}
    </Group>
  );
}

function Privacy({ s }: { s: AppState }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <Group title="Your data" footer="Tasks, notes, reminders, focus history, Buddy Pass data and cached calendar details stay on this PC in %APPDATA%\BOO. Calendar links and sign-ins are encrypted with Windows DPAPI. BOO sends none of it anywhere.">
        <Row label="Export your data as JSON">
          <Button label="Export…" variant="secondary" size="sm" onClick={async () => { const p = await act.exportData(); setMsg(p ? `Exported to ${p}` : null); }} />
        </Row>
        <Row label="Delete all BOO data from this PC" description={msg ?? undefined} last>
          <Button label="Delete…" variant="destructive" size="sm" onClick={async () => { if (await act.deleteAllData()) setMsg('All data deleted.'); }} />
        </Row>
      </Group>
      <Group title="Screen sharing">
        <Toggle s={s} k="hideFromScreenCapture" label="Hide BOO from screenshots and screen sharing" />
        <Toggle s={s} k="showEventTitles" label="Show event titles in the pill" last />
      </Group>
    </>
  );
}

function WhatsNew() {
  const releases: { version: string; items: string[] }[] = [
    { version: 'BOO for Windows 1.0.3', items: [
      '442 animated pixel companions from Pixel It Up by Wajahat Karim, with search and categories. Hover one to see it move.',
      'Pixel-art outfits that fit each pixel companion.',
      'Update BOO from Settings → Support / About.',
      'The Companion page keeps your preview, name and outfits in view while you browse.',
    ] },
    { version: 'BOO for Windows 1.0.2', items: [
      'Files tab: drop files on the shelf to keep them at hand, drag them back out, or send them with Windows Share. Dragging a file onto the pill opens it.',
      'Features page: switch any part of BOO on or off, or start from Minimal, Balanced or Everything.',
      'Pill colors, and width settings for the pill with and without music.',
      'A smoother, shorter panel: it grows out of the pill and closes back into it.',
      'Play, pause and seek respond at once, and lyrics light up exactly as they are sung, for covers and re-releases too.',
      'Calendar links refresh every minute, and a completed task stays listed for 3 seconds before it hides.',
      'The Claude meter renews itself after Claude Code has sat unused.',
    ] },
    { version: 'BOO for Windows 1.0.1', items: [
      'Music player for Spotify, Apple Music and other players: waves in the pill, play or pause right there, and a Music tab with artwork, a progress bar you can drag, and lyrics that follow the song.',
      'Provider accounts rebuilt: press Connect once and BOO finds your sign-in, or installs and signs in for you, then carries on by itself.',
      'Codex reads your live account usage; Cursor reads usage from the signed-in Cursor app.',
      'The panel remembers the tab you left open.',
      'Hide BOO from the pill or the tray, and the panel is calmer and tidier.',
    ] },
    { version: 'BOO for Windows 1.0', items: [
      'The BOO pill at the top of your screen, opened by hover, click or Ctrl + Alt + B.',
      'Reminders with Microsoft To Do, and calendars from Outlook, Google and iCloud with one-click Join.',
      'Keep Awake with a mug you fill to choose how long, focus timer, tasks, notepad, Insights and the Buddy Pass.',
    ] },
  ];
  return (
    <>
      {releases.map((r) => (
        <Group key={r.version} title={r.version}>
          {r.items.map((t, i) => <Row key={i} label={t} last={i === r.items.length - 1} />)}
        </Group>
      ))}
    </>
  );
}

function UpdateRow({ s }: { s: AppState }) {
  const u = s.update;
  const check = <Button label={u.kind === 'failed' ? 'Try again' : 'Check again'} variant="secondary" size="sm" onClick={() => void act.checkForUpdates()} />;
  switch (u.kind) {
    case 'idle': case 'checking': return <Row label="Updates" description="Checking…" />;
    case 'upToDate': return <Row label="Updates" description="You’re up to date.">{check}</Row>;
    case 'noRelease': return <Row label="Updates" description="No Windows release has been published yet.">{check}</Row>;
    case 'failed': return <Row label="Updates" description={u.message}>{check}</Row>;
    case 'installing': return <Row label="Updates" description={u.step} />;
    case 'available': return (
      <Row label="Updates" description={`BOO ${u.version} is available.${u.canInstall ? '' : ' This copy can’t replace itself, so download it from the release page.'}`}>
        <HStack gap={2}>
          <Button label={u.canInstall ? 'Release notes' : 'Release page'} variant="ghost" size="sm" onClick={() => void act.openURL(u.notesURL)} />
          {u.canInstall && <Button label="Update now" variant="primary" size="sm" onClick={() => void act.installUpdate()} />}
        </HStack>
      </Row>
    );
  }
}

function About({ s }: { s: AppState }) {
  useEffect(() => void act.checkForUpdates(), []);
  return (
    <>
      <HStack gap={4} vAlign="center">
        <CompanionFace lookID={s.companion.appearanceID} size={64} outfit={s.companion.outfit} />
        <VStack gap={0}>
          <Heading level={3}>BOO for Windows</Heading>
          <Text type="supporting" color="secondary">Version {s.version} · open source</Text>
        </VStack>
      </HStack>
      <Group>
        <UpdateRow s={s} />
        <Row label="Source code and issues"><Button label="Open GitHub" variant="secondary" size="sm" onClick={() => void act.openURL('https://github.com/connect-abdullah/Boo_Notch')} /></Row>
        <Row label="Quit BOO" last><Button label="Quit" variant="ghost" size="sm" onClick={() => void act.quit()} /></Row>
      </Group>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <Theme theme={themes[defaultThemeSlug]} mode="dark">
    <App />
  </Theme>,
);
