import type { MetadataRoute } from "next";
import { COMPARISONS } from "../src/content/comparisons";
import { SOLUTIONS } from "../src/content/solutions";
import { INTEGRATION_PAGES } from "../src/content/integrationPages";
import { PUBLIC_PRODUCTS } from "../src/content/products";
import { TEMPLATE_STARTERS } from "./templates/templateStarters";
import { ARTICLES } from "../src/content/articles";
import { featurePages } from "../src/components/marketing/data";
import { INDUSTRIES } from "../src/components/marketing/industries";
import { PUBLIC_STATIC_PATHS, publicPageUrl } from "../src/lib/publicSeo";
import { repeatsAnotherTemplate } from "../src/lib/templatePages";
import { LEARN_GUIDES } from "./learn/guides";

export default function sitemap(): MetadataRoute.Sitemap {
  if (process.env.SITE_INDEXING === "private") return [];
  const paths = [
    ...PUBLIC_STATIC_PATHS, ...SOLUTIONS.map(item => `/solutions/${item.slug}`), ...INTEGRATION_PAGES.map(item => `/integration-library/${item.slug}`), "/blog", "/product-tour", "/template-library", "/platform-products", ...PUBLIC_PRODUCTS.map(p=>`/platform-products/${p.slug}`), ...COMPARISONS.map(c=>`/compare/${c.slug}`), ...TEMPLATE_STARTERS.filter(t=>!repeatsAnotherTemplate(t)).map(t=>`/template-library/${t.id}`), ...ARTICLES.map(a => `/blog/${a.slug}`),
    ...Object.keys(featurePages).map(slug => `/features/${slug}`),
    ...INDUSTRIES.map(industry => `/industries/${industry.slug}`),
    ...LEARN_GUIDES.map(guide => `/learn/guide/${guide.id}`),
  ];
  return [...new Set(paths)].map(path => ({ url: publicPageUrl(path) }));
}
