import type { MetadataRoute } from "next";
import { publicPageUrl } from "../src/lib/publicSeo";

export default function robots(): MetadataRoute.Robots {
  if (process.env.SITE_INDEXING === "private") return { rules: { userAgent: "*", disallow: "/" } };
  // Crawlers must be able to read the noindex metadata on account/portal pages.
  return { rules: { userAgent: "*", allow: "/", disallow: "/api/" }, sitemap: publicPageUrl("/sitemap.xml") };
}
