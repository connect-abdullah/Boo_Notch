# Boo Notch website

Next.js (App Router) site for Boo Notch. Pages: `/`, `/best-mac-notch-apps` and `/changelog`.

```bash
npm run dev      # http://localhost:3000
npm run lint && npm run build
```

## Videos and screenshots

`video/` is a Remotion project: the promo, plus a clip and a still for each feature card. One script renders all of them
into `public/videos` and `public/images` (it needs `ffmpeg`):

```bash
cd video
npx remotion studio   # preview
./render.sh           # the promo lands in out/boo-promo.mp4, the same video without sound in public/videos/hero.mp4
```

## Search engines

Titles, descriptions, breadcrumbs, structured data and the sitemap all come from `PAGES` in `src/lib/seo.tsx`. For a new
page, add it there and use `pageMetadata` in its `page.tsx`. When a page's content changes, move its `updated` date.

```bash
npm run build && npm start                               # then, in a second terminal:
npm run seo                                              # checks every page on localhost:3000
npm run seo https://boonotch.thatshipyard.com            # the same checks on the live site
```

Search Console: a DNS record on the domain needs no code. To verify with a meta tag instead, set `GOOGLE_SITE_VERIFICATION`
in Vercel and redeploy. Then submit `sitemap.xml`.

## Before deploying

Set `SITE.url` in `src/lib/site.ts` to the real domain.
