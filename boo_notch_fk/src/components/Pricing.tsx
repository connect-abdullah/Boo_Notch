import { Check } from "lucide-react";
import Link from "next/link";
import { SITE } from "@/lib/site";
import { ButtonLink, Heading } from "./ui";

const INCLUDED = [
  "Focus timer, tasks, daily notepad",
  "Calendar and one-click meeting join",
  "Claude, Codex and Cursor usage meters",
  "Keep Awake, Buddy Pass, holiday outfits",
  "Every Mac and Windows PC you own",
  "Every future update",
  "No account, no subscription, no tracking of your tasks",
  "Full source code, MIT licensed",
];

export function Pricing() {
  return (
    <section id="pricing" className="bg-surface py-24">
      <div className="mx-auto max-w-6xl px-5">
        <Heading line1="Free." line2="Open source, for the long run." className="text-center text-4xl md:text-6xl" />
        <p className="mx-auto mt-5 max-w-xl text-center text-[17px] text-muted">Most notch apps charge for a license or a subscription. Boo Notch is MIT licensed: read the code, build it yourself, or just download it.</p>
        <div className="mx-auto mt-12 max-w-md rounded-[28px] border border-black/10 bg-white p-8 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <p className="text-[15px] font-medium text-accent">Open source</p>
          <p className="mt-2 flex items-baseline gap-2"><span className="text-7xl font-semibold tracking-tight tabular-nums">$0</span><span className="text-muted">forever</span></p>
          <ul className="mt-7 space-y-3 text-[15px]">
            {INCLUDED.map((t) => (<li key={t} className="flex gap-3"><Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />{t}</li>))}
          </ul>
          <div className="mt-8 grid gap-3">
            <ButtonLink href={SITE.download}>Download for Mac or Windows</ButtonLink>
            <ButtonLink href={SITE.repo} variant="soft">View source on GitHub</ButtonLink>
          </div>
          <p className="mt-5 text-center text-[13px] text-muted">macOS 14 or later on Apple silicon · Windows 10 or 11</p>
        </div>
        <p className="mt-8 text-center text-[14px] text-muted">Paid alternatives start around $12. <Link href={SITE.compare} className="text-ink underline underline-offset-4">See how they compare</Link></p>
      </div>
    </section>
  );
}
