/** Plain names for where a contact or lead came from. */
export const LEAD_SOURCE_LABELS: Record<string, string> = {
  WEBSITE: "Website",
  META_ADS: "Meta Ads",
  INSTAGRAM_ADS: "Instagram Ads",
  WEBSITE_FORM: "Website Form",
  LEAD_PORTAL: "Lead source",
  WEBSITE_CHATBOT: "Website Chatbot",
  AI_CALLING: "AI Calling",
  EMAIL_MARKETING: "Email Marketing",
  SMS_MARKETING: "SMS Marketing",
  WHATSAPP: "WhatsApp",
  CTWA: "Click-to-WhatsApp Ad",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook Messenger",
  WEBCHAT: "Website Chat",
  TELEGRAM: "Telegram",
  MANUAL: "Manual",
  IMPORT: "Import",
  API: "API",
};

/** Codes saved by an integration, such as REPEAT_BUYER, read as "Repeat buyer". */
export function leadSourceLabel(source: string): string {
  const known = LEAD_SOURCE_LABELS[source.toUpperCase()];
  if (known) return known;
  if (!/^[A-Z0-9_]+$/.test(source)) return source;
  const words = source.toLowerCase().replaceAll("_", " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : source;
}
