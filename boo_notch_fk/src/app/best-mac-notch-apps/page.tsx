import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Faq, type FaqItem } from "@/components/Faq";
import { ButtonLink, Heading } from "@/components/ui";
import { APPS, PICKS } from "@/lib/apps";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Best Mac notch apps (2026), compared",
  description: "Boo Notch, NotchOwl, NotchNook, Boring Notch, Alcove and MediaMate side by side: price, what each shows in the notch, and who each is for.",
  alternates: { canonical: SITE.compare },
};

const slug = (n: string) => n.toLowerCase().replace(/\s+/g, "-");

const FAQS: FaqItem[] = [
  { q: "What is a notch app?", a: "An app that uses the black cutout at the top of a MacBook screen. Hover or click the notch and a small panel opens with music, files, tasks or whatever the app does." },
  { q: "Do I need a MacBook with a notch?", a: "Not for Boo Notch or NotchOwl, which draw a small pill at the top edge on Macs without one. Check each app if it matters to you." },
  { q: "Is there a free notch app for Mac?", a: "Yes, two: Boo Notch (tasks, focus timer, calendar, AI usage meters) and Boring Notch (music, calendar, file shelf). Both are open source." },
  { q: "Which notch app is best for to-dos?", a: "Boo Notch and NotchOwl are built around tasks and a focus timer. NotchOwl also syncs to iPhone and Apple Watch and is paid. Boo Notch is free and adds Claude, Codex and Cursor usage meters." },
];

export default function Compare() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-16 md:py-24">
      <p className="text-center text-[13px] text-muted">Notch apps, compared</p>
      <Heading as="h1" line1="What should live" line2="in your notch?" className="mt-3 text-center text-5xl leading-[1.05] md:text-7xl" />
      <p className="mx-auto mt-6 max-w-xl text-center text-lg text-muted">Six Mac notch apps, side by side. We make Boo Notch, so weigh our pick with that in mind.</p>

      <h2 className="mt-16 text-[13px] font-medium text-muted">Pick by what you want</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PICKS.map(([want, app]) => (
          <li key={app}><Link href={`#${slug(app)}`} className="block rounded-2xl bg-surface p-5 transition-colors hover:bg-black/[0.07]"><span className="text-[15px] text-muted">{want}</span><span className="mt-1 block text-lg font-medium">{app}</span></Link></li>
        ))}
      </ul>

      <h2 className="mt-16 text-3xl font-semibold tracking-tight">Side by side</h2>
      <div className="mt-6 overflow-x-auto rounded-3xl border border-black/10">
        <table className="w-full min-w-[820px] border-collapse text-left text-[14px]">
          <caption className="sr-only">Mac notch apps compared by price, what they show in the notch, and requirements</caption>
          <thead className="bg-surface text-muted">
            <tr>{["App", "Price", "In the notch", "No notch?", "Needs", "Open source"].map((h) => <th key={h} scope="col" className="px-4 py-3 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-black/10 align-top">
            {APPS.map((a, i) => (
              <tr key={a.name} className={i === 0 ? "bg-[#5b4b99]/[0.06]" : ""}>
                <th scope="row" className="px-4 py-4 font-medium">{a.name}</th>
                <td className="px-4 py-4">{a.price}</td>
                <td className="px-4 py-4 text-muted">{a.inNotch}</td>
                <td className="px-4 py-4 text-muted">{a.noNotch}</td>
                <td className="px-4 py-4 text-muted">{a.needs}</td>
                <td className="px-4 py-4">{a.open ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-16 grid gap-5 md:grid-cols-2">
        {APPS.map((a) => (
          <article key={a.name} id={slug(a.name)} className="rounded-3xl bg-surface p-7">
            <h2 className="text-2xl font-semibold tracking-tight">{a.name}</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{a.blurb}</p>
            <dl className="mt-5 space-y-3 text-[14px]">
              <div><dt className="text-muted">Good for</dt><dd className="mt-0.5">{a.goodFor}</dd></div>
              <div><dt className="text-muted">Skip it if</dt><dd className="mt-0.5">{a.skipIf}</dd></div>
              <div><dt className="text-muted">Needs</dt><dd className="mt-0.5">{a.needs}</dd></div>
            </dl>
            {a.href && <Link href={a.href} className="mt-5 inline-flex items-center gap-1 text-[14px] font-medium underline underline-offset-4">{a.host}<ArrowUpRight className="size-4" aria-hidden /></Link>}
          </article>
        ))}
      </div>

      <h2 className="mb-6 mt-20 text-3xl font-semibold tracking-tight">Asked, answered</h2>
      <Faq items={FAQS} />

      <div className="mt-16 rounded-3xl bg-ink p-10 text-center text-white">
        <p className="text-3xl font-semibold tracking-tight">Try the free one.</p>
        <p className="mx-auto mt-2 max-w-md text-white/70">Boo Notch is open source, for Apple silicon Macs on macOS 14 or later, and for Windows 10 and 11.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <ButtonLink href={SITE.download} className="bg-white !text-ink hover:bg-white/85">Download for Mac or Windows</ButtonLink>
          <ButtonLink href="/" variant="soft" className="!bg-white/10 !text-white hover:!bg-white/20">Back to home</ButtonLink>
        </div>
      </div>
    </div>
  );
}
