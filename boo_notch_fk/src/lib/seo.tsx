import type { Metadata } from "next";
import { RELEASES } from "./changelog";
import { SITE } from "./site";

type Page = { path: string; name: string; title: string; description: string; published: string; updated: string };

// Every public page. Metadata, breadcrumbs, structured data and the sitemap all read this list.
// `updated` is the day the page's content last changed: search engines see it, so move it only when that is true.
export const PAGES = {
  home: {
    path: "/",
    name: "Home",
    title: "Boo Notch: free notch app for Mac and Windows",
    description: "Boo Notch puts a focus timer, tasks, meetings, music and Claude Code in your Mac's notch, or in a pill on Windows. Free and open source.",
    published: "2026-12-17",
    updated: "2026-12-28",
  },
  compare: {
    path: SITE.compare,
    name: "Best Mac notch apps",
    title: "Best Mac notch apps (2026), compared",
    description: "Boo Notch, NotchOwl, NotchNook, Boring Notch, Alcove and MediaMate side by side: price, what each shows in the notch, and who each is for.",
    published: "2026-12-17",
    updated: "2026-12-28",
  },
  changelog: {
    path: SITE.changelog,
    name: "Changelog",
    title: "Changelog: every release and what changed",
    description: "What's new in Boo Notch for Mac and Windows: every release, newest first, with the new features, improvements and fixes in each one.",
    published: "2026-12-17",
    updated: "2026-12-28",
  },
} satisfies Record<string, Page>;

const absolute = (path: string) => (path === "/" ? SITE.url : `${SITE.url}${path}`);

export function pageMetadata({ path, title, description }: Page): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    // A page's openGraph replaces the layout's, image included, so every field is set here. X reads these too.
    openGraph: {
      title,
      description,
      url: path,
      siteName: SITE.name,
      locale: "en_US",
      type: "website",
      images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "The Boo Notch companion: a lavender square with two eyes and a small mouth" }],
    },
    twitter: { card: "summary_large_image" },
  };
}

export const sitemapEntries = () => Object.values(PAGES).map((p) => ({ url: absolute(p.path), lastModified: p.updated }));

export function JsonLd({ graph }: { graph: object[] }) {
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

const org = { "@id": `${SITE.url}/#organization` };
const website = { "@id": `${SITE.url}/#website` };

export const webPageLd = (p: Page) => ({
  "@type": "WebPage",
  "@id": `${absolute(p.path)}#webpage`,
  url: absolute(p.path),
  name: p.title,
  description: p.description,
  datePublished: p.published,
  dateModified: p.updated,
  inLanguage: "en",
  isPartOf: website,
});

export const breadcrumbLd = (p: Page) => ({
  "@type": "BreadcrumbList",
  itemListElement: [PAGES.home, p].map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, item: absolute(x.path) })),
});

export const articleLd = (p: Page) => ({
  "@type": "Article",
  headline: p.title,
  description: p.description,
  image: `${SITE.url}/opengraph-image.png`,
  datePublished: p.published,
  dateModified: p.updated,
  author: { "@type": "Organization", name: SITE.name, url: SITE.url },
  publisher: org,
  mainEntityOfPage: { "@id": `${absolute(p.path)}#webpage` },
});

// On every page, so the ids the other entries point to always resolve.
export const siteLd = [
  { "@type": "Organization", ...org, name: SITE.name, url: SITE.url, logo: `${SITE.url}/images/icon.png`, sameAs: [SITE.repo] },
  { "@type": "WebSite", ...website, name: SITE.name, url: SITE.url, inLanguage: "en", publisher: org },
];

export const appLd = {
  "@type": "SoftwareApplication",
  name: SITE.name,
  url: SITE.url,
  description: PAGES.home.description,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "macOS 14 or later on Apple silicon, Windows 10, Windows 11",
  softwareVersion: RELEASES[0].version,
  releaseNotes: absolute(SITE.changelog),
  downloadUrl: SITE.download,
  license: `${SITE.repo}/blob/main/LICENSE`,
  image: `${SITE.url}/images/icon.png`,
  screenshot: `${SITE.url}/images/hero-poster.jpg`,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  publisher: org,
};
