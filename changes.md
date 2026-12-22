# Changes

Everything changed in this round of work, and what was deliberately left alone.
Commits are on `main` (`origin/main`). No Claude attribution is in any commit.

## 1. Pill color themes
- `BOO/App/Theme.swift`: new `PillTheme` enum (Midnight, Graphite, Lavender, Ocean, Forest, Rose, Amber). `NotchBlobBackground` reads the choice from `UserDefaults` key `boo.pillTheme` and is now fully opaque (was 0.94 opacity).
- `BOO/Features/Notch/CollapsedNotchView.swift`: the capsule beside the notch uses the theme color.
- `BOO/Features/Settings/GeneralSettingsView.swift`: "Pill color" picker.
- Default is Midnight = solid black, so the pill blends with the hardware notch (the video showed a grey seam).
- Not changed: the expanded panel color (`BOOTheme.panelBackground`) and every card color.

## 2. Collapse behind the notch when music stops
- `NowPlayingService.swift`: the pill stays 5 s after a pause (was 60 s).
- `NotchWindowController.refreshCollapsedLayout()`: pill width changes now animate (0.28 s) instead of snapping; honors Reduce motion.
- Not changed: the notch-less Mac layout beyond the width below; the capsule logic.

## 3. Narrower music pill
- Pill is notch width + 60 pt (was + 120). Macs without a notch: 200 pt (was 240).
- `MusicPlayerView.swift`: side padding 14 → 8, waves/play button frame 30 → 22 wide.
- Interpreted from the video frames (art overlapped the menu-bar "Help" item). I could not hear the video's audio.

## 5. Features page (everything on/off)
- New `BOO/Features/Settings/Feature.swift`: `Feature` enum, `AppPreferences` helpers (`isOn`, `setFeature`, `applyPreset`) and `FeaturesSettingsView`.
- `AppPreferences.swift`: new persisted `disabledFeatures` (key `boo.disabledFeatures`); empty = everything on, so existing installs are unchanged.
- Settings → **Features** page with toggles for Tasks, Focus timer, Reminders, Notepad, Calendar & meetings, Companion, Buddy Pass, Insights, Usage meters, Keep Awake, Files & AirDrop, Global shortcut, plus Music, Sound effects and the menu-bar icon (these three keep their existing settings). Presets: Minimal / Balanced / Everything.
- Effects when off: cards/tabs/buttons are hidden and the card grid reflows (`ExpandedNotchView.swift`); Focus hides its closed-notch timer; Companion hides in header and notch; Calendar stops syncing and meeting alerts; Usage meters stop refreshing (no keychain reads); Hotkey ignores the shortcut.
- Not changed: Reminders permission handling, card contents, lyrics player.
- Not done: turning Keep Awake off does not end an already-active keep-awake session; it only hides the tab.

## 6. Files tab (drop shelf + AirDrop)
- New `BOO/Features/Files/FileShelfService.swift` and `FilesView.swift`; registered in `BOO.xcodeproj/project.pbxproj` by hand (XcodeGen is not installed).
- New Files tab in the expanded notch (header button): an AirDrop zone (drop = open the system AirDrop picker; "Send shelf" for held files) and a "Drop files here" shelf (files stay where they are, drag them back out, per-file remove, Clear).
- Dragging a file onto the closed notch opens the Files tab (`NotchRootView.swift`).
- Not verified by eye: the AirDrop picker. AirDrop needs a Mac with AirDrop available.

## 8. Lower CPU
Measured on a Debug build, idle, same method before and after: about 6–8% → about 1%.
- `CompanionView.swift`: the blink redraws only for its 3 frames every 3.8 s (was 30 fps constantly).
- `Theme.swift`: the grain texture is a cached 128 px tile (was thousands of random fills redrawn on each render and each resize frame).
- `CompanionStore.swift`: removed an unused 0.6 s timer that published `animationFrame` and re-rendered every observer.
- `FocusTimerEngine.swift`: the 0.5 s ticker publishes only values that changed.
- `CalendarSyncService.swift`: poll every 30 s (was 5 s); calendar-change notifications still refresh at once.
- `NowPlayingService.swift`: idle poll every 3rd second.
- `NotchWindowController.swift`: pointer-watch loop 40 ms → 100 ms (only runs while the notch is open).
- Not changed: usage refresh interval (120 s), keep-awake timer, the music tab timelines.

## 9. Notch animation smoothness (this round)
Root causes found and fixed in `NotchWindowController.swift` / `CollapsedNotchView.swift`:
1. **Layout jumped ahead of the window.** The pill was laid out with a published fixed width that changed instantly while the window frame animated, so content snapped. The pill now takes the width the window gives it (`frame(maxWidth: .infinity)`), so layout matches the window every frame. `NotchState.pillWidth` is removed.
2. **Expand hitch.** The expanded card mounted in the same turn the animation started, costing frames mid-animation. `layoutSubtreeIfNeeded()` now builds it before the frame animation starts.
3. **Overlapping animations.** A superseded animation's completion handler could clear `isAnimating` and unmount content while a newer animation ran. Each animation has a token; only the newest completion acts.
4. **Dropped refreshes.** A layout refresh that arrived during an animation was discarded, leaving the pill stale until the next change. It is now remembered and applied when the animation ends.
5. **Polled side effects.** The pointer poll recomputed geometry and text metrics (and published state) every tick. It now uses the cached collapsed frame.
6. The grain redraw during resize (see section 8) was also a per-frame cost.
- Not changed: the design, curves, durations (0.30 s expand/collapse, 0.28 s width change), hover delay and fade timings.
- Verified: build, 21 unit tests, and a screen recording of expand then collapse on this notch Mac (no layout jumps visible in the frames). Not verified: a measured 60 FPS figure, other notch sizes, or a Mac without a notch; neither was available here.

## 10. Animation style from your recording + music responsiveness
Reference: `Screen Recording 2026-12-18 at 3.11.51 AM.mov` (shape grows first, then content fades in; on close, content fades out first, then the shape shrinks).
- `NotchWindowController.swift`: open = 0.24 s fast ease-out frame growth (was 0.30 s); close = content fades for 0.09 s, then the frame shrinks over 0.22 s (was shrinking while the content was still fading). The delayed shrink is cancelled if a new expand/collapse starts.
- `NotchRootView.swift`: content fade-in 0.16 s starting 0.10 s after the shape starts growing; fade-out 0.09 s.
- Checked on a recording of this build: shape appears before content on open; content fades before the shape shrinks on close.
- Play/pause (`NowPlayingService.swift`): a poll that was already in flight used to report the old state right after a click and flip the button back; the clicked state is now held (up to 1.5 s, released as soon as the player confirms). Pausing also froze the bar at the last poll position and jumped it back; it now freezes at the true position.
- Seek: the poll's whole-second position no longer overwrites a seek for 1.2 s, so the bar stays where you released it. Seeking goes through one compiled AppleScript handler instead of compiling a script per scrub.
- All AppleScripts are compiled once and reused (also lowers the cost of the 1 s poll). After any command the player is re-checked at 250 ms and 500 ms instead of waiting for the next tick.
- The progress bar redraws at 20 fps while the music tab is open (was 4 fps).
- Not verified: play/pause and seek against a live Spotify/Music session (I did not touch your player). The handler mechanism itself was tested separately and works (returned the right value, re-run takes microseconds).
- Not changed: the lyrics refresh rate, the music pill layout.

## 11. Pill icon spacing and completed tasks
- Music pill: icon side padding 8 → 13 and pill width notch + 60 → notch + 76 pt, so the artwork and waves sit inside the rounded ends (`MusicPlayerView.swift`, `NotchWindowController.swift`).
- Tasks (`TaskService.swift`): when "Keep completed tasks in the list" is off, a task you complete now stays listed, struck through, for 3 s, then fades out of the list. It is hidden, not deleted: Insights and the task data are unchanged. Reopening it inside the 3 s works as before. With the setting on, nothing changes.
- New test `testCompletedTaskLingersThreeSecondsWhenHidden`.

## 12. Shorter expanded notch and aligned usage meters
- `Theme.swift`: expanded height 420 → 340 pt for every tab (cards, music, insights, files). Checked on captures of the main, music and insights tabs: nothing clipped.
- `UsageMeterView.swift`: the meter row is top-aligned, so every heading sits at the same height and Cursor's single bar starts level with Claude's first bar (it was vertically centered). Not captured on screen: showing the meters makes this Debug build ask for a keychain password.
- Fixed my own test `testCompletedTaskLingersThreeSecondsWhenHidden`: it let the in-memory store be freed early and crashed the test host (test bug, not an app bug). 22 tests.
- Known, not changed: calendar feed secrets are read from the keychain when the app starts, so every freshly built (ad-hoc signed) copy asks for the keychain password once.

## 13. Round 4: GPU-masked animation, pill width settings, files drag, timer, card fit
- **Animation** (`NotchWindowController.swift`, `NotchRootView.swift`): the window no longer resizes every frame during open/close (that re-laid-out the whole card on the main thread each step, which is what still felt choppy). The window jumps once to a frame that holds both the pill and the card, and a Core Animation shape mask on its layer grows from the pill's shape to the card's (and back) on the render server. Open: the card is built and drawn behind the pill-shaped mask first, the mask animation starts on the next turn, content fades in 0.10 s after the shape starts moving. Close: content fades out (0.09 s), then the mask shrinks into the pill (0.22 s). The card is anchored to the window's bottom edge so it never moves while the window changes height. An interrupted animation continues from where it was.
- Checked on a screen recording of this build: the open now spans about 10 frames with the content appearing as the shape grows. Not verified: a measured 60 FPS number, a Mac without a notch.
- **Pill width settings** (superseded by section 15): two sliders in General. "Music pill width (notch Macs)" = how far the pill extends past the notch (20–160 pt, default 76, i.e. today's width); "Music pill width (no notch)" = 140–320 pt, default 200 (today's). They apply live; "Reset pill width" restores both. The non-notch slider was not tried on a non-notch Mac.
- **Files tab**: dropped files now start at the top-left of the shelf instead of the vertical middle (`FilesView.swift`).
- **Dragging toward the notch** (`NotchWindowController.swift`): macOS opens Mission Control when a drag touches the top screen edge. BOO now opens the Files tab as soon as a file drag comes within about 90 pt of the top and 70 pt of the pill's sides, so the drop lands in the card before the edge is reached. macOS's own edge gesture cannot be switched off by an app: if you push the drag all the way to the top edge it can still trigger. Not tested with a real drag.
- **Timer card** (`FocusTimerView.swift`): Start / reset / Break buttons 28 → 22 pt high, smaller text and padding, time 30 → 26 pt.
- **Cards cut off** (`CalendarCardView.swift`): the calendar was taller than the shorter card, so its top was clipped. Day rows 24 → 17 pt, tighter padding. Checked on captures with and without Reminders: Tasks, Pomodoro, Reminders, Notepad and Calendar all fit.
- Tests: 22 pass.

## 14. Tabs overflowing the shorter notch
- Insights (and Keep Awake) were taller than the space left under the header and above the usage meters, so they were drawn over both. `ExpandedNotchView.swift`: Insights, Music, Files and Keep Awake now get exactly the free height and are clipped to it, so no tab can cover the header or the usage strip again.
- `InsightsView.swift`: tighter spacing and padding, big number 34 → 26 pt. `KeepAwakeCardView.swift`: icon and title on one row, status text 30 → 24 pt, smaller chips/button, tighter padding.
- Checked on captures of Insights, Music, Files and Keep Awake with the usage meters showing: all fit with rounded corners intact. Main tab was checked in the previous round.
- Not changed: tab content, features, colors.

## 15. Four width settings, each with its own reset button
- Settings → General → "Notch width" now has four sliders, one per case, each showing its value in pt and a small reset-to-default button (greyed out when already at default): music pill on Macs with a notch (notch + 20…200, default +76); closed notch on Macs with a notch (notch + 0…160, default +0); music pill on Macs without a notch (120…420, default 240); closed notch on Macs without a notch (120…420, default 240). The old single "Reset pill width" button is gone.
- Why "decreasing did nothing": on Macs without a notch the closed notch and the music pill were both held at a 240 pt minimum (the synthetic notch), so the old sliders (default shown as 200/180) could only widen it. The minimum is now 100 pt there, and the defaults are the real current width, 240. On notch Macs the hardware notch is still the floor (the pill is drawn over it), so those two sliders only grow.
- On notch Macs the closed-notch slider also applies while a timer/companion capsule is showing (the capsule is added to its right).
- Checked on this (non-notch) Mac by setting the stored value and measuring the window: 160 pt → 160 wide, 320 → 320. Not tested on a Mac with a notch.
- If you moved the earlier music-pill-width slider, that value is kept; use its reset button to return to 240.

## 16. 442 pixel companions and a searchable picker
- Settings → Companion: preview, name and outfits stay on the left; search, category chips and the gallery are on the right (`CompanionSettingsView.swift`). The 11 original BOOs come first and are searchable too.
- 442 animated companions from [Pixel It Up](https://shipkaro.dev/pixels) (MIT), drawn natively in `PixelCompanion.swift` from `Companions.png` and `Companions.json` (about 150 KB). `scripts/build_companions.mjs` rebuilds both from the `@pixelitup/react` package.
- Outfits are redrawn as pixel art for them and placed from each drawing's head and eyes.
- Not included: the 85 brand logos, whose terms allow them only for referring to that brand.

## 17. Files tab opened by itself (1.0.3)
- Cause: macOS keeps the last dragged file on the drag pasteboard forever, so after any file drag, a click that slipped by a pixel near the notch looked like another one.
- `NotchWindowController.swift`: the tab now opens only when the drag pasteboard changed since the button went down and the pointer came at least 24 pt closer to the notch. Test: `testOnlyMovingTowardTheNotchCountsAsADragToIt`.

## 18. Updates from inside the app (1.0.3, build 10)
- Settings → Support / About shows whether a newer GitHub release exists; "Update now" downloads `BOO.dmg`, checks it, replaces the app and reopens it (`UpdateService.swift`, `WhatsNewView.swift`).
- Nothing is installed unless the download matches GitHub's checksum and is a validly signed, newer BOO that supports this macOS. If BOO can't replace itself, it opens the DMG to drag across.
- Each release needs a `vX.Y.Z` tag, an asset named exactly `BOO.dmg`, and the same version in the app. The first 1.0.3 (build 9) and earlier versions don't have the button.
- Tests: `UpdateServiceTests.swift`.

## Tests
- New: `testFeatureTogglesAndPresets` in `UsageAndCalendarTests.swift`. All 21 unit tests pass.

## Not touched
- `dist/` (BOO.app and DMG are not rebuilt), the website, the promo and video projects, the Reminders "Allow access" state.
