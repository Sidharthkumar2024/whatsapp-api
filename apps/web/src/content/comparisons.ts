import type { OptionRow } from "../components/marketing/OptionTable";
import { isMetaPublicConnectPaused } from "../lib/metaPublicAvailability";

export const COMPARISONS = [
 {slug:"aisensy",name:"AiSensy",url:"https://aisensy.com/",pricing:"https://aisensy.com/pricing",focus:"AiSensy presents WhatsApp marketing alongside Campaign, Ads and Sales agents and an AI Assistant.",checks:["Ask which agent actions are included in the chosen plan.","Review creative, audience and spend before advertising.","Test the specific store and number you intend to connect."]},
 {slug:"interakt",name:"Interakt",url:"https://www.interakt.shop/",pricing:"https://www.interakt.shop/pricing/",focus:"Interakt presents WhatsApp engagement, a shared team inbox, Shopify commerce and AI-assisted customer journeys.",checks:["Check the Shopify connection and required store permissions.","Ask about WhatsApp, Instagram and RCS availability for your account.","Confirm automation, users and charges in the selected plan."]},
 {slug:"wati",name:"Wati",url:"https://www.wati.io/",pricing:"https://www.wati.io/pricing/",focus:"Wati presents a multichannel inbox, AI assistance, autonomous agents and connected business tools.",checks:["Test the exact channels your team will use.","Review AI actions, model options and handoff behaviour.","Confirm the integrations and seats included in your plan."]},
 {slug:"emovur",name:"Emovur",url:"https://emovur.com/",pricing:"https://emovur.com/",focus:"Emovur combines a shared inbox and WhatsApp marketing with CRM, social publishing and local profile management for multi-location teams.",checks:["Route a new enquiry to one outlet and check who can see it.","Trace a lead from a campaign to a CRM record.","Ask which branch reporting and social tools are included."]},
] as const;
export const COMPARISON_ROWS=[
 {title:"Team conversations",ours:"Shared inbox with assignment, customer context, labels and role controls.",theirs:"A shared inbox is described on the vendor's site."},
 {title:"Campaigns",ours:"Template-led campaigns with a reviewed audience and recorded WhatsApp consent.",theirs:"WhatsApp campaigns or broadcasts are advertised."},
 {title:"AI and automation",ours:"Configure knowledge, workflow steps and fallback to your team.",theirs:"AI-assisted or agent-led automation is advertised; check the selected plan."},
 {title:"Commerce and integrations",ours:"Configured Shopify/WooCommerce events, API keys and signed webhooks.",theirs:"Business integrations are advertised; verify your specific connector."},
 {title:"What to test",ours:"Number eligibility, live delivery, workflow permissions and team handoff.",theirs:"Run the same acceptance test on the vendor's trial or demo."},
] as const;

export const AISENSY_PRICE_REFERENCE = {
  source: "https://aisensy.com/pricing", checked: "25 December 2026",
  scope: "Software subscription prices before GST. Seats, limits and inclusions differ. Messaging and add-ons are separate.",
  rows: [
    { ours: "Solo", theirs: "Basic", monthly: [499,1500], quarterly: [1349,4275], annual: [3999,16200] },
    { ours: "Growth", theirs: "Pro", monthly: [999,3200], quarterly: [2699,9120], annual: [7999,34560] },
    { ours: "Pro", theirs: "Premium", monthly: [1999,9100], quarterly: [5399,25935], annual: [15999,98280] },
    { ours: "Pro Plus", theirs: "Unlimited", monthly: [4999,45000], quarterly: [13499,128250], annual: [39999,486000] },
  ],
};

/** Column order: Nexadly, Interakt, Wati, AiSensy. Each vendor cell comes from
 * that vendor's own pricing page on the date below. When the page does not say,
 * the cell says "Not stated": silence is never shown as a missing feature. */
export const VENDORS = ["interakt", "wati", "aisensy"] as const;
export const VENDORS_CHECKED = "25 December 2026";
export const VENDOR_PRICES = ["\u20b9499/month (Solo)", "\u20b92,799/month (Growth)", "\u20b92,699/month, billed quarterly (Growth)", "\u20b91,500/month (Basic)"] as const;

export function vendorRows(): OptionRow[] {
  const social = !isMetaPublicConnectPaused("social");
  return [
    { feature: "Free plan", cells: [["yes", "Free Forever: 1 person, 100 contacts"], ["partly", "Free trial"], ["partly", "7-day free trial"], ["yes", "Free Forever plan"]] },
    { feature: "People included at that price", cells: [["partly", "2 on Solo, up to 25 on Pro Plus"], ["yes", "Unlimited agents"], ["partly", "3 on Growth, 5 on Pro"], ["yes", "Unlimited, with a fair-use limit of 200"]] },
    { feature: "Shared team inbox", cells: ["yes", "yes", "yes", "unstated"] },
    { feature: "Instagram chats", cells: [social ? ["yes", "Every paid plan; needs a Meta account"] : ["no", "Not open to customers yet"], ["yes", "Growth and Advanced"], ["yes", "Growth"], "unstated"] },
    { feature: "Chatbot builder", cells: [["yes", "Every paid plan, with branches"], ["partly", "Basic on Growth, branches on Advanced"], ["yes", "Connected chatbots from Pro"], ["addon", "\u20b92,500/month for 5 chatbots"]] },
    { feature: "AI agent", cells: [["yes", "Every paid plan; needs an AI key or credits"], ["addon", "Sold as an add-on"], ["yes", "1 agent and 2,000 credits a month on Growth"], ["addon", "\u20b91,350/month with 1,000 AI messages"]] },
    { feature: "WhatsApp forms", cells: ["yes", ["yes", "Send in campaigns from Growth"], ["yes", "Forms on Pro"], ["partly", "Listed; plan not stated"]] },
    { feature: "WhatsApp calling", cells: [["partly", "Beta, on eligible numbers"], ["yes", "Advanced"], ["yes", "Listed in the Growth inbox"], "unstated"] },
    { feature: "Payments in the chat", cells: [["yes", "Through your own gateway"], ["yes", "Growth"], "unstated", ["partly", "Listed; plan not stated"]] },
    { feature: "API and webhooks", cells: [["yes", "Every paid plan"], ["yes", "API from Growth"], ["partly", "API on Growth, webhooks from Pro"], ["partly", "Listed; plan not stated"]] },
    { feature: "White label", cells: [["yes", "Your brand, domain and prices"], ["unstated", "Has a partner program"], ["unstated", "Has a reseller program"], ["unstated", "Has a partner program"]] },
  ];
}
