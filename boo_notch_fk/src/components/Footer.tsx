import Link from "next/link";
import { SITE } from "@/lib/site";
import { Companion } from "./ui";

const COLS = [
  { title: "Product", links: [["Features", "/#features"], ["Pricing", "/#pricing"], ["FAQ", "/#faq"], ["Download", SITE.download], ["Changelog", SITE.changelog], ["All versions", SITE.releases]] },
  { title: "Compare", links: [["Best Mac notch apps", SITE.compare], ["Boo Notch vs NotchOwl", `${SITE.compare}#notchowl`], ["Boo Notch vs Boring Notch", `${SITE.compare}#boring-notch`], ["Boo Notch vs NotchNook", `${SITE.compare}#notchnook`]] },
  { title: "Open source", links: [["Source code", SITE.repo], ["Releases", SITE.releases], ["Report an issue", `${SITE.repo}/issues`], ["MIT License", `${SITE.repo}/blob/main/LICENSE`]] },
] as const;

export function Footer() {
  return (
    <footer className="border-t border-black/[0.06] bg-[#f5f5f7]">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Link href="/" className="flex items-center gap-2.5 text-[17px] font-semibold tracking-tight"><Companion size={26} />Boo Notch</Link>
          <p className="mt-3 max-w-xs text-[14px] leading-relaxed text-muted">A focus companion that lives in your Mac&apos;s notch, or at the top of your Windows screen. Free and open source.</p>
        </div>
        {COLS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="text-[13px] font-medium text-muted">{c.title}</h2>
            <ul className="mt-3 space-y-2 text-[14px]">
              {c.links.map(([label, href]) => (
                <li key={label}><Link href={href} className="text-ink transition-colors hover:text-muted">{label}</Link></li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 border-t border-black/[0.06] px-5 py-5 text-[13px] text-muted">
        <span>© 2026 M Abdullah. MIT licensed.</span>
        <span>macOS 14 or later on Apple silicon · Windows 10 or 11</span>
      </div>
    </footer>
  );
}
