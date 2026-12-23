// Public integration pages. Each entry describes a connection that exists in
// the product today; setup steps follow the screens in Integrations, Lead
// sources, AI providers and API keys. A test keeps the list in step with the
// connector catalogue.

export const INTEGRATION_GROUPS = [
  { key: "stores", label: "Stores and delivery", text: "Start messages from real orders and shipments." },
  { key: "crm", label: "CRM and data", text: "Keep contacts matched with the tools your team already uses." },
  { key: "leads", label: "Lead sources", text: "Reply to portal and form enquiries while they are fresh." },
  { key: "payments", label: "Payments", text: "Collect money into your own account." },
  { key: "ai", label: "AI models", text: "Use your own provider account for replies and drafts." },
  { key: "automation", label: "Automation and code", text: "Pass events to other apps, or build your own." },
] as const;

export interface IntegrationPage {
  slug: string; name: string; group: (typeof INTEGRATION_GROUPS)[number]["key"]; logo?: string;
  short: string; intro: string;
  uses: ReadonlyArray<{ title: string; text: string }>;
  setup: readonly string[];
  needs: string;
  lines: ReadonlyArray<readonly ["in" | "out" | "card", string]>;
  connector?: string;
}

const aiSetup = (name: string) => [`Create an API key in your ${name} account.`, "Open AI providers and paste the key. It is stored encrypted.", "Choose the model and where it may be used.", "Test a reply before turning it on for customers."];
const flowSetup = (name: string) => [`Create a webhook trigger in ${name} and copy its URL.`, `Open Integrations, choose ${name} and paste the URL.`, "Pick the events to send.", "Send a test and check the delivery log."];

export const INTEGRATION_PAGES: readonly IntegrationPage[] = [
  { slug: "shopify", name: "Shopify", group: "stores", logo: "shopify.svg", connector: "SHOPIFY", short: "Order messages, cart reminders and product sharing.",
    intro: "Connect your store to answer order questions, start a chatbot from an order and remind shoppers about an open checkout.",
    uses: [{ title: "Order messages", text: "Start a chatbot when an order is created, paid or fulfilled." }, { title: "Cart reminders", text: "Before sending, we check that the checkout is still open and the shopper agreed to messages." }, { title: "Products in chat", text: "Import product variants into a catalogue and share them from the inbox." }],
    setup: ["Enter your myshopify.com address and approve access in Shopify.", "Open the Shopify hub to set up order and checkout events.", "Choose a chatbot and pick the Shopify trigger.", "Place a test order and check the result."], needs: "A Shopify store you can approve apps for.",
    lines: [["card", "Order #1042 paid"], ["out", "Thanks Asha! We're packing your order."], ["in", "Can I change the size?"]] },
  { slug: "woocommerce", name: "WooCommerce", group: "stores", logo: "woocommerce.png", connector: "WOOCOMMERCE", short: "Signed order events from your WordPress store.",
    intro: "Send new and completed orders from WooCommerce into WhatsApp workflows, with every event signed and checked.",
    uses: [{ title: "Order confirmation", text: "Message the customer when an order comes in." }, { title: "After delivery", text: "Ask for feedback when an order is completed." }, { title: "Customer details", text: "Save the buyer as a contact with order context." }],
    setup: ["Connect the store with a signing secret.", "Copy the signed webhook URL.", "In WooCommerce, add an order.created or order.updated webhook with the same URL and secret.", "Choose a chatbot and pick the WooCommerce trigger."], needs: "Admin access to your WooCommerce settings.",
    lines: [["card", "New WooCommerce order"], ["out", "Hi Neel, we received your order"], ["in", "When will it arrive?"]] },
  { slug: "shiprocket", name: "Shiprocket", group: "stores", logo: "shiprocket.png", connector: "SHIPROCKET", short: "Courier status and delivery dates in the chat.",
    intro: "Receive tracking updates from Shiprocket and tell customers where the parcel is before they ask.",
    uses: [{ title: "Tracking updates", text: "Receive status, courier, tracking number and expected date." }, { title: "Fewer status questions", text: "Send an approved update when the parcel moves." }, { title: "Context for the team", text: "Agents see the latest status beside the chat." }],
    setup: ["Open Integrations and connect Shiprocket.", "Copy the signed webhook URL.", "Add it in your Shiprocket webhook settings.", "Check the first update in the event log."], needs: "A Shiprocket account with webhooks available.",
    lines: [["card", "Out for delivery · today"], ["out", "Your parcel arrives today by 7 pm"], ["in", "Please leave it with security"]] },
  { slug: "google-sheets", name: "Google Sheets", group: "crm", logo: "google-sheets.svg", connector: "GOOGLE_SHEETS", short: "Move contacts to and from a sheet.",
    intro: "Keep a contact list in Google Sheets and sync it in either direction when you need to.",
    uses: [{ title: "Bring in a list", text: "Import contacts from a sheet your team already keeps." }, { title: "Share results", text: "Export contacts for people who don't use the inbox." }, { title: "See each sync", text: "Check what was added, updated or skipped." }],
    setup: ["Sign in with Google and allow access.", "Paste the spreadsheet ID from the sheet's address.", "Choose import or export.", "Review the sync result."], needs: "A Google account that can open the sheet.",
    lines: [["card", "126 contacts imported"], ["card", "4 rows skipped · missing number"], ["out", "Hi Riya, thanks for joining us"]] },
  { slug: "google-calendar", name: "Google Calendar", group: "crm", logo: "google-calendar.svg", connector: "GOOGLE_CALENDAR", short: "Bookings from chat, on your calendar.",
    intro: "Add appointments made in WhatsApp to a Google Calendar and refresh the linked event when it changes.",
    uses: [{ title: "Bookings on the calendar", text: "Each confirmed appointment can create an event." }, { title: "Changes kept together", text: "Linked events can be refreshed after a change." }, { title: "One place to look", text: "Staff keep using the calendar they know." }],
    setup: ["Sign in with Google and allow calendar access.", "Choose a calendar, or use the main one.", "Set your services and working hours.", "Make a test booking."], needs: "A Google account with edit access to the calendar.",
    lines: [["in", "Friday at 4 pm works"], ["card", "Added to Google Calendar"], ["out", "Booked! I'll remind you on Thursday."]] },
  { slug: "hubspot", name: "HubSpot", group: "crm", logo: "hubspot.svg", connector: "HUBSPOT", short: "Two-way contact sync with your CRM.",
    intro: "Bring HubSpot contacts into WhatsApp and send new chat contacts back, so sales and support share one list.",
    uses: [{ title: "Import contacts", text: "Start with the people already in HubSpot." }, { title: "Send contacts back", text: "Export contacts created from chats." }, { title: "Avoid duplicates", text: "Contacts are matched before a new one is made." }],
    setup: ["Choose HubSpot and approve access.", "Pick import or export.", "Run the first sync.", "Review updated and skipped contacts."], needs: "A HubSpot user who can approve apps.",
    lines: [["card", "Contact matched in HubSpot"], ["out", "Hi Karan, following up on your demo"], ["in", "Can we do Tuesday?"]] },
  { slug: "zoho-crm", name: "Zoho CRM", group: "crm", logo: "zoho.svg", connector: "ZOHO_CRM", short: "Keep Zoho contacts and chats in step.",
    intro: "Connect Zoho CRM to import contacts, export new ones and keep both sides current.",
    uses: [{ title: "Import contacts", text: "Use your Zoho list in campaigns, with consent recorded." }, { title: "Export new people", text: "Send contacts from chats back to Zoho." }, { title: "Stay connected", text: "Access renews by itself after you approve it." }],
    setup: ["Choose Zoho CRM and, if needed, your accounts region.", "Approve access in Zoho.", "Run an import or export.", "Check the sync result."], needs: "A Zoho CRM user who can approve access.",
    lines: [["card", "38 contacts updated from Zoho"], ["out", "Hi Meera, your quote is ready"], ["in", "Please send it"]] },
  { slug: "property-portals", name: "Property portals", group: "leads", short: "Leads from 99acres, MagicBricks, Housing.com and more.",
    intro: "Give each portal its own private address. New leads become contacts and get your approved first message.",
    uses: [{ title: "First reply", text: "Send an approved template when the lead arrives." }, { title: "Fair sharing", text: "Assign each lead to an available teammate." }, { title: "Source report", text: "Compare portals by leads and reply time." }],
    setup: ["Open Lead sources and choose the portal.", "Copy the private address.", "Ask the portal to send leads to it.", "Send a test lead and map any missing fields."], needs: "A portal account that can forward leads to a URL.",
    lines: [["card", "New lead · Oak Court, 2 BHK"], ["out", "Hi Neel, shall I send the floor plan?"], ["in", "Yes, and the price"]] },
  { slug: "indiamart", name: "IndiaMART", group: "leads", short: "Buyer enquiries fetched for you.",
    intro: "Add your IndiaMART CRM key and new buyer enquiries are collected regularly, saved and assigned.",
    uses: [{ title: "Automatic collection", text: "Enquiries are fetched with your CRM key." }, { title: "Product context", text: "The product and message stay with the contact." }, { title: "Reminders", text: "Get a nudge when a lead has no reply." }],
    setup: ["Create a CRM key in IndiaMART.", "Open Lead sources and choose IndiaMART.", "Paste the key. It is stored encrypted.", "Check the first enquiries."], needs: "An IndiaMART seller account with CRM access.",
    lines: [["card", "Enquiry: 200 cotton bags"], ["out", "Hi, which size do you need?"], ["in", "14 × 16 inch"]] },
  { slug: "website-forms", name: "Website and lead forms", group: "leads", short: "Any form that can send to a URL.",
    intro: "Connect a website form, a Facebook Lead Ads forwarder or another directory and reply on WhatsApp.",
    uses: [{ title: "Works with your fields", text: "Common names are recognised, and you can map the rest." }, { title: "No double entry", text: "Repeat enquiries are matched to the same contact." }, { title: "Start a chatbot", text: "Ask the next question right after the form." }],
    setup: ["Create a lead source and copy its address.", "Add it as the form's webhook.", "Submit a test entry.", "Map any field that wasn't recognised."], needs: "A form tool that can send submissions to a URL.",
    lines: [["card", "Contact form · bridal enquiry"], ["out", "Hi Isha, when is the wedding?"], ["in", "12 February"]] },
  { slug: "razorpay", name: "Razorpay", group: "payments", logo: "razorpay.svg", short: "Payment links in the chat, paid to you.",
    intro: "Create a payment link from the inbox or a chatbot. The money goes to your Razorpay account and the chat shows when it is paid.",
    uses: [{ title: "Ask in the chat", text: "Send a link for an order, deposit or balance." }, { title: "Know when it is paid", text: "Status comes from a signed Razorpay event." }, { title: "Carry on by itself", text: "A chatbot can take one path when paid and another when not." }],
    setup: ["Create API keys in your Razorpay dashboard.", "Add them in payment settings. They are stored encrypted.", "Copy the webhook address and secret into Razorpay.", "Try a small payment."], needs: "An active Razorpay account.",
    lines: [["out", "Here is your link for ₹1,499"], ["card", "Payment received"], ["out", "Thank you! Your order is confirmed."]] },
  { slug: "openai", name: "OpenAI", group: "ai", logo: "/ai-providers/openai.svg", short: "Use GPT models for replies and drafts.", intro: "Bring your own OpenAI account for AI agents and copywriting, with a daily spending limit you set.",
    uses: [{ title: "Answers from your files", text: "The agent uses the documents you give it." }, { title: "Drafts to review", text: "Write templates and replies, then edit before sending." }, { title: "Cost in view", text: "Usage is recorded, and you can set a daily limit." }], setup: aiSetup("OpenAI"), needs: "An OpenAI API account with billing.",
    lines: [["in", "Do you deliver to Pune?"], ["out", "Yes, in 2 to 3 days."], ["card", "Source: Delivery policy.pdf"]] },
  { slug: "claude", name: "Claude", group: "ai", logo: "/ai-providers/claude.svg", short: "Anthropic models for agents, and a connector for Claude.", intro: "Use Claude for customer replies, or connect the Claude app to ask about your campaigns and contacts.",
    uses: [{ title: "AI agent replies", text: "Use your Anthropic key for answers and drafts." }, { title: "Ask about your work", text: "Connect the Claude app to check campaign results." }, { title: "Private by design", text: "Chats and full phone numbers are not shared with the connector." }], setup: aiSetup("Anthropic"), needs: "An Anthropic API account, or a Claude plan that allows connectors.",
    lines: [["in", "Can I bring my dog?"], ["out", "Yes, small dogs are welcome in garden rooms."], ["card", "Source: House rules.docx"]] },
  { slug: "gemini", name: "Google Gemini", group: "ai", logo: "/ai-providers/gemini.svg", short: "Gemini models with your own key.", intro: "Use Google Gemini for AI agents, drafts and voice previews.",
    uses: [{ title: "AI agent replies", text: "Choose Gemini for the topics you allow." }, { title: "Drafts", text: "Prepare campaign copy to review." }, { title: "Easy to change", text: "Switch model without rebuilding the agent." }], setup: aiSetup("Google AI"), needs: "A Google AI API key.",
    lines: [["in", "What time do you open?"], ["out", "At 9 am, every day except Monday."]] },
  { slug: "zapier", name: "Zapier", group: "automation", logo: "zapier.svg", connector: "ZAPIER", short: "Pass events to the apps you use.", intro: "Start a Zap when something happens in a chat, or start a WhatsApp workflow from a Zap.",
    uses: [{ title: "Send events out", text: "Start a Zap from a new contact or message event." }, { title: "Start a workflow", text: "Use an API key to start an active workflow for a contact." }, { title: "Safe repeats", text: "A stable event ID stops the same event running twice." }], setup: flowSetup("Zapier"), needs: "A Zapier plan with webhooks.",
    lines: [["card", "Zap started: new contact"], ["out", "Welcome! What can we help with?"]] },
  { slug: "make", name: "Make", group: "automation", logo: "make.svg", connector: "MAKE", short: "Use chat events in Make scenarios.", intro: "Send WhatsApp events to a Make scenario and build the next steps visually.",
    uses: [{ title: "Scenario triggers", text: "Start from message and contact events." }, { title: "Start a workflow", text: "Call our API from a scenario." }, { title: "Delivery log", text: "See failed deliveries and when they retry." }], setup: flowSetup("Make"), needs: "A Make account.",
    lines: [["card", "Scenario started: form submitted"], ["out", "Thanks, we have your answers"]] },
  { slug: "n8n", name: "n8n", group: "automation", logo: "n8n.svg", connector: "N8N", short: "Events for self-hosted workflows.", intro: "Send signed events to n8n, hosted by you or by n8n.",
    uses: [{ title: "Your own server", text: "Use any public HTTPS address." }, { title: "Signed events", text: "Check the signature before you act." }, { title: "Start a workflow", text: "Call our API from an n8n step." }], setup: flowSetup("n8n"), needs: "An n8n instance with a public HTTPS address.",
    lines: [["card", "Workflow started: message received"], ["out", "Got it. We'll reply shortly."]] },
  { slug: "webhooks", name: "Webhooks and API", group: "automation", connector: "CUSTOM_WEBHOOK", short: "Build your own connection.", intro: "Send messages with scoped API keys and receive signed events at your own address.",
    uses: [{ title: "Scoped keys", text: "Give each system only what it needs, or make a key read-only." }, { title: "Signed events", text: "Each delivery is signed with your secret." }, { title: "Retries", text: "Failed deliveries are tried again and logged." }],
    setup: ["Create an API key and choose its permissions.", "Add a webhook address and pick events.", "Verify the signature in your code.", "Send a test event."], needs: "A developer and a public HTTPS address.",
    lines: [["card", "API request accepted"], ["out", "Your invoice is ready"], ["card", "Event delivered: message status"]] },
];

export const integrationBySlug = (slug: string) => INTEGRATION_PAGES.find((item) => item.slug === slug);
export const integrationLogo = (item: IntegrationPage) => item.logo && (item.logo.startsWith("/") ? item.logo : `/integrations/${item.logo}`);
