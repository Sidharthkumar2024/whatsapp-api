// Plain link metadata is built from the inventories that render the pages.
// The interactive header receives these records without the page bodies/icons.
import { featurePages } from "../data";
import { PUBLIC_PRODUCTS } from "../../../content/products";
import { INDUSTRIES } from "../industries";
import { SOLUTIONS } from "../../../content/solutions";
import { INTEGRATION_GROUPS, INTEGRATION_PAGES } from "../../../content/integrationPages";

export interface PublicNavigationLink { label: string; href: string; description?: string }
export interface PublicNavigationGroup { label: string; links: readonly PublicNavigationLink[] }
export interface PublicNavigationItem extends PublicNavigationLink {
  groups?: readonly PublicNavigationGroup[];
  overviewLabel?: string;
}

const featureCategory: Record<string, string> = {
  inbox: "Conversations & customers", contacts: "Conversations & customers", "website-chat": "Conversations & customers", channels: "Conversations & customers", "comment-to-dm": "Conversations & customers", calling: "Conversations & customers",
  campaigns: "Marketing & automation", templates: "Marketing & automation", forms: "Marketing & automation", social: "Marketing & automation", workflows: "Marketing & automation", "ai-agents": "Marketing & automation",
  commerce: "Commerce & operations", "developer-api": "Commerce & operations", "claude-mcp": "Commerce & operations", appointments: "Commerce & operations", integrations: "Commerce & operations", analytics: "Commerce & operations", compliance: "Commerce & operations",
};
const featureGroups = new Map<string, PublicNavigationLink[]>([
  ["Conversations & customers", []], ["Marketing & automation", []], ["Commerce & operations", []],
]);
for (const [slug, page] of Object.entries(featurePages)) {
  const category = featureCategory[slug] ?? "More platform tools";
  const items = featureGroups.get(category) ?? [];
  items.push({ label: page.title + (page.status==="coming-soon" ? " · Coming soon" : ""), href: `/features/${slug}`, description: page.intro });
  featureGroups.set(category, items);
}
const serviceIndustries = new Set(["clinics", "salons-and-spas", "education", "restaurants", "services", "fitness"]);
const industryLinks = (service: boolean) => INDUSTRIES.filter(industry => serviceIndustries.has(industry.slug) === service)
  .map(industry => ({ label: industry.name, href: `/industries/${industry.slug}`, description: industry.short }));

export const PUBLIC_NAVIGATION: readonly PublicNavigationItem[] = [
  {label:"Products",href:"/platform-products",description:"Choose a workflow and understand its setup.",overviewLabel:"Explore Nexadly products",groups:[{label:"Customer workflows",links:PUBLIC_PRODUCTS.map(p=>({label:p.title,href:`/platform-products/${p.slug}`,description:p.intro}))}]},
  { label: "Features", href: "/features", description: "Explore the tools behind every customer journey.", overviewLabel: "Explore all platform features",
    groups: [...featureGroups].filter(([, items]) => items.length).map(([label, items]) => ({ label, links: items })) },
  { label: "Solutions", href: "/solutions", description: "Find the workflows that fit your business.", overviewLabel: "Explore all solutions",
    groups: [
      { label: "By goal", links: [...SOLUTIONS.map(item => ({ label: item.name, href: `/solutions/${item.slug}`, description: item.short })), { label: "All industries", href: "/industries", description: "See chats and templates for your trade." }] },
      { label: "Bookings & services", links: industryLinks(true) },
      { label: "Sales & customer care", links: industryLinks(false) },
    ] },
  { label: "Integrations", href: "/integration-library", description: "Connect the store, CRM and payment tools you use.", overviewLabel: "Browse all integrations",
    groups: [["stores", "payments"], ["crm", "leads"], ["ai", "automation"]].map(keys => ({
      label: keys.map(key => INTEGRATION_GROUPS.find(group => group.key === key)!.label).join(" · "),
      links: INTEGRATION_PAGES.filter(item => keys.includes(item.group)).map(item => ({ label: item.name, href: `/integration-library/${item.slug}`, description: item.short })),
    })) },
  { label: "Resources", href: "/learn", description: "Guides, planning tools and help for your next step.", overviewLabel: "Visit Nexadly Learn",
    groups: [
      { label: "Learn & build", links: [
        { label: "Nexadly Learn", href: "/learn", description: "Browse setup guides and product walkthroughs." },
        { label: "Template library", href: "/template-library", description: "Browse our editable industry and language starters." },
        { label: "Journal", href: "/blog", description: "Original guides for commerce, bookings and customer support." },
        { label: "Product tour", href: "/product-tour", description: "Watch the original product film and interactive demos." },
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
  { label: "Partners", href: "/partners", description: "Offer WhatsApp tools to your own clients.", overviewLabel: "See the partner program",
    groups: [{ label: "Agencies & partners", links: [
      { label: "Partner program", href: "/partners", description: "Compare reseller and white-label account options." },
      { label: "White-label platform", href: "/partners/white-label", description: "Your brand, domain and prices. Try your brand on a sample portal." },
      { label: "Reseller account", href: "/partners/reseller", description: "Create an account to manage customer businesses." },
      { label: "Plan your earnings", href: "/partners#earnings", description: "Work out a monthly margin from your own prices." },
    ] }] },
];
