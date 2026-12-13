// Plain link metadata is built from the inventories that render the pages.
// The interactive header receives these records without the page bodies/icons.
import { featurePages } from "../data";
import { INDUSTRIES } from "../industries";
import { featureDiscoveryStatus, featureStatusLabel } from "../../../lib/featureDiscovery";
import { isMetaPublicConnectPaused } from "../../../lib/metaPublicAvailability";

const socialPending = isMetaPublicConnectPaused("social");

export interface PublicNavigationLink { label: string; href: string; description?: string }
export interface PublicNavigationGroup { label: string; links: readonly PublicNavigationLink[] }
export interface PublicNavigationItem extends PublicNavigationLink {
  groups?: readonly PublicNavigationGroup[];
  overviewLabel?: string;
}

const featureCategory: Record<string, string> = {
  inbox: "Conversations & customers", channels: "Conversations & customers", "comment-to-dm": "Conversations & customers", calling: "Conversations & customers",
  "ads-planner": "Marketing & automation", "meta-ads": "Marketing & automation", "google-ads": "Marketing & automation", "review-requests": "Marketing & automation", campaigns: "Marketing & automation", social: "Marketing & automation", workflows: "Marketing & automation", "ai-agents": "Marketing & automation",
  commerce: "Commerce & operations", appointments: "Commerce & operations", integrations: "Commerce & operations", analytics: "Commerce & operations", compliance: "Commerce & operations",
};
const featureGroups = new Map<string, PublicNavigationLink[]>([
  ["Conversations & customers", []], ["Marketing & automation", []], ["Commerce & operations", []],
]);
for (const [slug, page] of Object.entries(featurePages)) {
  const category = featureCategory[slug] ?? "More platform tools";
  const items = featureGroups.get(category) ?? [];
  const status = featureDiscoveryStatus(slug);
  items.push({ label: status ? `${page.title} · ${featureStatusLabel(status)}` : page.title, href: `/features/${slug}`, description: socialPending && slug === "channels"
    ? "Manage WhatsApp and website conversations in your business account." : page.intro });
  featureGroups.set(category, items);
}
const serviceIndustries = new Set(["clinics", "salons-and-spas", "education", "restaurants", "services"]);
const industryLinks = (service: boolean) => INDUSTRIES.filter(industry => serviceIndustries.has(industry.slug) === service)
  .map(industry => ({ label: industry.name, href: `/industries/${industry.slug}`, description: industry.short }));

export const PUBLIC_NAVIGATION: readonly PublicNavigationItem[] = [
  { label: "Features", href: "/features", description: "Explore the tools behind every customer journey.", overviewLabel: "Explore all platform features",
    groups: [...featureGroups].filter(([, items]) => items.length).map(([label, items]) => ({ label, links: items })) },
  { label: "Solutions", href: "/industries", description: "Find the workflows that fit your business.", overviewLabel: "Explore all industries",
    groups: [
      { label: "Bookings & services", links: industryLinks(true) },
      { label: "Sales & customer care", links: industryLinks(false) },
      { label: "Agencies & partners", links: [
        { label: "Partner program", href: "/partners", description: "Compare reseller and white-label account options." },
        { label: "Reseller account", href: "/partners/reseller", description: "Create an account to manage customer businesses." },
        { label: "White-label account", href: "/partners/white-label", description: "Prepare your own brand and customer portal." },
      ] },
    ] },
  { label: "Resources", href: "/learn", description: "Guides, planning tools and help for your next step.", overviewLabel: "Visit Nexa Flow Learn",
    groups: [
      { label: "Learn & build", links: [
        { label: "Nexa Flow Learn", href: "/learn", description: "Browse setup guides and product walkthroughs." },
        { label: "Search guides", href: "/learn/search", description: "Find a guide for a feature or question." },
        { label: "Developer docs", href: "/docs", description: "Connection steps, API keys and signed webhooks." },
        { label: "API quickstart", href: "/docs#api", description: "Review authenticated request examples." },
      ] },
      { label: "Plan your setup", links: [
        { label: "WhatsApp cost calculator", href: "/whatsapp-cost-calculator", description: "Estimate messaging costs for your audience." },
        { label: "Compare options", href: "/compare", description: "Compare approaches to business messaging." },
        { label: "Android & iPhone", href: "/mobile", description: "Explore mobile Inbox access and the Android app." },
      ] },
      { label: "Help & company", links: [
        { label: "Help & FAQs", href: "/#faq", description: "Answers to common getting-started questions." },
        { label: "Contact us", href: "/contact-us", description: "Talk through your business requirements." },
        { label: "Privacy policy", href: "/privacy-policy", description: "How business account data is handled." },
      ] },
    ] },
  { label: "Pricing", href: "/pricing" },
  { label: "Partners", href: "/partners" },
];
