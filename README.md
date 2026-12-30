# Boo Notch

**A focus companion that lives in your Mac's notch, or at the top of your Windows screen.**

Boo Notch puts a small pixel companion in your Mac's notch, or in a pill at the top of your Windows screen. From there you can run a focus timer, keep a task list and daily notepad, see your next meeting and join it in one click, and check your AI usage limits for Claude, Codex and Cursor.

[![Watch the Boo Notch demo video](boo_notch_fk/public/images/hero-poster.jpg)](https://youtu.be/rmOhtfRQj2Q)

Boo Notch is open source.

> **Platform support**
> - **macOS:** Apple Silicon (M-series), macOS 14 (Sonoma) or later. Intel Macs are not supported by the packaged build.
> - **Windows:** Windows 10 (version 2004 or later) or Windows 11, 64-bit. See [windows/README.md](windows/README.md) for what differs from the Mac app.
> - There is no iPhone or iPad app.

---

## Features

This list describes the Mac app. The Windows app has nearly all of it; [windows/README.md](windows/README.md) lists what differs.

### Notch companion
- Collapsed pill in the notch, expanded panel on click, hover, or **⌃⌥B**.
- Works on Macs without a notch too (a top-edge pill).
- Pixel companion that reacts to what you are doing: idle, focusing, resting, on a break, in a meeting, and more.
- Holiday outfits (Halloween, winter, New Year, Eid), with a manual override.
- **Buddy Pass**: a shareable card with your local stats. Copy or save it as an image.
- Full Settings window with sidebar sections.

### Focus timer
- Pomodoro-style focus sessions with timed breaks.
- Manual pause, and pause on lock or sleep. Focus does not resume on its own after wake.
- Start a focus session straight from a task.

### Tasks and notepad
- Local task list: add, edit in place, complete, reorder. Long lists page with `+MORE`.
- Optional link on each task, opened with one click.
- Apple Reminders: pick the lists to show and mark reminders complete from Boo Notch.
- A daily notepad card, one note per day.

### Calendar and meetings
- Reads upcoming events (about two weeks) from:
  - **Apple Calendar**, including Google and Outlook accounts added in macOS System Settings → Internet Accounts.
  - **Google Calendar, Outlook, and Apple iCloud** through their iCal links. Any other calendar that publishes an iCal link works too.
- Duplicate events across sources are merged.
- Meetings: set how many minutes before a meeting it appears, then **JOIN** or **OPEN CALENDAR**. While you are on a call, the panel shows **ON A CALL** until you end the meeting.
- Calendar events are **read-only**. Boo Notch does not create or edit them.
- **Sync with iPhone and Apple Watch:** Boo Notch has no iPhone or Watch app. Your calendars and Reminders stay in sync with those devices through iCloud, and Boo Notch shows what is in them on your Mac.

### Claude Code in the notch
- Open the Claude Code tab and click **Connect**. Boo then tells you when a task is done, stops with an error or has a question for you.
- When Claude needs permission, the notch shows what it wants to run or change, with **Allow**, **Always allow** and **Deny**. Point at **Always allow** to see what it covers. You can still answer in Claude itself; whichever comes first counts.
- The tab lists your running tasks, one per row, with the same buttons.
- Works with Claude Code in a terminal, in your editor and in the Claude desktop app. Tasks that are already running show up from their next message on. Scripted runs (`claude -p`) are left alone.
- Each computer shows its own tasks. Connecting adds a hook to `~/.claude/settings.json` (a copy is kept as `settings.json.boo-backup`); it talks to Boo on the same computer only. **Disconnect** takes it out again, and while Boo is closed Claude Code works as usual.

### Sync between your Mac and your PC
- Pair the two once with a code: **Settings → Sync with PC** on the Mac, **Settings → Sync with Mac** in Windows.
- Kept the same on both: tasks, notes, finished focus sessions, calendar links, and the Claude, Codex and Cursor sign-ins the usage meters read with.
- Apple Reminders from the Mac show on the PC. Tick one or add one there and it is saved in Apple Reminders.
- Not synced: your companion, the look of the notch or pill, and your shortcut.
- Direct and encrypted, over your own network: no account, no server. Both computers need to be awake, on the same Wi-Fi, with Boo open. Apart, each keeps working and they catch up when they meet. Office, university and guest Wi-Fi often block it.
- Edited the same note on both while apart? Both texts are kept. For a task, the later change wins.

### AI usage meters
Meters are off by default. Turn on the providers you use under **Settings → Provider Accounts**. Only enabled meters appear in the notch.

- **Claude**: shows your 5-hour and weekly usage limits. Turning it on adds a small status-line script to `~/.claude/settings.json` (a backup is kept). Requires a Claude Pro or Max plan.
- **Codex**: shows your usage limits from the session logs Codex already writes to `~/.codex/sessions`.
- **Cursor**: shows your plan usage, read with the sign-in of the Cursor app on your computer. On a Mac, macOS asks once to let Boo read it. With only the Cursor CLI signed in, no number can be shown.

Boo Notch never invents a percentage. If a provider does not report a value, the meter says so.

### Keep Awake
- Keep your Mac awake for a set time, from a duration slider.
- Option to keep it awake only during a focus session.
- **Limitation:** closing the lid still puts an Apple Silicon Mac to sleep unless it is in clamshell mode (power and usually an external display). Boo Notch cannot override that.

### Do Not Disturb during focus
- Turn on **Turn on Do Not Disturb during focus** in **Settings → Focus** (on by default). When a focus session starts, Boo turns on Do Not Disturb on your Mac. When the session ends, is paused, or is cancelled, Boo turns it off again.
- **iPhone:** Boo cannot reach your iPhone directly. Turn on **Share across devices** for Do Not Disturb, on the Mac and on the iPhone (Settings → Focus → Do Not Disturb). Then the iPhone follows the Mac. Settings has a button that opens the Mac's Focus pane.
- **Your own Do Not Disturb is safe.** If Do Not Disturb was already on when a session started, Boo leaves it on and does not turn it off at the end.

**Why Boo needs two shortcuts.** macOS has no public API that lets an app turn Focus on or off. The only supported route is the Shortcuts app's **Set Focus** action. So Boo writes two small shortcuts for you, **BOO DND On** and **BOO DND Off**, signs them with Apple's `shortcuts sign` tool, and opens them. Each opens in Shortcuts with an **Add** button. Click **Add** once for each. Boo asks you once, and it does not open them again on its own. If you delete them, press **Set up shortcuts** in Settings to add them back.

**What Boo reads.** To know whether Do Not Disturb was already on, Boo reads your Focus status (on or off only; it cannot see which Focus you use). macOS asks for permission once. Boo never reads your notifications.

**Limits.** Boo can't tell which Focus you have on, only that one is on. The Shortcuts actions are documented by Apple only in part, so if a future macOS changes them, the shortcuts may need to be re-added with **Set up shortcuts**.

### Privacy
- Tasks, notes, focus history, Buddy Pass data and cached calendar details are stored on your Mac.
- Calendar links, OAuth tokens and API keys are stored in the macOS Keychain.
- Boo Notch does not send task titles, notes, URLs, meeting details or credentials anywhere, except straight to your own PC if you pair one. It shares the short-lived access tokens the usage meters read with, never a password or a refresh token.
- Opening **Settings → Support / About** asks GitHub for the latest release, to tell you if an update is available. Nothing about you or your data is sent.
- You can export your local data as JSON, or delete it.

---

## Download

Get the Mac app from the [latest release](https://github.com/connect-abdullah/Boo_Notch/releases/latest) and the Windows app from the same page.

| File | What it is | Requirements | Download |
|---|---|---|---|
| **BOO.dmg** | Mac app. Open it and drag **BOO** into **Applications**. | Apple Silicon Mac, macOS 14 or later | [Download BOO.dmg](https://github.com/connect-abdullah/Boo_Notch/releases/latest/download/BOO.dmg) |
| **BOO-Setup-1.0.7.exe** | Windows installer. No admin rights needed. BOO updates itself. | Windows 10 (version 2004 or later) or Windows 11, 64-bit | [Download for Windows](https://github.com/connect-abdullah/Boo_Notch/releases/download/v1.0.7/BOO-Setup-1.0.7.exe) |
| **BOO-Portable-1.0.7.exe** | Windows, runs without installing | Same as above | [Download portable](https://github.com/connect-abdullah/Boo_Notch/releases/download/v1.0.7/BOO-Portable-1.0.7.exe) |
| Source code | Build it yourself, see [Set up locally](#set-up-locally) | Xcode on an Apple Silicon Mac, or Node.js 20+ on Windows | [View on GitHub](https://github.com/connect-abdullah/Boo_Notch) |

**First launch on Windows:** the installer is not code-signed yet, so SmartScreen may show "Windows protected your PC". Click **More info**, then **Run anyway**.

**First launch on a Mac:** I don't have an Apple Developer account yet, so this build is ad-hoc signed and not notarized by Apple. macOS will show a warning the first time you open it. This is expected and the app is not damaged.

1. Open **BOO** from Applications, then click **Done** on the warning.
2. Go to **System Settings → Privacy & Security**, scroll to **Security**, and click **Open Anyway**.
3. Confirm with your Mac password or Touch ID.

Full steps, the Terminal alternative (`xattr`) and checksum verification are in **[docs/INSTALL.md](docs/INSTALL.md)**.

---

## Set up locally

These steps build the Mac app from source. For Windows, see [Windows](#windows).

### Requirements
- An Apple Silicon Mac running macOS 14 or later
- Xcode 27 or later, with the command line tools installed
- Optional: [XcodeGen](https://github.com/yonaskolb/XcodeGen) if you change `project.yml`

### 1. Clone the repository

```bash
git clone https://github.com/connect-abdullah/Boo_Notch.git
cd Boo_Notch
```

### 2. (Optional) Regenerate the Xcode project

The Xcode project is generated from `project.yml`. Only run this if you changed `project.yml`.

```bash
xcodegen generate
```

### 3. Build and run

Open the project in Xcode and press **Run**:

```bash
open BOO.xcodeproj
```

Or build from the terminal:

```bash
xcodebuild -project BOO.xcodeproj -scheme BOO \
  -configuration Debug -destination 'platform=macOS,arch=arm64' \
  CODE_SIGN_IDENTITY="-" AD_HOC_CODE_SIGNING_ALLOWED=YES build
```

### 4. Run the tests

```bash
xcodebuild -project BOO.xcodeproj -scheme BOO \
  -destination 'platform=macOS,arch=arm64' \
  CODE_SIGN_IDENTITY="-" AD_HOC_CODE_SIGNING_ALLOWED=YES test
```

### 5. Package a DMG (optional)

```bash
./scripts/package_dmg.sh   # writes dist/BOO.dmg
```

### 6. Publish a release (maintainers)

GitHub builds and publishes the Mac and Windows downloads. Set the new version in `project.yml`, `BOO.xcodeproj` and `windows/package.json`, write `docs/RELEASE_NOTES.md`, push to `main`, then push the tag:

```bash
git tag v1.2.3 && git push origin v1.2.3
```

The [Release workflow](.github/workflows/release.yml) stops before publishing if a version doesn't match the tag, or if a test or build fails.

---

## Permissions

Boo Notch asks for permission only when a feature needs it.

| Permission | Why it is needed |
|---|---|
| Calendar (Full Access) | Read upcoming meetings |
| Reminders (Full Access) | Show your lists and mark reminders complete |
| Notifications (optional) | Meeting and focus alerts |
| Accessibility (optional) | Global hotkey when Boo Notch is not focused |
| Focus status (optional) | Check whether Do Not Disturb was already on before a focus session |

If Reminders access gets stuck, open **Settings → Reminders** and use **Reset permission & ask again**. That clears only Boo Notch's own Reminders entry.

---

## Roadmap

These are planned, not yet built.

### Product
- Voice capture: type or say a new task
- Claude and Cursor MCP allow and deny controls in the notch
- A "Clips" suite for screenshots
- Localization into 25 languages
- Live Cursor and Codex quota APIs, once the providers officially support them

### Distribution
- Developer ID Application signing
- Apple notarization and stapling, so the DMG opens without warnings
- Universal binary (Apple Silicon and Intel)
- Mac App Store packaging, if requested

---

## Project layout

```text
BOO/
  App/           Bootstrap, dependency injection, preferences, theme
  Platform/      Notch window, Settings window, Keychain, hotkey, screen geometry
  Features/      Notch, Companion, Tasks, Focus, Calendar, Usage, Settings, Keep Awake, Notepad
  Persistence/   SwiftData models and export
  Resources/     Info.plist, entitlements, assets
  Tests/         Unit and integration tests
dist/            Where package_dmg.sh writes BOO.dmg
scripts/         Packaging and install scripts
windows/         The Windows app (Electron + TypeScript), see windows/README.md
```

---

## Windows

The Windows version lives in [`windows/`](windows/). It is an Electron + TypeScript port of the same features. Windows PCs have no notch, so BOO sits in a pill at the top centre of the screen. It opens on hover, on a click, or with **Ctrl + Alt + B**.

```powershell
cd windows
npm install
npm run dev       # run it
npm test          # unit tests
npm run package   # writes BOO-Setup-<version>.exe and BOO-Portable-<version>.exe to windows/release
```

Apple Reminders and Apple Calendar have no Windows API. On Windows, reminders are BOO's own list (or your Mac's, when the two are paired) and calendars come from iCal links (Google, Outlook, iCloud). Signing in to Microsoft To Do and Outlook needs a Microsoft app ID, which the 1.0.7 download does not include yet. Details are in [windows/README.md](windows/README.md).

---

## Contributing

Issues and pull requests are welcome. For larger changes, open an issue first so we can talk about the approach.

## License

Boo Notch is released under the [MIT License](LICENSE). Copyright (c) 2026 M Abdullah.

Pixel companions are from [Pixel It Up](https://shipkaro.dev/pixels) by Wajahat Karim, [MIT License](BOO/Resources/PixelItUp-LICENSE.txt).
