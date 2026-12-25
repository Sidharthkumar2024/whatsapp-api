import Image from "next/image";
import { Building2, FileInput, Plug, Webhook, type LucideIcon } from "lucide-react";

// The company's own icon, always on a white tile so dark marks stay readable
// in dark mode (inline, because the dark theme repaints bg-white). A name without a file gets a neutral icon, never a made-up logo.
const FILES: Record<string, string> = {
  SHOPIFY: "shopify.svg", WOOCOMMERCE: "woocommerce.png", SHIPROCKET: "shiprocket.png",
  GOOGLE_SHEETS: "google-sheets.svg", GOOGLE_CALENDAR: "google-calendar.svg", CALENDLY: "calendly.svg", SLACK: "slack.png",
  ZAPIER: "zapier-mark.svg", MAKE: "make.svg", N8N: "n8n.svg", PABBLY: "pabbly.svg", INTEGRATELY: "integrately.png", VIASOCKET: "viasocket.png", ZOHO_FLOW: "zoho-flow.svg",
  HUBSPOT: "hubspot-mark.svg", ZOHO_CRM: "zoho-crm.svg", PIPEDRIVE: "pipedrive.png", SALESFORCE: "salesforce.png",
  GOOGLE_ADS: "google-ads.png", RAZORPAY: "razorpay.svg", CASHFREE: "cashfree.png", PHONEPE: "phonepe.png", PAYU: "payu.png", STRIPE: "stripe.svg",
  MAGICBRICKS: "magicbricks.png", HOUSING: "housing.png", JUSTDIAL: "justdial.png", INDIAMART: "indiamart.png", SULEKHA: "sulekha.png", COMMONFLOOR: "commonfloor.png", FACEBOOK_LEADS: "facebook.svg",
};
const ICONS: Record<string, LucideIcon> = { CUSTOM_WEBHOOK: Webhook, "99ACRES": Building2, WEBSITE_FORM: FileInput };

export function IntegrationLogo({ name, small = false }: { name: string; small?: boolean }) {
  const file = FILES[name];
  const Icon = ICONS[name] ?? Plug;
  const size = small ? 18 : 26;
  return <span data-integration-logo={name} aria-hidden="true" className={`grid shrink-0 place-items-center border border-[var(--nx-border)] ${small ? "size-7 rounded-lg" : "size-11 rounded-xl"}`} style={{ backgroundColor: "#fff", color: "#15803d" }}>
    {file ? <Image unoptimized src={`/integrations/${file}`} width={size} height={size} alt="" className="object-contain" style={{ width: size, height: size }} /> : <Icon size={size - 6} />}
  </span>;
}
