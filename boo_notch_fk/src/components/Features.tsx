import { Demo } from "./Demo";
import { Heading } from "./ui";

type Card = { l1: string; l2: string; body: string; video?: string; poster?: string; alt?: string; wide?: boolean };

const CARDS: Card[] = [
  { l1: "One task.", l2: "Your full attention.", body: "Start a focus session straight from a task. Pause by hand, or let Boo pause on lock and sleep.", video: "/videos/focus.mp4", poster: "/images/open.png", alt: "Checking off a task, then starting a 25 minute focus timer from the notch" },
  { l1: "Never miss a meeting.", l2: "Join in one click.", body: "Boo reads Apple Calendar and iCal links. A meeting shows up minutes before it starts, with a Join button.", video: "/videos/meeting.mp4", poster: "/images/meet.png", alt: "A meeting reminder expanding from the notch, then joining the call" },
  { l1: "Look back.", l2: "See your progress.", body: "Tasks finished, focus time and streaks for the week, kept on your computer.", video: "/videos/insights.mp4", poster: "/images/insights.png", alt: "The weekly insights view with a bar chart of tasks per day" },
  { l1: "Keep it awake.", l2: "For as long as you need.", body: "Pick a duration, or keep it awake only while a focus session runs.", video: "/videos/awake.mp4", poster: "/images/awake.png", alt: "Choosing four hours and starting Keep Awake" },
  { l1: "Your music.", l2: "Right in the notch.", body: "Works with Spotify and Apple Music. Waves in the closed notch, pause with a hover, and a player with lyrics when it opens. Click or drag the progress bar to jump anywhere in the song.", video: "/videos/music.mp4", poster: "/images/music.png", alt: "Hovering the music waves to pause, then opening the player and dragging the progress bar while the lyrics follow along", wide: true },
];

const METERS: [string, string, number[]][] = [
  ["Claude", "5-hour and weekly", [42, 18]],
  ["Codex", "from session logs", [27]],
  ["Cursor", "dashboard link", [9]],
];

function Meters() {
  return (
    <div className="relative flex h-full min-h-56 flex-col justify-center gap-5 rounded-2xl bg-[#120F17] p-7 font-mono text-[13px] text-[#9E99A8]">
      {METERS.map(([name, note, bars]) => (
        <div key={name}>
          <div className="mb-2 flex justify-between"><b className="font-medium text-[#F5F2EE]">{name.toUpperCase()}</b><span>{note}</span></div>
          {bars.map((p, i) => (
            <div key={i} className="mb-1.5 h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full" style={{ width: `${p}%`, background: i === 0 ? "#8CD1B3" : "#EBB86B" }} /></div>
          ))}
        </div>
      ))}
      <span className="absolute right-5 top-4 text-[11px]">sample data</span>
    </div>
  );
}

const SYNC: [string, string][] = [["Pay rent", "Today"], ["Pick up parcel", "5:00 PM"], ["Call mom", "Tomorrow"]];

function Sync() {
  return (
    <div className="flex h-full min-h-56 flex-col justify-center gap-3 rounded-2xl bg-[#120F17] p-7 text-[14px] text-[#F5F2EE]">
      <div className="flex items-center justify-between font-mono text-[12px] text-[#9E99A8]"><span>REMINDERS</span><span>iCloud · sample data</span></div>
      {SYNC.map(([t, d]) => (
        <div key={t} className="flex items-center gap-3 rounded-xl bg-white/[0.06] px-4 py-3">
          <span className="size-4 rounded-full border-2 border-[#8CD1B3]" aria-hidden />
          <span className="flex-1">{t}</span><span className="text-[#9E99A8]">{d}</span>
        </div>
      ))}
    </div>
  );
}

function FocusSync() {
  return (
    <div className="flex h-full min-h-56 flex-col justify-center gap-4 rounded-2xl bg-[#120F17] p-7 text-[14px] text-[#F5F2EE]">
      <div className="flex items-center justify-between font-mono text-[12px] text-[#9E99A8]"><span>FOCUS · 25:00</span><span>sample animation</span></div>
      <div className="flex items-center justify-between rounded-xl bg-white/[0.06] px-4 py-3">
        <span>Do Not Disturb</span>
        <span className="boo-dnd-track relative h-6 w-11 rounded-full" style={{ backgroundColor: "rgba(255,255,255,0.14)" }} aria-hidden>
          <span className="boo-dnd-knob absolute left-0.5 top-0.5 size-5 rounded-full bg-white" />
        </span>
      </div>
      <div className="relative flex items-center justify-between font-mono text-[12px] text-[#9E99A8]">
        <span className="rounded-lg bg-white/[0.06] px-3 py-2 text-[#F5F2EE]">Mac</span>
        <span className="relative mx-3 h-px flex-1 bg-white/15" aria-hidden>
          <span className="boo-dnd-dot absolute -top-1 size-2 rounded-full bg-[#8CD1B3]" />
        </span>
        <span className="rounded-lg bg-white/[0.06] px-3 py-2 text-[#F5F2EE]">iPhone</span>
      </div>
      <div className="boo-dnd-toast rounded-xl border border-white/10 px-4 py-3 text-[13px] text-[#9E99A8]">
        <span className="text-[#F5F2EE]">Message from Mum</span> is held until the session ends.
      </div>
    </div>
  );
}

const PAIRED = ["Write the launch post", "Pay rent", "Notes for today"];

function MacAndPC() {
  return (
    <div className="flex h-full min-h-56 flex-col justify-center gap-4 rounded-2xl bg-[#120F17] p-7 text-[14px] text-[#F5F2EE]">
      <div className="flex items-center justify-between font-mono text-[12px] text-[#9E99A8]"><span>YOUR WI-FI</span><span>sample data</span></div>
      <div className="relative flex items-stretch gap-3">
        {["Mac", "PC"].map((name) => (
          <div key={name} className="flex-1 rounded-xl bg-white/[0.06] p-4">
            <b className="font-mono text-[12px] font-medium text-[#8CD1B3]">{name}</b>
            <ul className="mt-3 space-y-2">
              {PAIRED.map((t) => <li key={t} className="flex items-center gap-2"><span className="size-3 shrink-0 rounded-full border-2 border-[#8CD1B3]" aria-hidden /><span>{t}</span></li>)}
            </ul>
          </div>
        ))}
      </div>
      <div className="relative mx-3 h-px bg-white/15" aria-hidden><span className="boo-dnd-dot absolute -top-1 size-2 rounded-full bg-[#8CD1B3]" /></div>
    </div>
  );
}

function ClaudeCode() {
  return (
    <div className="flex h-full min-h-56 flex-col justify-center gap-3 rounded-2xl bg-[#120F17] p-7 text-[14px] text-[#F5F2EE]">
      <div className="flex items-center justify-between font-mono text-[12px] text-[#9E99A8]"><span>CLAUDE CODE</span><span>sample data</span></div>
      <div className="rounded-xl bg-white/[0.06] p-4">
        <div className="flex items-center gap-3"><span className="size-2 shrink-0 rounded-full bg-[#EBB86B]" aria-hidden /><span className="flex-1">Fix the cart total</span><span className="text-[#EBB86B]">Needs you</span></div>
        <div className="mt-3 rounded-lg bg-white/[0.06] px-3 py-2 font-mono text-[12px]"><span className="text-[#9E99A8]">Run</span> npm test</div>
        <div className="mt-3 flex flex-wrap gap-2 text-[12px] font-medium">
          <span className="rounded-full bg-[#B8AEEB] px-3 py-1.5 text-[#171A1C]">Allow</span>
          <span className="rounded-full bg-white/[0.12] px-3 py-1.5">Always allow</span>
          <span className="rounded-full bg-white/[0.12] px-3 py-1.5">Deny</span>
        </div>
      </div>
      {[["#B8AEEB", "Write the release notes", "Working"], ["#8CD1B3", "Speed up the build", "Done"]].map(([color, title, state]) => (
        <div key={title} className="flex items-center gap-3 rounded-xl bg-white/[0.06] px-4 py-3">
          <span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden /><span className="flex-1">{title}</span><span className="text-[#9E99A8]">{state}</span>
        </div>
      ))}
    </div>
  );
}

export function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl px-5 py-24">
      <Heading line1="Everything you need." line2="Nothing in the way." className="text-center text-4xl md:text-6xl" />
      <div className="mt-14 grid gap-5 md:grid-cols-2">
        {CARDS.map((c) => (
          <article key={c.l1} className={`flex flex-col rounded-3xl bg-surface p-3 ${c.wide ? "md:col-span-2 md:flex-row md:items-center" : ""}`}>
            <Demo src={c.video} poster={c.poster!} alt={c.alt!} className={`aspect-video ${c.wide ? "md:w-3/5" : ""}`} />
            <div className={`px-4 pb-4 pt-6 ${c.wide ? "md:flex-1 md:p-8" : ""}`}>
              <Heading as="h2" line1={c.l1} line2={c.l2} className="text-2xl md:text-3xl" />
              <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">{c.body}</p>
            </div>
          </article>
        ))}
        <article className="flex flex-col rounded-3xl bg-surface p-3 md:col-span-2 md:flex-row">
          <div className="px-4 pb-4 pt-6 md:w-1/2 md:p-8">
            <Heading line1="Claude, Codex, Cursor." line2="Your limits, at a glance." className="text-2xl md:text-3xl" />
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">Meters are off until you turn a provider on. Boo never invents a percentage: if a provider does not report a value, the meter says so.</p>
          </div>
          <div className="md:w-1/2"><Meters /></div>
        </article>
      </div>
      <article className="mt-5 flex flex-col rounded-3xl bg-surface p-3 md:flex-row-reverse">
        <div className="px-4 pb-4 pt-6 md:w-1/2 md:p-8">
          <Heading line1="Claude Code." line2="Answered from the notch." className="text-2xl md:text-3xl" />
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">Boo tells you when Claude is done with a task, or needs you. See what it wants to run or change, then allow or deny it from the notch. A tab lists every running task. You connect it with one click, and it stays on your computer. Works on Mac and Windows.</p>
        </div>
        <div className="md:w-1/2"><ClaudeCode /></div>
      </article>
      <article className="mt-5 flex flex-col rounded-3xl bg-surface p-3 md:flex-row">
        <div className="px-4 pb-4 pt-6 md:w-1/2 md:p-8">
          <Heading line1="Mac and PC." line2="In sync over your Wi-Fi." className="text-2xl md:text-3xl" />
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">Pair them once with a code. Tasks, notes, focus history, calendar links and AI sign-ins stay the same on both, and your Mac&apos;s Apple Reminders show up on your PC. It is direct and encrypted, with no account and no server in between.</p>
        </div>
        <div className="md:w-1/2"><MacAndPC /></div>
      </article>
      <article className="mt-5 flex flex-col rounded-3xl bg-surface p-3 md:flex-row-reverse">
        <div className="px-4 pb-4 pt-6 md:w-1/2 md:p-8">
          <Heading line1="Mac and iPhone." line2="In sync through iCloud." className="text-2xl md:text-3xl" />
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">Boo has no iPhone app. Your Reminders and calendars already sync with your iPhone and Apple Watch through iCloud, and Boo shows them in the notch. Tick a reminder off on your Mac and it is done everywhere.</p>
        </div>
        <div className="md:w-1/2"><Sync /></div>
      </article>
      <article className="mt-5 flex flex-col rounded-3xl bg-surface p-3 md:flex-row">
        <div className="px-4 pb-4 pt-6 md:w-1/2 md:p-8">
          <Heading line1="Focus that quiets" line2="your Mac and iPhone." className="text-2xl md:text-3xl" />
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">Start a focus session and Boo turns on Do Not Disturb on your Mac. Turn on Share Across Devices and your iPhone follows. It turns off when the session ends, and it never switches off a Do Not Disturb you set yourself.</p>
        </div>
        <div className="md:w-1/2"><FocusSync /></div>
      </article>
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
