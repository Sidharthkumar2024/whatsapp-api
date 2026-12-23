import { Code2, CreditCard, Users } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { IntegrationCards, Hero } from "../../src/components/marketing/pages/parts";
import { LogoOrbit } from "../../src/components/marketing/pages/LogoOrbit";
import { DemoBand } from "../../src/components/marketing/pages/Screens";
import styles from "../../src/components/marketing/pages/pages.module.css";
import { ClosingBand } from "../../src/components/marketing/v3/ClosingBand";
import stage from "../../src/components/marketing/v3/stage.module.css";
import { INTEGRATION_GROUPS, INTEGRATION_PAGES } from "../../src/content/integrationPages";
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata = publicPageMetadata("/integration-library", "WhatsApp integrations", "Connect Shopify, WooCommerce, HubSpot, Zoho CRM, Google Sheets, Razorpay, property portals, AI models and webhooks to your WhatsApp inbox. See the setup for each.");

const NOTES = [
  { Icon: Users, title: "Consent stays with the contact", text: "Synced or imported people still need to agree before you send a campaign." },
  { Icon: CreditCard, title: "Your accounts, your keys", text: "Payments and AI use your own provider accounts. Keys are stored encrypted." },
  { Icon: Code2, title: "Nothing here fits?", text: "Use webhooks and the API, or tell us what you need to connect." },
];

export default function IntegrationLibraryPage() {
  return <MarketingPageShell light>
    <Hero crumbs={[{ label: "Home", href: "/" }]} here="Integrations" title={<>Keep your tools. <span>Add WhatsApp.</span></>} text="Bring orders, contacts, leads and payments into the same chat, and send events back to the systems you already use."><LogoOrbit /></Hero>
    <nav aria-label="Integration types" className={styles.bar}>{INTEGRATION_GROUPS.map(({ key, label }) => <a key={key} href={`#${key}`}>{label}</a>)}</nav>
    <section aria-label="All integrations" className="px-5 pb-10">{INTEGRATION_GROUPS.map(({ key, label, text }) => <div key={key} id={key} className={styles.group}>
      <div><h2>{label}</h2><p>{text}</p></div>
      <IntegrationCards slugs={INTEGRATION_PAGES.filter(({ group }) => group === key).map(({ slug }) => slug)} />
    </div>)}</section>
    <section aria-labelledby="notes-title" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
      <div className={stage.head}><h2 id="notes-title">Good to know <em>before you connect</em></h2></div>
      <ul className={styles.points}>{NOTES.map(({ Icon, title, text }) => <li key={title}><i aria-hidden="true"><Icon size={18} /></i><h3>{title}</h3><p>{text}</p></li>)}</ul>
      <div className="mt-14"><DemoBand title="Using something else?" text="Tell us which tool. Most can connect through webhooks or the API." /></div>
    </div></section>
    <ClosingBand />
  </MarketingPageShell>;
}
