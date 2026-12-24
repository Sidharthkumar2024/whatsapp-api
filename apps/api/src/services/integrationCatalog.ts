import type { IntegrationProvider } from "@nexaflow/db";

export type ConnectorAuth = "apikey" | "oauth" | "webhook";
export type ConnectorCategory =
  | "ecommerce"
  | "productivity"
  | "automation"
  | "payments"
  | "crm"
  | "custom";

export interface Connector {
  provider: IntegrationProvider;
  name: string;
  category: ConnectorCategory;
  authType: ConnectorAuth;
  description: string;
  supportedDirections: Array<"IMPORT" | "EXPORT">;
  codeComplete: boolean;
}

/** Static catalog of available integrations (pure). */
export const CONNECTOR_CATALOG: Connector[] = [
  { provider: "SHOPIFY", name: "Shopify", category: "ecommerce", authType: "oauth", description: "Orders, payments and customers come in as they happen.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: "WOOCOMMERCE", name: "WooCommerce", category: "ecommerce", authType: "oauth", description: "Approve access in your store and order updates are set up for you.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: "SHIPROCKET", name: "Shiprocket", category: "ecommerce", authType: "webhook", description: "Get shipment tracking updates from Shiprocket.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: "GOOGLE_SHEETS", name: "Google Sheets", category: "productivity", authType: "oauth", description: "Keep contacts in step between a sheet and Nexadly.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "GOOGLE_CALENDAR", name: "Google Calendar", category: "productivity", authType: "oauth", description: "Bookings appear in your calendar, and changes there come back.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "CALENDLY", name: "Calendly", category: "productivity", authType: "oauth", description: "Start a chatbot when someone books or cancels in Calendly.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: "SLACK", name: "Slack", category: "automation", authType: "oauth", description: "Post new leads, bookings and other events to a Slack channel.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "ZAPIER", name: "Zapier", category: "automation", authType: "webhook", description: "Start Zaps from chat, lead and booking events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "MAKE", name: "Make", category: "automation", authType: "webhook", description: "Start Make scenarios from chat, lead and booking events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "N8N", name: "n8n", category: "automation", authType: "webhook", description: "Start n8n workflows from chat, lead and booking events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "PABBLY", name: "Pabbly Connect", category: "automation", authType: "webhook", description: "Start Pabbly workflows from chat, lead and booking events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "INTEGRATELY", name: "Integrately", category: "automation", authType: "webhook", description: "Start one-click automations from chat events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "VIASOCKET", name: "viaSocket", category: "automation", authType: "webhook", description: "Start viaSocket flows from chat events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "ZOHO_FLOW", name: "Zoho Flow", category: "automation", authType: "webhook", description: "Start Zoho Flow automations from chat events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "HUBSPOT", name: "HubSpot", category: "crm", authType: "oauth", description: "Two-way contact sync, kept up to date by itself.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "ZOHO_CRM", name: "Zoho CRM", category: "crm", authType: "oauth", description: "Two-way contact sync, kept up to date by itself.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "PIPEDRIVE", name: "Pipedrive", category: "crm", authType: "oauth", description: "Two-way sync between chat contacts and Pipedrive people.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "SALESFORCE", name: "Salesforce", category: "crm", authType: "oauth", description: "Two-way sync between chat contacts and Salesforce contacts.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "CUSTOM_WEBHOOK", name: "Custom Webhook", category: "custom", authType: "webhook", description: "Send events to any HTTPS endpoint.", supportedDirections: ["EXPORT"], codeComplete: true },
];

export function getConnectorCatalog(): Connector[] {
  return CONNECTOR_CATALOG;
}

export function getConnector(provider: IntegrationProvider): Connector | undefined {
  return CONNECTOR_CATALOG.find((c) => c.provider === provider);
}

