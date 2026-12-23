import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { BlogLibrary } from "../../src/components/marketing/experience/BlogLibrary";
import { DemoBand } from "../../src/components/marketing/pages/Screens";
import { ARTICLES } from "../../src/content/articles";
import { publicPageMetadata } from "../../src/lib/publicSeo";
import styles from "../../src/components/marketing/experience/experience.module.css";

export const metadata = publicPageMetadata("/blog", "The customer conversation journal", "Original Nexadly guides for WhatsApp templates, consent, Shopify, WooCommerce, forms, customer support and thoughtful automation.");

export default function BlogPage() {
  return <MarketingPageShell light>
    <section className={styles.featureHero}><div className={styles.inner}><div className={styles.heroCopy}><h1>Better conversations.<br /><span>Practical next steps.</span></h1><p>Short guides on templates, consent, stores, bookings and support, written by the Nexadly team.</p></div></div></section>
    <section className={styles.section}><div className={styles.inner}><BlogLibrary articles={ARTICLES} /><div className="mt-16"><DemoBand title="Try it while you read" text="A free account is enough to follow most of these guides." /></div></div></section>
  </MarketingPageShell>;
}
