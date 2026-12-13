// Home page: the landing page lives in src/components/marketing/v3 (the
// previous one is kept at /landing-classic).

import { LandingPage } from "../src/components/marketing/v3/LandingPage";
import { PublicSiteStructuredData } from "../src/components/marketing/PublicStructuredData";
import { publicPageMetadata } from "../src/lib/publicSeo";

export const metadata = publicPageMetadata("/", "WhatsApp for Shopify & WooCommerce", "Nexa Flow helps Shopify, WooCommerce and e-commerce teams manage WhatsApp conversations, order follow-ups, templates and customer automation in one account.");

export default function HomePage() {
  return <><PublicSiteStructuredData /><LandingPage /></>;
}
