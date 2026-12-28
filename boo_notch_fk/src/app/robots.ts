import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

// The whole site is public. A page that should stay out of search needs `robots: { index: false }` in its metadata, not a rule here.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${SITE.url}/sitemap.xml` };
}
