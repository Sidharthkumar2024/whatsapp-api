// Home page: the landing page lives in src/components/marketing/v3 (the
// previous one is kept at /landing-classic).

import { LandingPage } from "../src/components/marketing/v3/LandingPage";
import { PublicSiteStructuredData } from "../src/components/marketing/PublicStructuredData";
import { publicPageMetadata } from "../src/lib/publicSeo";

export const metadata = publicPageMetadata("/", "AI-powered WhatsApp Marketing & Customer Automation", "Bring WhatsApp marketing, AI assistance, team inbox, chatbots, campaigns, Shopify and WooCommerce workflows together with Nexa Flow by Nexadly.");

export default function HomePage() {
  return <><PublicSiteStructuredData /><LandingPage /></>;
}
