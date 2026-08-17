// WhatsApp provider abstraction (T-005, ADR-007).
//
// Every BSP — Meta Cloud, Gupshup, 360dialog, Twilio, Haptik — speaks a
// different API shape for the same logical operations. This interface
// pins the contract so the rest of the codebase (campaign worker,
// appointment worker, conversation reply, flow MESSAGE node, etc.) never
// has to know which provider is in use.
//
// The factory in `./index.ts` is the only place that picks a provider;
// no call site outside that file imports a provider module directly.

export interface SendTextArgs {
  /** Sender's WABA phone number id (Meta) or equivalent route id. */
  phoneNumberId: string;
  /** Provider-issued access token (already decrypted at the call site). */
  accessToken: string;
  /** Recipient phone (E.164, no leading "+"). */
  to: string;
  /** Plain text body, ≤ 4096 chars per WhatsApp limits. */
  body: string;
  /** When set, marks this send as a reply quoting that provider message id. */
  contextMessageId?: string;
}

export interface SendTemplateArgs {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  templateName: string;
  languageCode?: string;
  bodyParams?: string[];
}

/** image | video | document — the link-based media kinds the flow builder
 *  can send. (Audio/sticker are intentionally out of scope here.) */
export type WhatsAppMediaKind = "image" | "video" | "document";

export interface SendMediaArgs {
  phoneNumberId: string;
  accessToken: string;
  /** Recipient phone (E.164, no leading "+"). */
  to: string;
  mediaType: WhatsAppMediaKind;
  /** Public HTTPS URL of the media (link-based send, not an uploaded id). */
  link: string;
  /** Optional caption — image / video / document all accept one. */
  caption?: string;
  /** Optional filename — document only; ignored for image/video. */
  filename?: string;
  /** When set, marks this send as a reply quoting that provider message id. */
  contextMessageId?: string;
}

export interface InteractiveButton {
  /** Stable id echoed back on the reply webhook (≤ 256 chars). */
  id: string;
  /** Button label shown to the user (≤ 20 chars). */
  title: string;
}

export interface InteractiveRow {
  /** Stable id echoed back on the reply webhook (≤ 200 chars). */
  id: string;
  /** Row title (≤ 24 chars). */
  title: string;
  /** Optional row description (≤ 72 chars). */
  description?: string;
}

export interface SendButtonsArgs {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  /** Body text shown above the buttons. */
  body: string;
  /** 1–3 reply buttons. */
  buttons: InteractiveButton[];
  header?: string;
  footer?: string;
}

export interface SendListArgs {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  body: string;
  /** Label on the button that opens the list (≤ 20 chars). */
  buttonLabel: string;
  /** 1–10 selectable rows (single section). */
  rows: InteractiveRow[];
  header?: string;
  footer?: string;
  /** Optional section heading. */
  sectionTitle?: string;
}

export interface SendCtaUrlArgs {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  body: string;
  /** Visible label on the URL button (≤ 20 chars). */
  displayText: string;
  /** Destination URL opened when the button is tapped. */
  url: string;
  header?: string;
  footer?: string;
}

export interface SendCatalogArgs {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  body: string;
  /** Retailer id of the product used as the catalog thumbnail (required by
   *  Meta's catalog_message). */
  thumbnailProductId: string;
  footer?: string;
}

export interface OrderItem {
  name: string;
  /** Unit price in MAJOR units (e.g. rupees); converted to minor (offset 100). */
  amount: number;
  quantity: number;
  retailerId?: string;
}

/** Multi-Product Message — an interactive list of catalog products the
 *  customer can browse and add to cart, grouped into sections. */
export interface MpmSection {
  title: string;
  /** Catalog retailer ids of the products in this section. */
  productRetailerIds: string[];
}

export interface SendMpmArgs {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  headerText: string;
  body: string;
  footer?: string;
  /** The Meta catalog these products live in. */
  catalogId: string;
  sections: MpmSection[];
}

export interface SendOrderDetailsArgs {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  body: string;
  footer?: string;
  /** Merchant order reference echoed back on the payment webhook. */
  referenceId: string;
  /** ISO currency, e.g. "INR". */
  currency: string;
  /** Named payment configuration set up in WhatsApp Business Manager. */
  paymentConfiguration: string;
  /** Defaults to "upi" (India WhatsApp Pay). */
  paymentType?: string;
  items: OrderItem[];
}

export interface SendFlowArgs {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  /** Body text shown above the CTA button that opens the form. */
  body: string;
  /** Meta flow id — `WhatsAppForm.metaFlowId` (form must be published). */
  flowId: string;
  /** Opaque token echoed back in the nfm_reply submission for correlation. */
  flowToken: string;
  /** Label on the button that opens the form (≤ 20 chars). */
  ctaLabel: string;
  /** First screen id. Our generator always emits "FORM". */
  screenId?: string;
  header?: string;
  footer?: string;
  /** "published" (default) or "draft" for testing an unpublished flow. */
  mode?: "published" | "draft";
}

/**
 * Stable, provider-agnostic shape returned by every send. Today only the
 * provider's own message id matters; quoted shape leaves room for future
 * fields (e.g. status hints) without changing call sites.
 */
export interface SendResult {
  /** The id we use as `Message.metaMessageId` — kept named for back-compat. */
  providerMessageId: string;
}

/** Future surface area (template management, profile sync, ratings).
 *  Documented here so provider authors implement a consistent shape; not
 *  required for the Meta-only baseline since those flows still live in
 *  `whatsappConfig.service.ts`. */
export interface ProviderCapabilities {
  /** Friendly key for routing decisions + audit logs. */
  readonly key: "meta" | "gupshup" | "360dialog" | "twilio" | "haptik";
  /** True when the provider supports media uploads natively. */
  readonly supportsMedia: boolean;
}

/**
 * Per-call context the factory passes to an adapter. Today it only
 * carries the decrypted `ProviderRoute.config` blob; future fields
 * (e.g. tenant brand, audit metadata) extend the same object so the
 * interface stays stable.
 */
export interface SendContext {
  /** Decrypted, JSON-parsed `ProviderRoute.config`. NULL when the
   *  caller is using env-only configuration (the Meta adapter never
   *  needs this; Gupshup / 360dialog / Twilio prefer it). */
  config?: Record<string, unknown> | null;
}

export interface SendLocationArgs {
  phoneNumberId: string;
  accessToken: string;
  /** Recipient phone (E.164, no leading "+"). */
  to: string;
  latitude: number;
  longitude: number;
  /** Optional place name shown on the pin. */
  name?: string;
  /** Optional street address shown under the name. */
  address?: string;
}

export interface SendReactionArgs {
  phoneNumberId: string;
  accessToken: string;
  /** Recipient phone (E.164, no leading "+"). */
  to: string;
  /** The provider message id being reacted to (Meta `context.message_id`). */
  messageId: string;
  /** The reaction emoji; empty string removes a prior reaction. */
  emoji: string;
}

export interface WhatsAppProvider extends ProviderCapabilities {
  sendText(args: SendTextArgs, ctx?: SendContext): Promise<SendResult>;
  sendTemplate(args: SendTemplateArgs, ctx?: SendContext): Promise<SendResult>;
  sendMedia(args: SendMediaArgs, ctx?: SendContext): Promise<SendResult>;
  sendButtons(args: SendButtonsArgs, ctx?: SendContext): Promise<SendResult>;
  sendList(args: SendListArgs, ctx?: SendContext): Promise<SendResult>;
  sendCtaUrl(args: SendCtaUrlArgs, ctx?: SendContext): Promise<SendResult>;
  sendCatalog(args: SendCatalogArgs, ctx?: SendContext): Promise<SendResult>;
  sendMpm(args: SendMpmArgs, ctx?: SendContext): Promise<SendResult>;
  sendOrderDetails(args: SendOrderDetailsArgs, ctx?: SendContext): Promise<SendResult>;
  sendFlow(args: SendFlowArgs, ctx?: SendContext): Promise<SendResult>;
  /** Optional: send a location pin. Providers that don't implement it are
   *  handled gracefully by the caller (sendWhatsAppLocation). */
  sendLocation?(args: SendLocationArgs, ctx?: SendContext): Promise<SendResult>;
  /** Optional: react to a message with an emoji. */
  sendReaction?(args: SendReactionArgs, ctx?: SendContext): Promise<SendResult>;
}
