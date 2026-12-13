import { NEXADLY_ORIGINS } from "@nexaflow/shared";
import { LEGAL_OPERATOR, PUBLIC_BRAND } from "../../lib/brand";
import { publicPageUrl, publicSiteOrigin } from "../../lib/publicSeo";

function JsonLd({ value }: { value: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(value).replace(/</g, "\\u003c") }} />;
}

export function PublicSiteStructuredData() {
  const origin = publicSiteOrigin();
  return <JsonLd value={{ "@context": "https://schema.org", "@graph": [
    { "@type": "Organization", "@id": `${origin}/#organization`, name: LEGAL_OPERATOR, url: NEXADLY_ORIGINS.home, logo: publicPageUrl("/brand/nexadly-mark.png") },
    { "@type": "WebSite", "@id": `${origin}/#website`, name: PUBLIC_BRAND, url: `${origin}/`, publisher: { "@id": `${origin}/#organization` }, inLanguage: "en-IN", description: "WhatsApp inbox, campaigns and configured customer automation for Shopify, WooCommerce and e-commerce teams." },
  ] }} />;
}

export function PublicBreadcrumbs({ items }: { items: readonly { label: string; path: string }[] }) {
  return <JsonLd value={{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map((item, index) => ({
    "@type": "ListItem", position: index + 1, name: item.label, item: publicPageUrl(item.path),
  })) }} />;
}
