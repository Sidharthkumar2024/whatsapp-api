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

// Haptik BSP adapter — Tier 4.
//
// LOWER CONFIDENCE THAN THE OTHER ADAPTERS: Haptik's outbound WhatsApp
// messaging API is far less publicly documented than Meta/Gupshup/
// Twilio/360dialog's. This adapter assumes Haptik fronts the same
// Meta-Cloud-API-compatible JSON envelope 360dialog uses (a common
// pattern among newer WhatsApp BSPs), with a bearer token and a
// tenant-specific base URL — but that shape has NOT been verified
// against Haptik's current API docs or a live sandbox. Both the base
// URL and the auth header name are deliberately left fully
// config-driven (not hardcoded) so a real integration can be pointed at
// Haptik's actual endpoint without a code change if this guess is wrong.
// Verify against Haptik's current documentation before routing
// production traffic through this adapter.
//
// Credentials are resolved in the same order as the other adapters:
//   1. ctx.config (decrypted `ProviderRoute.config`, per-tenant):
//      {apiKey, baseUrl?, authHeader?}
//   2. HAPTIK_API_KEY / HAPTIK_API_BASE_URL / HAPTIK_AUTH_HEADER env

const DEFAULT_AUTH_HEADER = "Authorization";

interface HaptikCreds {
  apiKey: string;
  baseUrl: string;
  authHeader: string;
}

function readCredsFromContext(ctx?: SendContext): HaptikCreds | null {
  const cfg = ctx?.config;
  if (!cfg) return null;
  const apiKey =
    typeof cfg.apiKey === "string" && cfg.apiKey.trim() ? cfg.apiKey : null;
  if (!apiKey) return null;
  const baseUrl =
    typeof cfg.baseUrl === "string" && cfg.baseUrl.trim()
      ? cfg.baseUrl
      : process.env.HAPTIK_API_BASE_URL;
  if (!baseUrl) return null;
  const authHeader =
    typeof cfg.authHeader === "string" && cfg.authHeader.trim()
      ? cfg.authHeader
      : (process.env.HAPTIK_AUTH_HEADER ?? DEFAULT_AUTH_HEADER);
  return { apiKey, baseUrl, authHeader };
}

function readCreds(ctx?: SendContext): HaptikCreds {
  const fromCtx = readCredsFromContext(ctx);
  if (fromCtx) return fromCtx;

  const apiKey = process.env.HAPTIK_API_KEY;
  const baseUrl = process.env.HAPTIK_API_BASE_URL;
  if (!apiKey || !baseUrl) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Haptik adapter is not configured. Set ProviderRoute.config with {apiKey, baseUrl} for the tenant, or HAPTIK_API_KEY / HAPTIK_API_BASE_URL env vars.",
    );
  }
  return {
    apiKey,
    baseUrl,
    authHeader: process.env.HAPTIK_AUTH_HEADER ?? DEFAULT_AUTH_HEADER,
  };
}

interface HaptikSendResponse {
  messages?: Array<{ id: string }>;
  error?: { message?: string };
}

async function postToHaptik(
  creds: HaptikCreds,
  body: Record<string, unknown>,
): Promise<HaptikSendResponse> {
  const authValue =
    creds.authHeader.toLowerCase() === "authorization" ? `Bearer ${creds.apiKey}` : creds.apiKey;
  const res = await fetch(`${creds.baseUrl.replace(/\/$/, "")}/messages`, {
    method: "POST",
    headers: {
      [creds.authHeader]: authValue,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as HaptikSendResponse;
  if (!res.ok || data.error) {
    const msg = data.error?.message ?? `Haptik API error ${res.status}`;
    throw new ApiError(ErrorCodes.BAD_REQUEST, res.status || 502, msg);
  }
  return data;
}

function unwrapMessageId(res: HaptikSendResponse): string {
  const id = res.messages?.[0]?.id;
  if (!id) {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      502,
      "Haptik returned success without a message id.",
    );
  }
  return id;
}

function stubThrow(feature: string): never {
  throw new ApiError(
    ErrorCodes.BAD_REQUEST,
    400,
    `${feature} are not verified against Haptik's API yet — route this tenant through Meta Cloud.`,
  );
}

export const haptikProvider: WhatsAppProvider = {
  key: "haptik",
  supportsMedia: true,

  async sendText(args: SendTextArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToHaptik(creds, {
      messaging_product: "whatsapp",
      to: args.to,
      type: "text",
      text: { body: args.body },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendTemplate(args: SendTemplateArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToHaptik(creds, {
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
    const res = await postToHaptik(creds, {
      messaging_product: "whatsapp",
      to: args.to,
      type: args.mediaType,
      [args.mediaType]: mediaObject,
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendButtons(_args: SendButtonsArgs, _ctx?: SendContext): Promise<SendResult> {
    stubThrow("Interactive reply buttons");
  },
  async sendList(_args: SendListArgs, _ctx?: SendContext): Promise<SendResult> {
    stubThrow("Interactive list menus");
  },
  async sendCtaUrl(_args: SendCtaUrlArgs, _ctx?: SendContext): Promise<SendResult> {
    stubThrow("Interactive CTA-URL buttons");
  },
  async sendCatalog(_args: SendCatalogArgs, _ctx?: SendContext): Promise<SendResult> {
    stubThrow("Catalog messages");
  },
  async sendMpm(_args: SendMpmArgs, _ctx?: SendContext): Promise<SendResult> {
    stubThrow("Multi-product messages");
  },
  async sendOrderDetails(_args: SendOrderDetailsArgs, _ctx?: SendContext): Promise<SendResult> {
    stubThrow("Payment (order details) messages");
  },
  async sendFlow(_args: SendFlowArgs, _ctx?: SendContext): Promise<SendResult> {
    stubThrow("WhatsApp Flow (form) messages");
  },
};
