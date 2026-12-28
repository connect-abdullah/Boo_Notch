// Checks what search engines see, on a running site: node scripts/seo-check.mjs [base url]
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const problems = [];
const check = (ok, message) => ok || problems.push(message);
const get = (url, options) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15000), ...options });
const all = (html, re) => [...html.matchAll(re)].map((m) => m[1].replaceAll("&amp;", "&"));
const meta = (html, name) => all(html, new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`, "g"));

const robots = await get(`${base}/robots.txt`);
const robotsText = await robots.text();
check(robots.status === 200, `/robots.txt answers ${robots.status}`);
check(!/^disallow: *\S/im.test(robotsText), "/robots.txt blocks something");
const sitemapUrl = robotsText.match(/^sitemap: *(\S+)/im)?.[1] ?? "";
const site = sitemapUrl ? new URL(sitemapUrl).origin : base;
check(site.startsWith("https://"), "/robots.txt has no https sitemap address");

const sitemap = await get(`${base}/sitemap.xml`);
const sitemapText = await sitemap.text();
check(sitemap.status === 200 && sitemap.headers.get("content-type")?.includes("xml"), "/sitemap.xml is not served as XML");
const urls = all(sitemapText, /<loc>([^<]*)<\/loc>/g);
const dates = all(sitemapText, /<lastmod>([^<]*)<\/lastmod>/g);
check(dates.length === urls.length && dates.every((d) => Date.parse(d) <= Date.now()), "/sitemap.xml has a missing, invalid or future lastmod");

// Every page.tsx must be in the sitemap. shortcut: static routes only, extend it with the first [slug] page.
const app = join(dirname(fileURLToPath(import.meta.url)), "../src/app");
const routes = readdirSync(app, { recursive: true }).filter((f) => /(^|\/)page\.tsx$/.test(f)).map((f) => (f === "page.tsx" ? "" : `/${dirname(f)}`));
check(routes.map((r) => site + r).sort().join() === [...urls].sort().join(), `sitemap and routes differ: ${urls.join(" ")} / ${routes.join(" ")}`);

const links = new Set();
const seen = new Map();
await Promise.all(urls.map(async (url) => {
  const path = url.slice(site.length) || "/";
  const res = await get(base + path);
  const html = await res.text();
  const at = (message) => `${path}: ${message}`;
  check(res.status === 200, at(`answers ${res.status}`));
  check(!/noindex/i.test(meta(html, "robots").join() + res.headers.get("x-robots-tag")), at("is noindex"));
  const single = {
    title: all(html, /<title>([^<]*)<\/title>/g),
    h1: all(html, /<h1[^>]*>(.*?)<\/h1>/gs),
    canonical: all(html, /<link rel="canonical" href="([^"]*)"/g),
    ...Object.fromEntries(["description", "og:title", "og:description", "og:url", "og:image", "twitter:card", "twitter:title", "twitter:image"].map((n) => [n, meta(html, n)])),
  };
  for (const [name, found] of Object.entries(single)) check(found.length === 1 && found[0], at(`has ${found.length} ${name}`));
  check(single.canonical[0] === url && single["og:url"][0] === url, at(`canonical ${single.canonical[0]} or og:url ${single["og:url"][0]} is not ${url}`));
  for (const name of ["title", "description", "og:title", "og:description"]) {
    const key = `${name} ${single[name][0]}`;
    check(!seen.has(key), at(`same ${name} as ${seen.get(key)}`));
    seen.set(key, path);
  }
  const levels = all(html, /<h([1-6])[ >]/g).map(Number);
  check(levels.every((l, i) => l <= (levels[i - 1] ?? 0) + 1), at(`skips a heading level: ${levels.join("")}`));
  check(all(html, /(<img [^>]*>)/g).every((i) => /alt="[^"]+"/.test(i)), at("has an image without alt text"));

  const graph = all(html, /<script type="application\/ld\+json">(.*?)<\/script>/gs).flatMap((s) => JSON.parse(s)["@graph"]);
  const types = graph.map((n) => n["@type"]);
  const wanted = ["Organization", "WebSite", "WebPage", path === "/" ? "SoftwareApplication" : "BreadcrumbList"];
  check(wanted.every((t) => types.includes(t)), at(`structured data has only ${types}`));
  const ids = new Set(graph.map((n) => n["@id"]));
  const refs = graph.flatMap((n) => Object.values(n)).filter((v) => v?.["@id"]).map((v) => v["@id"]);
  check(refs.every((r) => ids.has(r)), at("structured data points to an id that is not on the page"));

  for (const href of [...all(html, /<a [^>]*?href="([^"]*)"/g), ...all(html, /<img [^>]*?src="([^"]*)"/g), single["og:image"][0], ...(JSON.stringify(graph).match(/https:\/\/[^"#]+(#[^"]*)?/g) ?? [])].filter(Boolean)) {
    if (/^(https?:|\/)/.test(href)) links.add(href.startsWith("/") ? site + href : href);
    else if (href.startsWith("#")) links.add(url + (path === "/" ? "/" : "") + href);
  }
}));

const pages = new Map();
const fetchPage = (url) => pages.get(url) ?? pages.set(url, get(url.replace(site, base), { redirect: url.startsWith(site) ? "manual" : "follow" }).then(async (r) => ({ status: r.status, html: await r.text() }), (e) => ({ status: String(e.cause ?? e) }))).get(url);
const notes = [];
await Promise.all([...links].map(async (link) => {
  const [url, hash] = link.split("#");
  const { status, html } = await fetchPage(url);
  if (status !== 200) {
    // Other sites may turn a script away, so only a clear "gone" counts against us.
    if (url.startsWith(site) || status === 404 || status === 410) problems.push(`broken link ${link} (${status})`);
    else notes.push(`could not check ${link} (${status})`);
  } else if (hash && url.startsWith(site) && !/^(organization|website|webpage)$/.test(hash)) check(html.includes(`id="${hash}"`), `no #${hash} on ${url}`);
}));

const missing = await get(`${base}/this-page-does-not-exist`);
check(missing.status === 404 && /noindex/.test(await missing.text()), "a missing page is not a noindex 404");
const slash = await get(`${base}${urls.at(-1).slice(site.length)}/`);
check(slash.status === 308, `a trailing slash answers ${slash.status}, not a redirect`);

notes.forEach((n) => console.log(`note: ${n}`));
problems.forEach((p) => console.error(`FAIL ${p}`));
console.log(`${urls.length} pages, ${links.size} links, ${problems.length} problems`);
process.exitCode = problems.length ? 1 : 0;
