// Home page: the landing page lives in src/components/marketing/v3 (the
// previous one is kept at /landing-classic).

import { LandingPage } from "../src/components/marketing/v3/LandingPage";
import { PublicSiteStructuredData } from "../src/components/marketing/PublicStructuredData";
import { publicPageMetadata } from "../src/lib/publicSeo";

export const metadata = publicPageMetadata("/", "WhatsApp Inbox, AI & Customer Automation", "Nexa Flow by Nexadly connects business conversations, AI assistance, campaigns, chatbots, bookings and commerce workflows in one business account.");

export default function HomePage() {
  return <><PublicSiteStructuredData /><LandingPage /></>;
}
