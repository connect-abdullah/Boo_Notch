export type Kind = "New" | "Better" | "Fixed";
export type Release = { version: string; date: string; summary: string; changes: [Kind, string][] };

// Newest first. Add a release here and the changelog page, and nothing else, picks it up.
export const RELEASES: Release[] = [
  {
    version: "1.0.3",
    date: "December 2026",
    summary: "442 animated pixel companions to choose from, a searchable picker, updates from inside the app, and a notch that only opens for files when you mean it.",
    changes: [
      ["New", "442 animated pixel companions: characters, animals, food, emoji, vehicles and more. They come from Pixel It Up (shipkaro.dev/pixels), hand-drawn by Wajahat Karim. The original Boos are still there."],
      ["New", "Search companions by name or by related words (\"kitten\" finds the cat), or browse them by category. Hover one to see it move."],
      ["New", "Outfits redrawn as pixel art and fitted to each pixel companion: witch hat, beanie, party hat, Eid moon, crown, shades and bow."],
      ["New", "Update from inside the app: Settings → Support / About shows when a new version is out, and one click downloads it, checks it, installs it and reopens Boo."],
      ["Better", "The Companion page in Settings keeps your preview, name and outfits in view while you browse."],
      ["Fixed", "Clicking near the notch could open the Files tab by itself. It now opens only when you drag a file toward the notch."],
    ],
  },
  {
    version: "1.0.2",
    date: "December 2026",
    summary: "A smoother notch that barely touches your battery, a shortcut you can set, a Files tab, and a Claude meter that stays connected.",
    changes: [
      ["New", "Set your own global shortcut in Settings → General: click, press the keys, done. It now works from any app without extra permissions (the old ⌃⌥B only worked while Boo was in front)."],
      ["New", "Files tab: drop files on the shelf to keep them at hand, drag them back out, or send them with AirDrop. Dragging a file to the closed notch opens it."],
      ["New", "Features page in Settings: switch any part of Boo on or off, or start from the Minimal, Balanced or Everything preset."],
      ["New", "Pill colors: pick Midnight, Graphite, Lavender, Ocean, Forest, Rose or Amber for the pill beside the notch."],
      ["New", "Width settings for the closed notch and the music pill, with reset buttons."],
      ["New", "Turn off the pill beside the notch on notch MacBooks and keep just the notch; everything is still in the open notch."],
      ["Better", "Much lighter on your battery. With music playing and the notch closed, Boo went from about 11% CPU to about 0.5%: the music waves run on Core Animation, the Pomodoro timer only ticks while it runs, the closed-notch companion stays still, and players and calendars push changes instead of being polled."],
      ["Better", "Smoother open and close: the shape grows first and the content fades in, at up to 120 Hz on ProMotion displays, and closing runs as one motion."],
      ["Better", "Play, pause and seek respond instantly, and the bar no longer jumps back."],
      ["Better", "Lyrics stay in time with the song: each line lights up as it is sung, the music tab opens on the current line, and covers and re-releases find timed lyrics when a matching recording has them. Lyrics that exist only as plain text say so."],
      ["Better", "Subscribed calendar links refresh every minute; Apple Calendar changes still appear at once."],
      ["Better", "A shorter open notch, with usage meters aligned at the top."],
      ["Better", "A completed task stays listed, struck through, for 3 seconds before it hides."],
      ["Better", "Smaller text in the Reminders card, so more reminders fit."],
      ["Fixed", "The Claude meter showed Unavailable while connected after Claude Code sat unused for a few hours. Boo now has Claude Code renew its sign-in (no usage spent)."],
      ["Fixed", "The global shortcut did nothing when another app was in front."],
      ["Fixed", "Insights and Keep Awake tabs fit inside the shorter notch."],
    ],
  },
  {
    version: "1.0.1",
    date: "December 2026",
    summary: "Music in the notch, a timer capsule for notch MacBooks, Focus across your devices, and provider accounts that connect properly.",
    changes: [
      ["New", "Music player in the notch for Spotify and Apple Music: animated waves in the closed notch, hover to pause or play, and an open player with artwork, title, artist, previous, next and a progress bar you can click or drag to jump anywhere in the song."],
      ["New", "Lyrics next to the player, scrolling in time with the song. If a song has none, it says so; if lyrics can't be fetched, the section disappears and the player takes the full width. Lyrics come from lrclib.net, which only receives the song and artist."],
      ["New", "On MacBooks with a notch, your timer, next meeting and companion now sit in a capsule right beside the notch. Hover it to open the notch."],
      ["New", "Focus syncs across devices: starting a focus session turns on Do Not Disturb on your Mac, and your iPhone follows if Share Across Devices is on. It turns off when the session ends, and never switches off a Do Not Disturb you set yourself."],
      ["New", "Music can be turned off in Settings → General. It is on by default."],
      ["Better", "Provider accounts rebuilt. Press Connect once: Boo detects an existing sign-in, or installs and signs in with the provider's own tools and carries on by itself. No setup instructions to read."],
      ["Better", "Claude reads Claude Code's own sign-in. Codex reads the account's live usage and falls back to its local session log. Cursor reads usage from the Cursor app you are signed in to (macOS asks once to let Boo read it)."],
      ["Better", "The notch remembers your tab. Leave it open on Music, Keep Awake or Insights, and hovering it again brings you back to the same tab until you click the icon to return to the main view."],
      ["Fixed", "On MacBooks with a notch, the closed notch now sits flush with the housing instead of showing side ears."],
      ["Fixed", "Connect buttons that stayed on \"Not connected\" even when you were already signed in, because Boo could not find the provider's command-line tool."],
    ],
  },
  {
    version: "1.0.0",
    date: "Initial release",
    summary: "The first Boo Notch: a focus companion that lives in the notch.",
    changes: [
      ["New", "Notch companion with a collapsed pill and an expanded workspace, and a pixel buddy with a shareable Buddy Pass."],
      ["New", "Focus timer with pause, timed breaks, and automatic pause on lock and sleep."],
      ["New", "Tasks, a daily note and Apple Reminders, plus Apple Calendar and iCal links (Google, Outlook, Apple) with a one-click Join for meetings."],
      ["New", "Claude, Codex and Cursor usage meters that never invent a percentage."],
      ["New", "Keep Awake, with its lid-closed limits documented."],
      ["Better", "Settings open as a full native window with a sidebar."],
      ["Fixed", "The timer runs on timestamps, so a UI refresh never changes elapsed time."],
    ],
  },
];
