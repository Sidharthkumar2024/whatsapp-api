import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { BlogLibrary } from "../../src/components/marketing/experience/BlogLibrary";
import { ARTICLES } from "../../src/content/articles";
import { publicPageMetadata } from "../../src/lib/publicSeo";
import styles from "../../src/components/marketing/experience/experience.module.css";
export const metadata=publicPageMetadata("/blog","The customer conversation journal","Original Nexa Flow guides for WhatsApp templates, consent, Shopify, WooCommerce, forms, customer support and thoughtful automation.");
export default function BlogPage(){return <MarketingPageShell light><section className={styles.featureHero}><div className={styles.inner}><div className={styles.heroCopy}><p>THE NEXA FLOW JOURNAL</p><h1>Better conversations.<br/><span>Practical next steps.</span></h1><p>Original guides for the people connecting customer conversations, commerce and everyday operations. Find a topic and put the next step in context.</p></div></div></section><section className={styles.section}><div className={styles.inner}><BlogLibrary articles={ARTICLES}/></div></section></MarketingPageShell>}
