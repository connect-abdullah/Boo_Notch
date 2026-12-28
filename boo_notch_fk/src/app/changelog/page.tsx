import { Breadcrumb, Heading } from "@/components/ui";
import { RELEASES, type Kind } from "@/lib/changelog";
import { JsonLd, PAGES, breadcrumbLd, pageMetadata, siteLd, webPageLd } from "@/lib/seo";

export const metadata = pageMetadata(PAGES.changelog);

const TONE: Record<Kind, string> = { New: "bg-accent/15 text-accent", Better: "bg-black/[0.06] text-ink", Fixed: "bg-black/[0.06] text-ink/75" };

export default function Changelog() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-16 md:py-24">
      <JsonLd graph={[...siteLd, webPageLd(PAGES.changelog), breadcrumbLd(PAGES.changelog)]} />
      <Breadcrumb page={PAGES.changelog} />
      <Heading as="h1" line1="What's new" line2="in Boo Notch." className="mt-3 text-center text-5xl leading-[1.05] md:text-7xl" />
      <div className="mt-16 space-y-6">
        {RELEASES.map((r) => (
          <section key={r.version} id={`v${r.version}`} className="rounded-3xl bg-surface p-6 md:p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-3xl font-semibold tracking-tight">Version {r.version}</h2>
              <span className="text-[14px] text-muted">{r.date}</span>
            </div>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{r.summary}</p>
            <ul className="mt-6 space-y-4">
              {r.changes.map(([kind, text]) => (
                <li key={text} className="flex gap-3 text-[15px] leading-relaxed">
                  <span className={`mt-0.5 h-6 shrink-0 rounded-full px-2.5 text-[12px] font-medium leading-6 ${TONE[kind]}`}>{kind}</span>
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
