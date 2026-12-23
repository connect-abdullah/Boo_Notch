# Boo Notch website

Next.js (App Router) site for Boo Notch. Pages: `/` and `/best-mac-notch-apps`.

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

## Before deploying

Set `SITE.url` in `src/lib/site.ts` to the real domain.
