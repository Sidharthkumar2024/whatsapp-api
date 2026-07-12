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

// Twilio BSP adapter — Tier 4.
//
// Twilio's Programmable Messaging API is NOT Cloud-API-compatible — it's
// Twilio's own REST resource (`Messages.json`), with WhatsApp addressed
// via a `whatsapp:` URI prefix on From/To.
//
//   - Endpoint: https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json
//   - Auth: HTTP Basic (AccountSid:AuthToken)
//   - Body: application/x-www-form-urlencoded
//   - Sender identity: `From: whatsapp:+<fromNumber>` — the configured
//     Twilio WhatsApp-enabled number, NOT args.phoneNumberId (accepted
//     for interface uniformity, ignored — same posture as Gupshup's
//     `source`).
//
// Templates: Twilio approves WhatsApp templates through its Content API,
// identified by a `ContentSid` (e.g. "HXxxxxxxxx..."), not a template
// name — args.templateName is passed through AS the ContentSid.
// args.bodyParams are serialized into ContentVariables as {"1": ..., "2":
// ...} per Twilio's positional-variable convention.
//
// Interactive/catalog/flow messages: Twilio's WhatsApp channel only
// supports these via pre-created Content API templates (quick-reply,
// list-picker, card), not an ad-hoc runtime payload the way Meta/360dialog
// accept — there's no reliable generic wire format to build from
// SendButtonsArgs/SendListArgs/etc. here. Stub-throws rather than
// shipping a guessed shape, same posture as the Gupshup adapter.
//
// Credentials are resolved in the same order as Gupshup/T-005d:
//   1. ctx.config (decrypted `ProviderRoute.config`, per-tenant):
//      {accountSid, authToken, fromNumber}
//   2. TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_WHATSAPP_FROM env

const TWILIO_API_BASE = process.env.TWILIO_API_BASE_URL ?? "https://api.twilio.com/2010-04-01";

interface TwilioCreds {
  accountSid: string;
  authToken: string;
  fromNumber: string;
}

function readCredsFromContext(ctx?: SendContext): TwilioCreds | null {
  const cfg = ctx?.config;
  if (!cfg) return null;
  const accountSid =
    typeof cfg.accountSid === "string" && cfg.accountSid.trim() ? cfg.accountSid : null;
  const authToken =
    typeof cfg.authToken === "string" && cfg.authToken.trim() ? cfg.authToken : null;
  const fromNumber =
    typeof cfg.fromNumber === "string" && cfg.fromNumber.trim() ? cfg.fromNumber : null;
  if (!accountSid || !authToken || !fromNumber) return null;
  return { accountSid, authToken, fromNumber };
}

function readCreds(ctx?: SendContext): TwilioCreds {
  const fromCtx = readCredsFromContext(ctx);
  if (fromCtx) return fromCtx;

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_WHATSAPP_FROM;
  if (!accountSid || !authToken || !fromNumber) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Twilio adapter is not configured. Set ProviderRoute.config with {accountSid, authToken, fromNumber} for the tenant, or TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_WHATSAPP_FROM env vars.",
    );
  }
  return { accountSid, authToken, fromNumber };
}

function whatsappAddress(e164NoPlus: string): string {
  const trimmed = e164NoPlus.trim();
  return trimmed.startsWith("+") ? `whatsapp:${trimmed}` : `whatsapp:+${trimmed}`;
}

interface TwilioSendResponse {
  sid?: string;
  code?: number;
  message?: string;
  more_info?: string;
  status?: string;
}

async function postToTwilio(
  creds: TwilioCreds,
  params: Record<string, string | string[]>,
): Promise<TwilioSendResponse> {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const v of value) body.append(key, v);
    } else {
      body.append(key, value);
    }
  }

  const basicAuth = Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString("base64");
  const res = await fetch(
    `${TWILIO_API_BASE}/Accounts/${creds.accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    },
  );
  const data = (await res.json().catch(() => ({}))) as TwilioSendResponse;
  if (!res.ok) {
    const msg = data.message ?? `Twilio API error ${res.status}`;
    throw new ApiError(ErrorCodes.BAD_REQUEST, res.status || 502, msg);
  }
  return data;
}

function unwrapMessageId(res: TwilioSendResponse): string {
  if (!res.sid) {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      502,
      "Twilio returned success without a message sid.",
    );
  }
  return res.sid;
}

function stubThrow(feature: string): never {
  throw new ApiError(
    ErrorCodes.BAD_REQUEST,
    400,
    `${feature} require a pre-created Twilio Content API template and aren't supported on the Twilio adapter yet — route this tenant through Meta Cloud.`,
  );
}

export const twilioProvider: WhatsAppProvider = {
  key: "twilio",
  supportsMedia: true,

  async sendText(args: SendTextArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToTwilio(creds, {
      From: whatsappAddress(creds.fromNumber),
      To: whatsappAddress(args.to),
      Body: args.body,
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendTemplate(args: SendTemplateArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const contentVariables: Record<string, string> = {};
    (args.bodyParams ?? []).forEach((value, i) => {
      contentVariables[String(i + 1)] = value;
    });
    const res = await postToTwilio(creds, {
      From: whatsappAddress(creds.fromNumber),
      To: whatsappAddress(args.to),
      ContentSid: args.templateName,
      ...(Object.keys(contentVariables).length > 0
        ? { ContentVariables: JSON.stringify(contentVariables) }
        : {}),
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendMedia(args: SendMediaArgs, ctx?: SendContext): Promise<SendResult> {
    const creds = readCreds(ctx);
    const res = await postToTwilio(creds, {
      From: whatsappAddress(creds.fromNumber),
      To: whatsappAddress(args.to),
      Body: args.caption ?? "",
      MediaUrl: [args.link],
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
