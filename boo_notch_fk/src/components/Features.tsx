import { Demo } from "./Demo";
import { Heading } from "./ui";

type Card = { l1: string; l2: string; body: string; video: string; poster: string; alt: string; wide?: boolean };

const CARDS: Card[] = [
  { l1: "One task.", l2: "Your full attention.", body: "Start a focus session straight from a task. Pause by hand, or let Boo pause on lock and sleep.", video: "/videos/focus.mp4", poster: "/images/boo-notch-focus-timer-tasks.png", alt: "Checking off a task, then starting a 25 minute focus timer from the notch" },
  { l1: "Never miss a meeting.", l2: "Join in one click.", body: "Boo reads Apple Calendar and iCal links. A meeting shows up minutes before it starts, with a Join button.", video: "/videos/meeting.mp4", poster: "/images/boo-notch-meeting-reminder.png", alt: "A meeting reminder expanding from the notch, then joining the call" },
  { l1: "Look back.", l2: "See your progress.", body: "Tasks finished, focus time and streaks for the week, kept on your computer.", video: "/videos/insights.mp4", poster: "/images/boo-notch-weekly-focus-insights.png", alt: "The weekly insights view with a bar chart of tasks per day" },
  { l1: "Keep it awake.", l2: "For as long as you need.", body: "Pick a duration, or keep it awake only while a focus session runs.", video: "/videos/awake.mp4", poster: "/images/boo-notch-keep-awake-timer.png", alt: "Choosing four hours and starting Keep Awake" },
  { l1: "Make it yours.", l2: "Keep only what you use.", body: "Switch any part of Boo on or off, or start from the Minimal, Balanced or Everything preset. Then pick one of 442 pixel companions.", video: "/videos/yours.mp4", poster: "/images/boo-notch-pixel-companion-settings.png", alt: "Choosing the Balanced preset in Settings, turning Claude Code back on, then picking a pixel fox as the companion" },
  { l1: "A shelf for files.", l2: "One drag away.", body: "Drag a file to the notch to keep it at hand, drag it back out anywhere, or send the whole shelf with AirDrop on a Mac.", video: "/videos/files.mp4", poster: "/images/boo-notch-file-shelf-airdrop.png", alt: "Dragging a file onto the notch, dropping it on the shelf, then sending the shelf with AirDrop" },
  { l1: "Your music.", l2: "Right in the notch.", body: "Works with Spotify and Apple Music. Waves in the closed notch, pause with a hover, and a player with lyrics when it opens. Click or drag the progress bar to jump anywhere in the song.", video: "/videos/music.mp4", poster: "/images/boo-notch-music-player-lyrics.png", alt: "Hovering the music waves to pause, then opening the player and dragging the progress bar while the lyrics follow along", wide: true },
];

// The wide rows under the grid; the text and the clip swap sides on every other one.
const ROWS: Card[] = [
  { l1: "Claude Code.", l2: "Answered from the notch.", body: "Boo tells you when Claude is done with a task, or needs you. See what it wants to run or change, then allow or deny it from the notch. A tab lists every running task. You connect it with one click, and it stays on your computer. Works on Mac and Windows.", video: "/videos/claude.mp4", poster: "/images/boo-notch-claude-code-approval.png", alt: "Claude Code asks to run npm test, and Allow is clicked in the notch; then the tab with every running task opens" },
  { l1: "Claude, Codex, Cursor.", l2: "Your limits, at a glance.", body: "Meters are off until you turn a provider on. Boo never invents a percentage: if a provider does not report a value, the meter says so.", video: "/videos/limits.mp4", poster: "/images/boo-notch-ai-usage-limits.png", alt: "Usage bars for Claude, Codex and Cursor filling up at the bottom of the open notch" },
  { l1: "Mac and PC.", l2: "In sync over your Wi-Fi.", body: "Pair them once with a code. Tasks, notes, focus history, calendar links and AI sign-ins stay the same on both, and your Mac's Apple Reminders show up on your PC. It is direct and encrypted, with no account and no server in between.", video: "/videos/pair.mp4", poster: "/images/boo-notch-mac-windows-sync.png", alt: "Pairing a Mac and a Windows PC with a code, then ticking a task on one and seeing it ticked on the other" },
  { l1: "Mac and iPhone.", l2: "In sync through iCloud.", body: "Boo has no iPhone app. Your Reminders and calendars already sync with your iPhone and Apple Watch through iCloud, and Boo shows them in the notch. Tick a reminder off on your Mac and it is done everywhere.", video: "/videos/reminders.mp4", poster: "/images/boo-notch-apple-reminders-iphone.png", alt: "Ticking a reminder in the notch and seeing it ticked on the iPhone, then the other way round" },
  { l1: "Focus that quiets", l2: "your Mac and iPhone.", body: "Start a focus session and Boo turns on Do Not Disturb on your Mac. Turn on Share Across Devices and your iPhone follows. It turns off when the session ends, and it never switches off a Do Not Disturb you set yourself.", video: "/videos/quiet.mp4", poster: "/images/boo-notch-focus-do-not-disturb.png", alt: "Starting a focus session turns on Do Not Disturb on the Mac and the iPhone, and a message stays silent until it ends" },
];

export function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl px-5 py-24">
      <Heading line1="Everything you need." line2="Nothing in the way." className="text-center text-4xl md:text-6xl" />
      <div className="mt-14 grid gap-5 md:grid-cols-2">
        {CARDS.map((c) => (
          <article key={c.l1} className={`flex flex-col rounded-3xl bg-surface p-3 ${c.wide ? "md:col-span-2 md:flex-row md:items-center" : ""}`}>
            <Demo src={c.video} poster={c.poster} alt={c.alt} sizes={c.wide ? "(min-width: 1152px) 640px, (min-width: 768px) 60vw, 100vw" : "(min-width: 1152px) 520px, (min-width: 768px) 50vw, 100vw"} className={`aspect-video ${c.wide ? "md:w-3/5" : ""}`} />
            <div className={`px-4 pb-4 pt-6 ${c.wide ? "md:flex-1 md:p-8" : ""}`}>
              <Heading as="h3" line1={c.l1} line2={c.l2} className="text-2xl md:text-3xl" />
              <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">{c.body}</p>
            </div>
          </article>
        ))}
      </div>
      {ROWS.map((c, i) => (
        <article key={c.l1} className={`mt-5 flex flex-col rounded-3xl bg-surface p-3 md:items-center ${i % 2 ? "md:flex-row" : "md:flex-row-reverse"}`}>
          <Demo src={c.video} poster={c.poster} alt={c.alt} sizes="(min-width: 1152px) 540px, (min-width: 768px) 50vw, 100vw" className="aspect-video md:w-1/2" />
          <div className="px-4 pb-4 pt-6 md:w-1/2 md:p-8">
            <Heading as="h3" line1={c.l1} line2={c.l2} className="text-2xl md:text-3xl" />
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">{c.body}</p>
          </div>
        </article>
      ))}
      <ul className="mt-5 grid gap-5 text-[15px] md:grid-cols-3">
        {[
          ["A buddy, not a badge", "A pixel companion reacts to what you are doing, wears holiday outfits, and makes a shareable Buddy Pass card."],
          ["Mac and Windows", "No notch? On other Macs and on Windows PCs, Boo sits in a small pill at the top edge."],
          ["Reminders and a daily note", "Tick off Apple Reminders, or Boo's own reminders on Windows, and keep one note per day."],
        ].map(([t, b]) => (
          <li key={t} className="rounded-3xl border border-black/10 p-6"><h3 className="font-medium">{t}</h3><p className="mt-2 leading-relaxed text-muted">{b}</p></li>
        ))}
      </ul>
    </section>
  );
}
