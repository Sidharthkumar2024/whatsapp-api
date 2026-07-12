import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type {
  SendButtonsArgs,
  SendCatalogArgs,
  SendMpmArgs,
  SendContext,
  SendCtaUrlArgs,
  SendFlowArgs,
  SendListArgs,
  SendMediaArgs,
  SendOrderDetailsArgs,
  SendResult,
  SendTemplateArgs,
  SendTextArgs,
  WhatsAppProvider,
} from "../types";

// 360dialog BSP adapter — Tier 4.
//
// 360dialog's WhatsApp Business API (v2) is a direct pass-through proxy in
// front of Meta's own Cloud API: it accepts the SAME JSON envelope Meta
// does (`messaging_product: "whatsapp"`, `type` discriminator, identical
// `interactive`/`template`/`text` shapes), just via 360dialog's own base
// URL and a per-channel API key instead of a Bearer token. Because of that
// compatibility, this adapter implements the full interface (all 10
// methods) rather than stub-throwing the interactive ones the way the
// Gupshup adapter does — the wire format is the same one already proven
// out in providers/meta.ts.
//
// Differences from Meta:
//   - Endpoint: https://waba-v2.360dialog.io/messages (no phoneNumberId
//     path segment — a 360dialog API key is already scoped to one WABA
//     channel, so `args.phoneNumberId` is accepted for interface
//     uniformity but ignored).
//   - Auth: `D360-API-KEY: <api_key>` header (not Bearer).
//
// Credentials are resolved in the same order as Gupshup/T-005d:
//   1. ctx.config (decrypted `ProviderRoute.config`, per-tenant)
//   2. DIALOG_360_API_KEY env (bootstrap / dev path)

const DIALOG_360_API_BASE =
  process.env.DIALOG_360_API_BASE_URL ?? "https://waba-v2.360dialog.io";

interface Dialog360Creds {
  apiKey: string;
}

function readCredsFromContext(ctx?: SendContext): Dialog360Creds | null {
  const cfg = ctx?.config;
  if (!cfg) return null;
  const apiKey =
    typeof cfg.apiKey === "string" && cfg.apiKey.trim() ? cfg.apiKey : null;
  if (!apiKey) return null;
  return { apiKey };
}

function readCreds(ctx?: SendContext): Dialog360Creds {
  const fromCtx = readCredsFromContext(ctx);
  if (fromCtx) return fromCtx;

  const apiKey = process.env.DIALOG_360_API_KEY;
  if (!apiKey) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "360dialog adapter is not configured. Set ProviderRoute.config with {apiKey} for the tenant, or DIALOG_360_API_KEY env var.",
    );
  }
  return { apiKey };
}

interface Dialog360SendResponse {
  messages?: Array<{ id: string }>;
  error?: { message?: string; code?: number; error_data?: { details?: string } };
}

async function postToDialog360(
  apiKey: string,
  body: Record<string, unknown>,
): Promise<Dialog360SendResponse> {
  const res = await fetch(`${DIALOG_360_API_BASE}/messages`, {
    method: "POST",
    headers: {
      "D360-API-KEY": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Dialog360SendResponse;
  if (!res.ok || data.error) {
    const msg =
      data.error?.error_data?.details ?? data.error?.message ?? `360dialog API error ${res.status}`;
    throw new ApiError(ErrorCodes.BAD_REQUEST, res.status || 502, msg);
  }
  return data;
}

function unwrapMessageId(res: Dialog360SendResponse): string {
  const id = res.messages?.[0]?.id;
  if (!id) {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      502,
      "360dialog returned success without a message id.",
    );
  }
  return id;
}

function moneyMinorUnits(amountMajor: number): number {
  return Math.round(amountMajor * 100);
}

export const dialog360Provider: WhatsAppProvider = {
  key: "360dialog",
  supportsMedia: true,

  async sendText(args: SendTextArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "text",
      text: { body: args.body },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendTemplate(args: SendTemplateArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "template",
      template: {
        name: args.templateName,
        language: { code: args.languageCode ?? "en_US" },
        ...(args.bodyParams && args.bodyParams.length > 0
          ? {
              components: [
                {
                  type: "body",
                  parameters: args.bodyParams.map((text) => ({ type: "text", text })),
                },
              ],
            }
          : {}),
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendMedia(args: SendMediaArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const mediaObject: Record<string, unknown> = { link: args.link };
    if (args.caption) mediaObject.caption = args.caption;
    if (args.mediaType === "document" && args.filename) mediaObject.filename = args.filename;
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: args.mediaType,
      [args.mediaType]: mediaObject,
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendButtons(args: SendButtonsArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "interactive",
      interactive: {
        type: "button",
        ...(args.header ? { header: { type: "text", text: args.header } } : {}),
        body: { text: args.body },
        ...(args.footer ? { footer: { text: args.footer } } : {}),
        action: {
          buttons: args.buttons.map((b) => ({
            type: "reply",
            reply: { id: b.id, title: b.title },
          })),
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendList(args: SendListArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "interactive",
      interactive: {
        type: "list",
        ...(args.header ? { header: { type: "text", text: args.header } } : {}),
        body: { text: args.body },
        ...(args.footer ? { footer: { text: args.footer } } : {}),
        action: {
          button: args.buttonLabel,
          sections: [
            {
              ...(args.sectionTitle ? { title: args.sectionTitle } : {}),
              rows: args.rows.map((r) => ({
                id: r.id,
                title: r.title,
                ...(r.description ? { description: r.description } : {}),
              })),
            },
          ],
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendCtaUrl(args: SendCtaUrlArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "interactive",
      interactive: {
        type: "cta_url",
        ...(args.header ? { header: { type: "text", text: args.header } } : {}),
        body: { text: args.body },
        ...(args.footer ? { footer: { text: args.footer } } : {}),
        action: {
          name: "cta_url",
          parameters: { display_text: args.displayText, url: args.url },
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendCatalog(args: SendCatalogArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "interactive",
      interactive: {
        type: "catalog_message",
        body: { text: args.body },
        ...(args.footer ? { footer: { text: args.footer } } : {}),
        action: {
          name: "catalog_message",
          parameters: { thumbnail_product_retailer_id: args.thumbnailProductId },
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendMpm(args: SendMpmArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "interactive",
      interactive: {
        type: "product_list",
        header: { type: "text", text: args.headerText },
        body: { text: args.body },
        ...(args.footer ? { footer: { text: args.footer } } : {}),
        action: {
          catalog_id: args.catalogId,
          sections: args.sections.map((s) => ({
            title: s.title,
            product_items: s.productRetailerIds.map((id) => ({ product_retailer_id: id })),
          })),
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendOrderDetails(args: SendOrderDetailsArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "interactive",
      interactive: {
        type: "order_details",
        body: { text: args.body },
        ...(args.footer ? { footer: { text: args.footer } } : {}),
        action: {
          name: "review_and_pay",
          parameters: {
            reference_id: args.referenceId,
            type: "digital-goods",
            payment_type: args.paymentType ?? "upi",
            payment_configuration: args.paymentConfiguration,
            currency: args.currency,
            total_amount: {
              value: moneyMinorUnits(
                args.items.reduce((sum, i) => sum + i.amount * i.quantity, 0),
              ),
              offset: 100,
            },
            order: {
              items: args.items.map((i) => ({
                name: i.name,
                amount: { value: moneyMinorUnits(i.amount), offset: 100 },
                quantity: i.quantity,
                ...(i.retailerId ? { retailer_id: i.retailerId } : {}),
              })),
            },
          },
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendFlow(args: SendFlowArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToDialog360(creds.apiKey, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "interactive",
      interactive: {
        type: "flow",
        ...(args.header ? { header: { type: "text", text: args.header } } : {}),
        body: { text: args.body },
        ...(args.footer ? { footer: { text: args.footer } } : {}),
        action: {
          name: "flow",
          parameters: {
            flow_message_version: "3",
            flow_token: args.flowToken,
            flow_id: args.flowId,
            flow_cta: args.ctaLabel,
            flow_action: "navigate",
            ...(args.mode === "draft" ? { mode: "draft" } : {}),
            flow_action_payload: { screen: args.screenId ?? "FORM" },
          },
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },
};
