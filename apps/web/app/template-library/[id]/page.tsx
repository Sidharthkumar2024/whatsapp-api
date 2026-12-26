import Link from "next/link";
import { notFound } from "next/navigation";
import { STARTER_INDUSTRIES, TEMPLATE_STARTERS } from "../../templates/templateStarters";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { PublicBreadcrumbs } from "../../../src/components/marketing/PublicStructuredData";
import { publicPageMetadata } from "../../../src/lib/publicSeo";
import { customerPortalHref } from "../../../src/lib/portalLinks";
import { TEMPLATE_LANGUAGE_NAMES, relatedTemplates, repeatsAnotherTemplate, templateEnglishName, templatePageDescription, templatePageTitle, templatePreview, templateTranslations } from "../../../src/lib/templatePages";
import styles from "../../../src/components/marketing/experience/experience.module.css";

type Props = { params: Promise<{ id: string }> };

const WHEN = {
  UTILITY: "Use it for something the customer already asked for or bought, such as an order, a visit or a bill. Keep offers out of it, or Meta may move it to Marketing.",
  MARKETING: "Use it for offers, news and invitations. Send it only to people who agreed to hear from you, and give them an easy way to stop.",
  AUTHENTICATION: "Use it only to send a one-time code. Meta fixes the wording of these messages, so you choose the options and not the text.",
} as const;

const CHECKS = [
  { title: "Check category and intent", copy: "Make sure the purpose fits the category and current Meta guidance. Promotions and service updates need different treatment." },
  { title: "Use accurate sample values", copy: "Replace placeholders with representative, non-sensitive samples. Review media and buttons where applicable." },
  { title: "Submit through your account", copy: "Meta reviews the finished template on the connected WhatsApp account. A starter does not guarantee approval or message delivery." },
];

export function generateStaticParams() { return TEMPLATE_STARTERS.map(({ id }) => ({ id })); }

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const template = TEMPLATE_STARTERS.find(item => item.id === id);
  if (!template) return {};
  const metadata = publicPageMetadata(`/template-library/${id}`, templatePageTitle(template), templatePageDescription(template));
  return repeatsAnotherTemplate(template) ? { ...metadata, robots: { index: false, follow: true } } : metadata;
}

export default async function TemplatePage({ params }: Props) {
  const { id } = await params;
  const template = TEMPLATE_STARTERS.find(item => item.id === id);
  if (!template) notFound();
  const language = TEMPLATE_LANGUAGE_NAMES[template.language];
  const lang = template.language === "en_US" ? "en" : template.language;
  const industry = STARTER_INDUSTRIES[template.industry];
  const name = templateEnglishName(template);
  const translations = templateTranslations(template);
  const values = [...new Set([...template.body.matchAll(/\{\{(\d+)\}\}/g)].map(match => match[1]))];
  const facts = [
    ["Meta category", template.category.charAt(0) + template.category.slice(1).toLowerCase()],
    ["Language", language],
    ["Business type", industry],
    ["Length", `${template.body.length} characters`],
    ...(template.quickReplies?.length ? [["Reply buttons", template.quickReplies.join(", ")]] : []),
  ];

  return <MarketingPageShell light>
    <PublicBreadcrumbs items={[{ label: "Home", path: "/" }, { label: "Template library", path: "/template-library" }, { label: `${name} (${language})`, path: `/template-library/${id}` }]} />
    <section className={styles.featureHero}><div className={styles.heroInner}>
      <div className={styles.heroCopy}>
        <p>{industry} / {language.toUpperCase()}</p>
        <h1 lang={lang}>{template.title}</h1>
        {template.language !== "en_US" && <p>{name}: a WhatsApp template in {language}.</p>}
        <p>An editable {template.category.toLowerCase()} starter for your next customer message. Replace sample values with relevant, accurate details.</p>
        <div className={styles.heroActions}><Link href={customerPortalHref("/signup")}>Create a workspace to customise</Link><Link href="/template-library" style={{ background: "white", color: "#21683c" }}>All templates →</Link></div>
      </div>
      <div className="rounded-3xl border border-green-100 bg-[#eaf2e5] p-7">
        <p className="mb-5 text-xs font-semibold uppercase tracking-wider text-green-800">SAMPLE MESSAGE PREVIEW</p>
        <div className="rounded-2xl bg-white p-6 shadow-sm" lang={lang}><p className="whitespace-pre-wrap break-words text-base leading-8 text-slate-800">{templatePreview(template)}</p>{template.footer && <p className="mt-5 text-xs text-slate-500">{template.footer}</p>}</div>
        {template.quickReplies?.map(button => <div key={button} lang={lang} className="mt-2 rounded-xl border border-green-100 bg-white p-3 text-center text-sm font-semibold text-green-800">{button}</div>)}
        <p className="mt-5 text-xs leading-6 text-slate-600">Illustrative values · no message is sent</p>
      </div>
    </div></section>
    <section className={styles.section}><div className={styles.inner}>
      <div className={styles.sectionHead}><p className={styles.eyebrow}>ABOUT THIS TEMPLATE</p><h2>When to use {template.language === "en_US" ? "it" : `“${name}”`}</h2><p>{WHEN[template.category]}</p></div>
      <div className="mt-7 grid items-start gap-6 lg:grid-cols-2">
        <dl className="divide-y divide-green-100 rounded-2xl border border-green-100 bg-white px-6">{facts.map(([label, value]) => <div key={label} className="flex justify-between gap-6 py-4 text-sm"><dt className="text-slate-600">{label}</dt><dd className="text-right font-semibold text-green-950">{value}</dd></div>)}</dl>
        {values.length > 0 && <table className="w-full overflow-hidden rounded-2xl border border-green-100 bg-white text-left text-sm">
          <caption className="sr-only">Values you fill in</caption>
          <thead className="bg-green-50 text-green-950"><tr><th scope="col" className="px-6 py-4 font-semibold">You fill in</th><th scope="col" className="px-6 py-4 font-semibold">Sample</th></tr></thead>
          <tbody className="divide-y divide-green-100">{values.map(number => <tr key={number}><td className="px-6 py-4 font-mono text-slate-700">{`{{${number}}}`}</td><td className="break-words px-6 py-4 text-slate-800" lang={lang}>{template.samples[number] ?? "Your value"}</td></tr>)}</tbody>
        </table>}
      </div>
    </div></section>
    <section className={styles.section}><div className={styles.inner}>
      <div className={styles.sectionHead}><p className={styles.eyebrow}>MAKE IT YOUR OWN</p><h2>Review the draft before submission.</h2></div>
      <pre lang={lang} className="mt-7 whitespace-pre-wrap break-words rounded-2xl border border-green-100 bg-green-50 p-6 text-sm leading-8 text-green-950">{template.body}</pre>
      <div className={styles.cards}>{CHECKS.map(item => <article key={item.title} className={styles.card}><h3>{item.title}</h3><p>{item.copy}</p></article>)}</div>
      <div className={styles.linkRow}><Link href="/features/templates">Explore template tools →</Link><Link href="/blog/template-message-review">Read the review guide →</Link></div>
    </div></section>
    <section className={styles.section}><div className={styles.inner}>
      <div className={styles.sectionHead}><p className={styles.eyebrow}>MORE TEMPLATES</p><h2>{template.industry === "general" ? "More templates for any business" : `More templates: ${industry}`}</h2></div>
      {translations.length > 0 && <p className="mt-5 text-sm text-slate-700">Also in {translations.map((other, index) => <span key={other.id}>{index > 0 && ", "}<Link href={`/template-library/${other.id}`} className="font-semibold text-green-800 underline underline-offset-4">{TEMPLATE_LANGUAGE_NAMES[other.language]}</Link></span>)}.</p>}
      <ul className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{relatedTemplates(template).map(other => <li key={other.id}><Link href={`/template-library/${other.id}`} className="block h-full rounded-2xl border border-green-100 bg-white p-5 hover:border-green-400"><span className="block font-semibold text-green-950">{templateEnglishName(other)}</span><span className="mt-2 block text-sm text-slate-600">{TEMPLATE_LANGUAGE_NAMES[other.language]} · {other.category.toLowerCase()}</span></Link></li>)}</ul>
    </div></section>
  </MarketingPageShell>;
}
