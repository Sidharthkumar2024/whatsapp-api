import { isMetaPublicConnectPaused } from "../lib/metaPublicAvailability";

/** Everything a paid plan opens (ADR-157). `needs` names what the business
 * must connect first, so the list never promises more than the product does.
 * Checked against docs/FEATURE_LIST_2026-12-24.md; planned tools stay out. */
export type PlanFeature = { name: string; needs?: string };
export type PlanFeatureGroup = { title: string; items: readonly PlanFeature[] };

export function planFeatureGroups(): PlanFeatureGroup[] {
  const social = !isMetaPublicConnectPaused("social");
  const ads = !isMetaPublicConnectPaused("ads");
  return [
    { title: "Inbox and team", items: [
      { name: "Shared WhatsApp inbox" },
      ...(social ? [{ name: "Instagram and Messenger chats", needs: "Meta account" }] : []),
      { name: "Website live chat" },
      { name: "Teams, labels, notes and saved replies" },
      { name: "Business hours, auto replies and late-reply alerts" },
      { name: "Roles and permissions" },
      { name: "WhatsApp calling (beta)", needs: "Eligible Meta number" },
      { name: "Team performance" },
    ] },
    { title: "Campaigns", items: [
      { name: "Broadcasts: send now, schedule or repeat" },
      { name: "Templates and a template library", needs: "Meta approval" },
      { name: "Automatic retry for undelivered marketing messages" },
      { name: "Drip sequences" },
      { name: "Automatic reminders" },
      { name: "Segments and contact groups" },
      { name: "Email campaigns", needs: "Email sender" },
      { name: "SMS campaigns", needs: "SMS provider" },
      ...(ads ? [{ name: "Click-to-WhatsApp ads", needs: "Meta ads account" }] : []),
      { name: "Campaign reports" },
    ] },
    { title: "Chatbots and forms", items: [
      { name: "Chatbot builder with 28 triggers" },
      { name: "Reply buttons and list menus" },
      { name: "Payment step inside a chatbot", needs: "Payment gateway" },
      { name: "WhatsApp forms", needs: "Meta approval" },
      { name: "Keyword replies" },
      ...(social ? [{ name: "Comment to message", needs: "Meta account" }] : []),
      { name: "QR codes that open a chat" },
    ] },
    { title: "AI", items: [
      { name: "Vani, your voice and text assistant" },
      { name: "AI agents that answer from your documents", needs: "AI key" },
      { name: "AI receptionist", needs: "AI key" },
      { name: "Message, template and image drafts", needs: "AI key" },
      { name: "Reply suggestions, mood and lead score", needs: "AI key" },
      { name: "Chatbot translation", needs: "AI key" },
      { name: "Claude and ChatGPT connector" },
    ] },
    { title: "Sales and orders", items: [
      { name: "Contacts, import and import history" },
      { name: "CRM: companies, deals and follow-ups" },
      { name: "Quotations the customer accepts online" },
      { name: "Tasks given to the right team automatically" },
      { name: "Leads from portals and website forms", needs: "Portal account" },
      { name: "Product catalog and orders", needs: "Your store" },
      { name: "Payment links in the chat", needs: "Payment gateway" },
      { name: "Appointment booking and staff calendars" },
      { name: "Customer feedback scores (NPS)" },
    ] },
    { title: "Connect and control", items: [
      { name: "Shopify, WooCommerce and Shiprocket" },
      { name: "HubSpot, Zoho CRM, Pipedrive and Salesforce" },
      { name: "Google Sheets, Google Calendar, Calendly and Slack" },
      { name: "Zapier, Make, n8n, Pabbly and more" },
      { name: "Developer API and signed webhooks" },
      { name: "Compliance checks before sending" },
      { name: "Audit log and two-step sign-in" },
      { name: "Android app" },
    ] },
  ];
}
