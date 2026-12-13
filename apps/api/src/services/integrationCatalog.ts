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
  { provider: "SHOPIFY", name: "Shopify", category: "ecommerce", authType: "oauth", description: "OAuth connection with signed order and customer event imports.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: "WOOCOMMERCE", name: "WooCommerce", category: "ecommerce", authType: "apikey", description: "Signed order and customer event imports.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: "SHIPROCKET", name: "Shiprocket", category: "ecommerce", authType: "webhook", description: "Receive signed shipment tracking updates from Shiprocket.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: "GOOGLE_SHEETS", name: "Google Sheets", category: "productivity", authType: "oauth", description: "OAuth-backed bidirectional contact sync.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "GOOGLE_CALENDAR", name: "Google Calendar", category: "productivity", authType: "oauth", description: "OAuth-backed appointment event export and linked-event refresh.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "ZAPIER", name: "Zapier", category: "automation", authType: "webhook", description: "Trigger Zaps from NexaFlow events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "MAKE", name: "Make", category: "automation", authType: "webhook", description: "Trigger Make scenarios from events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "N8N", name: "n8n", category: "automation", authType: "webhook", description: "Trigger n8n workflows from events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: "HUBSPOT", name: "HubSpot", category: "crm", authType: "oauth", description: "OAuth-backed bidirectional contact sync.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "ZOHO_CRM", name: "Zoho CRM", category: "crm", authType: "oauth", description: "OAuth-backed bidirectional contact sync with refresh.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: "CUSTOM_WEBHOOK", name: "Custom Webhook", category: "custom", authType: "webhook", description: "Send events to any HTTPS endpoint.", supportedDirections: ["EXPORT"], codeComplete: true },
];

export function getConnectorCatalog(): Connector[] {
  return CONNECTOR_CATALOG;
}

export function getConnector(provider: IntegrationProvider): Connector | undefined {
  return CONNECTOR_CATALOG.find((c) => c.provider === provider);
}

