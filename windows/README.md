# BOO for Windows

The Windows version of Boo Notch. Windows PCs have no notch, so BOO lives in a small pill at the top centre of the screen. Hover it, click it, or press **Ctrl + Alt + B** to open the panel.

It is a port of the macOS app in [`../BOO`](../BOO), built with Electron, TypeScript and React. The behaviour, data model and look follow the Swift code. Each port says which Swift file it comes from. The Settings window is built with [Astryx](https://www.npmjs.com/package/@astryxdesign/core), and the Keep Awake mug is a [Hairline](https://www.npmjs.com/package/@lucasmarkes/hairline) figure.

▶ [Every feature, recorded live (2½ min)](demo/BOO-Windows-all-features.mp4) · [45-second overview](demo/BOO-Windows-demo.mp4)

The videos were recorded with version 1.0.1. One clip per feature is in [`demo/clips`](demo/clips): the pill, tasks, Pomodoro, reminders, notepad, calendar and meetings, usage meters, Insights, Keep Awake, music, Buddy Pass, hiding BOO, and each Settings section.

## Requirements

- Windows 10 (version 2004 or later) or Windows 11, 64-bit
- To build: Node.js 20 or later

## Features

| Feature | Windows build |
|---|---|
| Do Not Disturb | Turns on Windows Focus during focus sessions, never turning off one you started. Windows gates this API (a Limited Access Feature), so it works only in builds that carry Microsoft's unlock token (`BOO_FOCUS_LAF_TOKEN`, `BOO_FOCUS_LAF_ATTESTATION`); otherwise the option says so. |
| Collapsed pill / expanded panel | Top-centre pill on the main display, or on the display you are using. Right-click it (or use the tray) to **hide BOO**; the tray or the shortcut brings it back, and BOO never lets both the pill and the tray icon be off. Opens on hover, click, the tray icon, or Ctrl + Alt + B (set your own keys in Settings → General; it says so if another app already uses them). Closes when the pointer leaves, on Esc, or on a click elsewhere. Hides while another app is full screen and stays above every other window. Seven pill colors, and a width for the pill with and without music. |
| Files | Drop files on the shelf to keep them at hand, drag them back out, or send them with **Windows Share** (Nearby Sharing and your apps), the Windows counterpart of AirDrop. Dragging a file onto the pill opens the tab. Files stay where they are; the shelf empties when BOO quits. |
| Features page | Switch any part of BOO on or off, or start from Minimal, Balanced or Everything. Switching a part off also stops its background work. |
| Updates | Settings → Support / About looks for a newer Windows installer among this repository's GitHub releases. One click downloads it, checks its SHA-256, installs it and reopens BOO. The portable build links to the release page instead. |
| Companion, moods, looks, outfits, holiday outfits | Same as Mac: the 11 original BOOs and 442 animated [Pixel It Up](https://shipkaro.dev/pixels) companions by Wajahat Karim, with search and categories, 8 outfits, and a mood that follows focus, meetings and feeding. The pixel art is read from the Mac app's `BOO/Resources` at build time. |
| Focus timer | Pomodoro with short/long breaks, auto-start options, pause on lock or sleep, focus on a task. |
| Tasks | Add, edit (double-click), complete, delete, drag to reorder, optional link. |
| Reminders | **Microsoft To Do**, the reminders app built into Windows (the same lists as To Do, Outlook and Teams): show the lists you pick, complete and add. Without an account, BOO keeps its own reminders and pops a Windows notification when one is due. Times are read from what you type: "stretch in 20m", "call mom at 5pm", "pay rent tomorrow". |
| Notepad | One note per day, word count. |
| Calendar and meetings | Your **Outlook / Microsoft 365 calendar** through the same Microsoft sign-in, plus iCal links for Google, iCloud or any other feed. Join button for Zoom, Meet, Teams and Webex, in the panel and on the pill as a meeting nears. Windows notification before a meeting; click it to join. Outlook's Windows time-zone names are understood. |
| Insights | Last 7 days, streak, best hours. |
| Buddy Pass | Same card. Save as PNG or copy to the clipboard. |
| Music | What **Spotify** or **Apple Music** is playing, through Windows' own media controls (Media Player too; browsers and other players with a toggle). Waves in the pill, with play/pause right there; a Music tab with artwork, a progress bar you can drag, previous/next, and lyrics from LRCLIB that light up as they are sung (LRCLIB only receives the song, artist, album and length). Off in Settings → General. |
| AI usage meters | One **Connect** press per provider: BOO finds the sign-in, or installs and signs in with the provider's own tools in a visible PowerShell window, then picks it up by itself. **Claude Code**: its sign-in in `%USERPROFILE%\.claude\.credentials.json`, renewed through Claude Code itself when it has expired; if it isn't installed, Anthropic's official `install.ps1`. **Codex**: live account usage, with the session logs as the fallback; installs with npm. **Cursor**: plan usage from the signed-in Cursor app. Meters are off until connected. |
| Keep Awake | Prevents sleep for a set time, with the screen on or off. Point at the mug to fill it and click to choose how long. On a laptop, **Stay awake with the lid closed** sets "When I close the lid" to "Do nothing" while it runs and puts your setting back afterwards (also after a crash), the Windows version of the Mac's `pmset disablesleep`. |
| Claude Code | After **Connect** in its tab: the pill says when a task is done or needs you, and shows permission requests with Allow, Always allow and Deny. The tab lists running tasks. Works through hooks in `%USERPROFILE%\.claude\settings.json`, with Git Bash or PowerShell. Claude Code inside WSL has its own settings and isn't covered. |
| Sync with Mac | Pair with BOO on a Mac on the same network (Settings → Sync with Mac): tasks, notes, focus history, calendar links, provider sign-ins and Apple Reminders. The PC connects to the Mac on TCP port 47816, so Windows Firewall has nothing to allow. The protocol is described in `src/core/sync.ts`. |
| Privacy | Local JSON in `%APPDATA%\BOO`. Calendar links encrypted with Windows DPAPI. Hidden from screen capture and sharing by default. Export or delete everything from Settings. |

### Differences from the Mac app

- **Reminders and Calendar** come from your Microsoft account (Microsoft To Do and Outlook) instead of Apple's EventKit, which has no Windows version. iCal links still work for any calendar. Paired with a Mac, BOO shows its Apple Reminders.
- **Windows Share** replaces AirDrop in the Files tab.
- **No timer capsule beside a notch.** That Mac 1.0.1 feature is for MacBook hardware notches; the Windows pill already holds the timer.
- **Sounds.** Windows has no "Pop" or "Glass" system sounds, so BOO synthesises similar ones.
- **Opaque panel.** Windows shows anything behind a translucent window too clearly, so the panel is solid.

## Microsoft account (To Do and Outlook calendar)

Sign-in uses Microsoft's device code flow: BOO shows a short code, you enter it on microsoft.com, and BOO never sees your password. The refresh token is encrypted with DPAPI. It needs a free app registration, made once by whoever ships BOO:

1. [Microsoft Entra admin center](https://entra.microsoft.com) → App registrations → **New registration**. Supported accounts: *Accounts in any organizational directory and personal Microsoft accounts*. No redirect URI.
2. Authentication → **Allow public client flows: Yes**.
3. API permissions → Microsoft Graph → Delegated: `Tasks.ReadWrite`, `Calendars.Read`, `User.Read`, `offline_access`.
4. Copy the **Application (client) ID**, then either build with it (`$env:BOO_MS_CLIENT_ID = "<id>"; npm run package`) or paste it in Settings → Reminders → Advanced.

There is no secret to ship: a public client has none.

## Develop

```powershell
cd windows
npm install
npm run dev        # build and run with DevTools allowed
npm test           # unit tests (core logic, ported from the Swift tests)
npm run typecheck
```

To keep your own data out of the way while developing, point BOO at a scratch profile. To try the calendar, give it a feed (both variables work only in unpackaged runs):

```powershell
$env:BOO_USER_DATA = "$env:TEMP\boo-dev"
$env:BOO_DEV_ICS = "https://example.com/calendar.ics"
npm run dev
```

### Layout

```
src/
  shared/types.ts      data model and the IPC action list
  themes/boo/          the Astryx theme for Settings (neutral, with BOO's lavender accent)
  core/                platform-free logic with unit tests (focus engine, tasks, iCal parser,
                       meetings, usage parsers, companion, insights)
  main/                Electron main process: windows, tray, hotkey, power events,
                       persistence, calendar sync, usage meters, Keep Awake
  renderer/            React UI: notch/ (pill and panel), settings/ (Astryx), components/,
                       figures/ (the Hairline kernel and the mug figure)
scripts/build.mjs      esbuild bundle into dist/
scripts/make-icons.mjs renders the companion into assets/ and build/icon.ico
test/                  vitest
```

The main process owns all state and sends one snapshot to both windows whenever it changes. The renderers are sandboxed and can only call the actions listed in `Actions` (`src/shared/types.ts`) through the preload bridge.

## Releasing an update

BOO finds an update only when a published (not draft or pre-release) release of `connect-abdullah/Boo_Notch` has an asset named `BOO-Setup-<version>.exe` with a higher version than the installed one. It can sit in the same release as `BOO.dmg`. The version is `build.buildVersion` in `package.json`; a Windows-only release adds a fourth number (1.0.3.1) and leaves `version` alone, because npm accepts only three.

Publish a Windows-only release with `gh release create --latest=false`. The Mac app and the website read GitHub's "latest" release and expect `BOO.dmg` in it. GitHub computes the checksum by itself.

## Package

```powershell
npm run package
```

This writes two files to `release/`:

- `BOO-Setup-<version>.exe`: installer for the current user, no admin needed
- `BOO-Portable-<version>.exe`: runs without installing

The builds are not code-signed, so Windows SmartScreen may warn on first launch. Click **More info → Run anyway**.
