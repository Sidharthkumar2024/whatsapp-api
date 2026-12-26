import { featurePages } from "../../src/components/marketing/data";
import { INDUSTRIES } from "../../src/components/marketing/industries";
import { publicPageUrl } from "../../src/lib/publicSeo";

export const dynamic = "force-static";

/** A plain list of the main public pages for AI assistants that read this file. */
export function GET() {
  if (process.env.SITE_INDEXING === "private") return new Response("Not found", { status: 404 });
  const line = (label: string, path: string, text: string) => `- [${label}](${publicPageUrl(path)}): ${text}`;
  const body = [
    "# Nexadly",
    "",
    "> Nexadly is a WhatsApp Business platform by Nexadly Technologies Private Limited, India. Teams use it for a shared inbox, campaigns, chatbots, bookings and store updates.",
    "",
    "## Start here",
    line("Pricing", "/pricing", "plans, limits and add-ons"),
    line("Product tour", "/product-tour", "a film of the real product"),
    line("Compare", "/compare", "how Nexadly differs from other platforms"),
    line("Integrations", "/integration-library", "stores, CRMs, payments and lead sources"),
    line("Learn", "/learn", "step-by-step guides"),
    line("Developer docs", "/docs", "API and webhooks"),
    line("Partners", "/partners", "reseller and white-label programs"),
    "",
    "## Features",
    ...Object.entries(featurePages).filter(([, feature]) => feature.status !== "coming-soon").map(([slug, feature]) => line(feature.title, `/features/${slug}`, feature.intro)),
    "",
    "## Industries",
    ...INDUSTRIES.map(industry => `- [${industry.name}](${publicPageUrl(`/industries/${industry.slug}`)})`),
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
