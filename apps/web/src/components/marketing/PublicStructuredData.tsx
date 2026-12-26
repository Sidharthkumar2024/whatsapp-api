import { NEXADLY_ORIGINS } from "@nexaflow/shared";
import { COMPANY_SALES_PHONE, COMPANY_SUPPORT_PHONE, LEGAL_OPERATOR, PUBLIC_BRAND } from "../../lib/brand";
import { NEXADLY_PUBLIC_SOCIALS } from "../../lib/publicBrandLinks";
import { publicPageUrl, publicSiteOrigin } from "../../lib/publicSeo";

function JsonLd({ value }: { value: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(value).replace(/</g, "\\u003c") }} />;
}

export function PublicSiteStructuredData() {
  const origin = publicSiteOrigin();
  return <JsonLd value={{ "@context": "https://schema.org", "@graph": [
    { "@type": "Organization", "@id": `${origin}/#organization`, name: LEGAL_OPERATOR, url: NEXADLY_ORIGINS.home, logo: publicPageUrl("/brand/nexadly-mark.png"), alternateName: PUBLIC_BRAND, sameAs: Object.values(NEXADLY_PUBLIC_SOCIALS), contactPoint: [["sales", COMPANY_SALES_PHONE], ["customer support", COMPANY_SALES_PHONE], ["customer support", COMPANY_SUPPORT_PHONE]].map(([contactType, telephone]) => ({ "@type": "ContactPoint", contactType, telephone, areaServed: "IN", availableLanguage: ["en", "hi"] })) },
    { "@type": "WebSite", "@id": `${origin}/#website`, name: PUBLIC_BRAND, url: `${origin}/`, publisher: { "@id": `${origin}/#organization` }, inLanguage: "en-IN", description: "WhatsApp inbox, campaigns and configured customer automation for Shopify, WooCommerce and e-commerce teams." },
  ] }} />;
}

export function PublicBreadcrumbs({ items }: { items: readonly { label: string; path: string }[] }) {
  return <JsonLd value={{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map((item, index) => ({
    "@type": "ListItem", position: index + 1, name: item.label, item: publicPageUrl(item.path),
  })) }} />;
}

/** Tells search engines about a film on the page. `path` is the file under /demos without its extension. */
export function PublicVideo({ name, description, path, poster, seconds, uploaded }: { name: string; description: string; path: string; poster: string; seconds: number; uploaded: string }) {
  return <JsonLd value={{ "@context": "https://schema.org", "@type": "VideoObject", name, description, thumbnailUrl: [publicPageUrl(poster)], contentUrl: publicPageUrl(`${path}.mp4`), uploadDate: uploaded, duration: `PT${Math.floor(seconds / 60)}M${seconds % 60}S`, inLanguage: "en", publisher: { "@id": `${publicSiteOrigin()}/#organization` } }} />;
}
