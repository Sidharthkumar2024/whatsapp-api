import type { MetadataRoute } from "next";
import { ARTICLES } from "../src/content/articles";
import { featurePages } from "../src/components/marketing/data";
import { INDUSTRIES } from "../src/components/marketing/industries";
import { PUBLIC_STATIC_PATHS, publicPageUrl } from "../src/lib/publicSeo";
import { LEARN_GUIDES } from "./learn/guides";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    ...PUBLIC_STATIC_PATHS, "/blog", "/product-tour", ...ARTICLES.map(a => `/blog/${a.slug}`),
    ...Object.keys(featurePages).map(slug => `/features/${slug}`),
    ...INDUSTRIES.map(industry => `/industries/${industry.slug}`),
    ...LEARN_GUIDES.map(guide => `/learn/guide/${guide.id}`),
  ];
  return [...new Set(paths)].map(path => ({ url: publicPageUrl(path) }));
}
