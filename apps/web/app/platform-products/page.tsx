import { PUBLIC_PRODUCTS } from "../../src/content/products";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { Hero, Points } from "../../src/components/marketing/pages/parts";
import { Chips, PictureCards, ScreenPicture } from "../../src/components/marketing/pages/Screens";
import type { ScreenId } from "../../src/components/marketing/pages/screenCatalog";
import { ClosingBand } from "../../src/components/marketing/v3/ClosingBand";
import stage from "../../src/components/marketing/v3/stage.module.css";
import styles from "../../src/components/marketing/pages/screens.module.css";
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata = publicPageMetadata("/platform-products", "WhatsApp Products and Customer Automation", "Explore Nexadly WhatsApp marketing, Business API connection, AI customer automation and business verification assistance.");

const COVERS: Record<string, ScreenId> = { "whatsapp-marketing": "campaigns", "whatsapp-business-api": "inbox", "ai-customer-automation": "chatbot", "verification-assistance": "home" };
const SHARED = [
  { title: "One contact record", text: "Chats, orders, bookings and tags stay with the same person." },
  { title: "Roles for your team", text: "Choose who can answer, send campaigns or change settings." },
  { title: "Official connection", text: "Numbers connect through Meta. There is no phone to keep online." },
];

export default function ProductsPage() {
  return <MarketingPageShell light>
    <Hero crumbs={[{ label: "Home", href: "/" }]} here="Products" title={<>One workspace. <span>Four ways to start.</span></>} text="Send campaigns, connect your number, automate replies or prepare for Meta verification. Start with one and add the rest when you need it.">
      <Chips items={["One team inbox", "Chatbot on your canvas", "Results you can check"]}><div className={styles.heroPicture}><ScreenPicture id="inbox" priority /></div></Chips>
    </Hero>
    <section aria-label="Products" className={stage.section}><div className={stage.inner}>
      <PictureCards heading="h2" items={PUBLIC_PRODUCTS.map(({ slug, title, intro }) => ({ title, text: intro, screen: COVERS[slug], href: `/platform-products/${slug}`, link: `Explore ${title}` }))} />
    </div></section>
    <section aria-labelledby="shared-title" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
      <div className={stage.head}><h2 id="shared-title">The same base <em>under each one</em></h2></div><Points items={SHARED} />
      <p className="mt-8 text-center text-sm text-[#4b5563]">CallVani, Adgrowly, SwiftUPI and ChairManage have separate accounts and terms. <a href="https://nexadly.com/products/" className="font-semibold text-[#166534] underline underline-offset-4">See the Nexadly product family</a></p>
    </div></section>
    <ClosingBand />
  </MarketingPageShell>;
}
