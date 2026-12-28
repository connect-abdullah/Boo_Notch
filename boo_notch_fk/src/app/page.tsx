import { Download } from "lucide-react";
import Link from "next/link";
import { Demo } from "@/components/Demo";
import { Faq, type FaqItem } from "@/components/Faq";
import { Features } from "@/components/Features";
import { Pricing } from "@/components/Pricing";
import { ButtonLink, Heading } from "@/components/ui";
import { JsonLd, PAGES, appLd, pageMetadata, siteLd, webPageLd } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata(PAGES.home);

const FAQS: FaqItem[] = [
  { q: "What is Boo Notch?", a: "A small pixel companion that lives in your Mac's notch, or in a pill at the top of your Windows screen. Click it, hover it or press the shortcut (⌃⌥B on Mac, Ctrl + Alt + B on Windows) and a panel opens with a focus timer, tasks, a daily notepad, your next meeting and your AI usage limits." },
  { q: "Is it really free?", a: "Yes. Boo Notch is MIT licensed. Download it for Mac or Windows, or build it from source. There is no paid tier." },
  { q: "Do I need a Mac with a notch?", a: "No. On a Mac without a notch, and on Windows, Boo sits in a small pill at the top edge of the screen." },
  { q: "Which computers does it support?", a: "Apple silicon (M-series) Macs on macOS 14 Sonoma or later, and 64-bit PCs on Windows 10 (version 2004 or later) or Windows 11. Intel Macs are not supported by the packaged build yet." },
  { q: "Is the Windows version the same?", a: <>Nearly. It has the same companions, focus timer, tasks, notepad, calendar, music, files, Keep Awake and AI usage meters. Reminders are Boo&apos;s own list, or your Mac&apos;s Apple Reminders when the two are paired, and Windows Share replaces AirDrop. Turning on Do Not Disturb with a focus session is Mac only for now. <Link href={`${SITE.repo}/blob/main/windows/README.md`} className="text-ink underline underline-offset-4">See every difference</Link>.</> },
  { q: "Why does my computer warn me on first launch?", a: <>The builds are not signed with a paid developer certificate yet. On Windows, click <b>More info</b>, then <b>Run anyway</b>. On a Mac, right-click BOO in Applications, choose Open, and confirm. If that is not enough, use <b>Open Anyway</b> in System Settings → Privacy &amp; Security. Notarization is on the roadmap.</> },
  { q: "Does it send my data anywhere?", a: "No. Tasks, notes, focus history and cached calendar details stay on your computer. If you pair your Mac and your PC, they send them to each other, encrypted, over your own network. Calendar links and sign-ins are kept in the macOS Keychain, or encrypted with your Windows account. You can export your data as JSON or delete it." },
  { q: "How does calendar access work?", a: "On a Mac, Boo reads events from Apple Calendar, including Google and Outlook accounts added in System Settings. On Windows it takes calendar links. Any calendar that publishes an iCal link works on both. It is read-only: Boo never creates or edits events." },
  { q: "Can I use it on my Mac and my PC together?", a: "Yes. On the Mac, open Settings → Sync with PC and press Pair a PC. Type the code into Settings → Sync with Mac on the PC. From then on the two keep tasks, notes, focus history, calendar links, provider sign-ins and Apple Reminders the same whenever both are awake on the same Wi-Fi with Boo open. Office, university and guest networks often block computers from reaching each other. Your companion and settings stay separate." },
  { q: "Does it sync with my iPhone and Apple Watch?", a: "On a Mac, through iCloud, not through a Boo app: there is no iPhone or Watch app. Your calendars and Apple Reminders sync with those devices as usual, and Boo shows what is in them on your Mac. Tasks you add inside Boo itself do not reach your iPhone." },
  { q: "Does Keep Awake work with the lid closed?", a: "On a Windows laptop, yes: turn on Stay awake with the lid closed. On a Mac, not by itself. Closing the lid still puts an Apple silicon Mac to sleep unless it is in clamshell mode, with power and an external display." },
  { q: "How is it different from NotchOwl or NotchNook?", a: <>Those are paid apps. Boo Notch is free and open source, and it adds Claude, Codex and Cursor usage meters. <Link href={SITE.compare} className="text-ink underline underline-offset-4">Read the full comparison</Link>.</> },
];

export default function Home() {
  return (
    <>
      <JsonLd graph={[...siteLd, webPageLd(PAGES.home), appLd]} />
      <section className="mx-auto max-w-6xl px-5 pb-20 pt-16 text-center md:pt-24">
        <Heading as="h1" line1="Your day," line2="in the notch." className="text-5xl leading-[1.05] md:text-7xl" />
        <p className="mx-auto mt-6 max-w-xl text-balance text-lg text-muted">Focus, tasks, meetings and Claude Code, one glance away. For Mac and Windows.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink href={SITE.download}><Download className="size-4" aria-hidden />Download for Mac</ButtonLink>
          <ButtonLink href={SITE.downloadWindows}><Download className="size-4" aria-hidden />Download for Windows</ButtonLink>
          <ButtonLink href="/#features" variant="soft">See how it works</ButtonLink>
        </div>
        <p className="mt-5 text-[13px] text-muted">Free and open source · macOS 14 or later on Apple silicon · Windows 10 or 11</p>
        <div className="mx-auto mt-14 max-w-5xl rounded-[28px] border border-black/10 bg-surface p-2 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.35)] md:p-3">
          <Demo src="/videos/hero.mp4" poster="/images/hero-poster.jpg" alt="Boo Notch demo: tasks, a focus timer, joining a meeting, answering Claude Code, usage limits, music, files, choosing features and a companion, and syncing a Mac with a PC and an iPhone" sizes="(min-width: 1064px) 1000px, 100vw" priority className="aspect-video rounded-[20px]" />
        </div>
      </section>

      <Features />

      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="rounded-3xl bg-surface p-8 md:p-10">
          <Heading line1="Personal stays personal." line2="Your data stays on your computer." className="text-3xl md:text-4xl" />
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted">Tasks, notes and focus history are stored locally. Keys and calendar links are kept in the Keychain, or encrypted on Windows. Nothing about your work is sent anywhere, and the code is public so you can check.</p>
        </div>
      </section>

      <Pricing />

      <section className="mx-auto max-w-6xl px-5 py-24">
        <Heading line1="A little app." line2="Built in the open." className="text-center text-4xl md:text-6xl" />
        <ul className="mt-12 grid gap-5 md:grid-cols-3">
          {[
            ["Read the code", "SwiftUI on Mac, TypeScript on Windows, both with unit tests. Every feature on this page is in the repository.", SITE.repo, "Open on GitHub"],
            ["Report a bug", "Something off in the notch? Open an issue and say what happened.", `${SITE.repo}/issues`, "Open an issue"],
            ["Send a change", "Pull requests are welcome. For bigger changes, open an issue first.", `${SITE.repo}/pulls`, "See pull requests"],
          ].map(([t, b, href, cta]) => (
            <li key={t} className="flex flex-col rounded-3xl border border-black/10 p-7">
              <h3 className="text-xl font-medium">{t}</h3>
              <p className="mt-2 flex-1 text-[15px] leading-relaxed text-muted">{b}</p>
              <Link href={href} className="mt-6 text-[15px] font-medium underline underline-offset-4">{cta}</Link>
            </li>
          ))}
        </ul>
      </section>

      <section id="faq" className="mx-auto max-w-3xl px-5 pb-24">
        <Heading line1="A few things" line2="worth knowing." className="mb-10 text-4xl md:text-5xl" />
        <Faq items={FAQS} />
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-24">
        <Heading line1="Go deeper" line2="with the guides." className="mb-8 text-3xl md:text-4xl" />
        <Link href={SITE.compare} className="group block rounded-3xl bg-surface p-8 transition-colors hover:bg-black/[0.07]">
          <p className="text-[13px] text-muted">Comparisons</p>
          <p className="mt-2 text-2xl font-medium tracking-tight">Best Mac notch apps, compared</p>
          <p className="mt-2 max-w-xl text-[15px] text-muted">Boo Notch, NotchOwl, NotchNook, Boring Notch, Alcove and MediaMate, side by side: price, what each shows in the notch, and who each is for.</p>
          <span className="mt-5 inline-block text-[15px] font-medium underline underline-offset-4">Read more</span>
        </Link>
      </section>
    </>
  );
}
