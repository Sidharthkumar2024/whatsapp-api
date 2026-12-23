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
  source: "https://aisensy.com/pricing", checked: "20 December 2026",
  scope: "Software subscription prices before GST. Seats, limits and inclusions differ. Messaging and add-ons are separate.",
  rows: [
    { ours: "Solo", theirs: "Basic", monthly: [750,1500], quarterly: [2137.5,4275], annual: [8100,16200] },
    { ours: "Growth", theirs: "Pro", monthly: [1600,3200], quarterly: [4560,9120], annual: [17280,34560] },
    { ours: "Pro", theirs: "Premium", monthly: [4550,9100], quarterly: [12967.5,25935], annual: [49140,98280] },
    { ours: "Pro Plus", theirs: "Unlimited", monthly: [22500,45000], quarterly: [64125,128250], annual: [243000,486000] },
  ],
};
