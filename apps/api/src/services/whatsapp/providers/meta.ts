import { metaAddressee } from "../../../lib/whatsappUserId";
import { templateComponents } from "./templateComponents";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../../../lib/metaGraph";
import { hasGifTemplateHeader, isNativeGifSender } from "../metaMarketingMessages";
import type {
  SendButtonsArgs,
  SendCatalogArgs,
  SendProductArgs,
  SendMpmArgs,
  SendContext,
  SendCtaUrlArgs,
  SendFlowArgs,
  SendListArgs,
  SendMediaArgs,
  SendLocationArgs,
  SendReactionArgs,
  SendStickerArgs,
  SendContactsArgs,
  SendLocationRequestArgs,
  SendOrderDetailsArgs,
  SendResult,
  SendTemplateArgs,
  SendTextArgs,
  WhatsAppProvider,
} from "../types";

// Meta adapter doesn't consume ctx.config — credentials still live on the
// Tenant row (wabaAccessToken etc.). The arg is accepted for interface
// uniformity with the other BSP adapters.

// Meta Cloud API adapter — verbatim port of the previous
// services/whatsapp.service.ts behavior, behind the WhatsAppProvider
// interface. No changes to the wire format; this is a pure refactor so
// existing tenants and recorded `Message.metaMessageId`s stay valid.

interface MetaSendResponse {
  messages?: Array<{ id: string }>;
  error?: { message: string; code: number; type?: string };
}

async function postToMeta(
  url: string,
  accessToken: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<MetaSendResponse> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
    ...(signal ? { signal, redirect: "error" as const } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as MetaSendResponse;
  if (!res.ok) {
    // Upstream credentials are separate from the operator's portal session.
    // Keep these failures non-retryable without forwarding an app-auth status.
    if (
      res.status === 401 ||
      res.status === 403 ||
      data.error?.code === 190 ||
      data.error?.code === 102
    ) {
      throw new ApiError(
        ErrorCodes.BAD_REQUEST,
        502,
        "WhatsApp connection authentication failed. Reconnect this number or update its Meta access token and permissions in WhatsApp settings, then retry.",
      );
    }
    const msg = data.error?.message ?? `Meta API error ${res.status}`;
    throw new ApiError(ErrorCodes.BAD_REQUEST, res.status, msg);
  }
  return data;
}

function unwrapMessageId(res: MetaSendResponse): string {
  const id = res.messages?.[0]?.id;
  if (!id) {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      502,
      "No message id returned",
    );
  }
  return id;
}

export const metaProvider: WhatsAppProvider = {
  key: "meta",
  supportsMedia: true,

  async sendText(args: SendTextArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const body: Record<string, unknown> = {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
      type: "text",
      text: { body: args.body, preview_url: args.previewUrl === true },
    };
    if (args.contextMessageId) body.context = { message_id: args.contextMessageId };
    const res = await postToMeta(url, args.accessToken, body);
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendTemplate(
    args: SendTemplateArgs,
    ctx?: SendContext,
  ): Promise<SendResult> {
    const nativeGif = hasGifTemplateHeader(args.extraComponents);
    if (nativeGif && !isNativeGifSender(args.marketingMessages, args)) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "GIF templates require a WhatsApp number enrolled in Meta Marketing Messages.");
    }
    const endpoint = nativeGif ? "marketing_messages" : "messages";
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/${endpoint}`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...(nativeGif ? { recipient_type: "individual", product_policy: "STRICT" } : {}),
      ...metaAddressee(args.to),
      type: "template",
      ...(args.bizOpaqueCallbackData ? { biz_opaque_callback_data: args.bizOpaqueCallbackData } : {}),
      template: {
        name: args.templateName,
        language: { code: args.languageCode ?? "en_US" },
        ...templateComponents(args),
      },
    }, ctx?.signal);
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendMedia(args: SendMediaArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const media: Record<string, unknown> = { link: args.link };
    // Meta accepts a caption on image/video/document — but NOT on audio.
    if (args.caption && args.mediaType !== "audio") media.caption = args.caption;
    if (args.mediaType === "document" && args.filename) {
      media.filename = args.filename;
    }
    const body: Record<string, unknown> = {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
      type: args.mediaType,
      [args.mediaType]: media,
    };
    if (args.contextMessageId) body.context = { message_id: args.contextMessageId };
    const res = await postToMeta(url, args.accessToken, body);
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendLocation(args: SendLocationArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const location: Record<string, unknown> = {
      latitude: args.latitude,
      longitude: args.longitude,
    };
    if (args.name) location.name = args.name;
    if (args.address) location.address = args.address;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
      type: "location",
      location,
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendSticker(args: SendStickerArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
      type: "sticker",
      sticker: { link: args.link },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendContacts(args: SendContactsArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const contacts = args.contacts.map((c) => {
      const [first, ...rest] = c.name.trim().split(/\s+/);
      const card: Record<string, unknown> = {
        name: { formatted_name: c.name.trim(), first_name: first, ...(rest.length ? { last_name: rest.join(" ") } : {}) },
        phones: [{ phone: c.phone, type: "CELL", wa_id: c.phone.replace(/\D/g, "") }],
      };
      if (c.email) card.emails = [{ email: c.email, type: "WORK" }];
      if (c.organization) card.org = { company: c.organization };
      return card;
    });
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
      type: "contacts",
      contacts,
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendLocationRequest(args: SendLocationRequestArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...metaAddressee(args.to),
      type: "interactive",
      interactive: {
        type: "location_request_message",
        body: { text: args.body },
        action: { name: "send_location" },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendPhoneRequest(args: SendLocationRequestArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...metaAddressee(args.to),
      type: "interactive",
      interactive: { type: "request_contact_info", body: { text: args.body }, action: { name: "request_contact_info" } },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendCallPermissionRequest(args: SendLocationRequestArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...metaAddressee(args.to),
      type: "interactive",
      interactive: { type: "call_permission_request", body: { text: args.body }, action: { name: "call_permission_request" } },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendReaction(args: SendReactionArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
      type: "reaction",
      reaction: { message_id: args.messageId, emoji: args.emoji },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendButtons(args: SendButtonsArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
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

  async sendList(args: SendListArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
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
              title: args.sectionTitle ?? "Options",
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

  async sendCtaUrl(args: SendCtaUrlArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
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

  async sendCatalog(args: SendCatalogArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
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

  async sendProduct(args: SendProductArgs, _ctx?: SendContext): Promise<SendResult> {
    const res = await postToMeta(`${META_GRAPH_BASE}/${args.phoneNumberId}/messages`, args.accessToken, {
      messaging_product: "whatsapp", ...metaAddressee(args.to), type: "interactive",
      interactive: { type: "product", body: { text: args.body }, ...(args.footer ? { footer: { text: args.footer } } : {}), action: { catalog_id: args.catalogId, product_retailer_id: args.productRetailerId } },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendMpm(args: SendMpmArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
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
            product_items: s.productRetailerIds.map((id) => ({
              product_retailer_id: id,
            })),
          })),
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  async sendOrderDetails(
    args: SendOrderDetailsArgs,
    _ctx?: SendContext,
  ): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const OFFSET = 100; // WhatsApp money is integer minor units with this offset
    const items = args.items.map((it, i) => ({
      retailer_id: it.retailerId || `item_${i + 1}`,
      name: it.name,
      amount: { value: Math.round(it.amount * OFFSET), offset: OFFSET },
      quantity: it.quantity,
    }));
    const totalValue = items.reduce(
      (sum, it) => sum + it.amount.value * it.quantity,
      0,
    );
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      ...metaAddressee(args.to),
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
            total_amount: { value: totalValue, offset: OFFSET },
            order: {
              status: "pending",
              items,
              subtotal: { value: totalValue, offset: OFFSET },
            },
          },
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },

  // WhatsApp Flows — send a published Flow (WhatsApp Form) as an interactive
  // "flow" message. The user taps `flow_cta` to open the form; on submit, the
  // answers arrive as an inbound `interactive.nfm_reply` carrying `flow_token`.
  async sendFlow(args: SendFlowArgs, _ctx?: SendContext): Promise<SendResult> {
    const url = `${META_GRAPH_BASE}/${args.phoneNumberId}/messages`;
    const res = await postToMeta(url, args.accessToken, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...metaAddressee(args.to),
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
            flow_action_payload: { screen: args.screenId ?? "FORM" },
            ...(args.mode === "draft" ? { mode: "draft" } : {}),
          },
        },
      },
    });
    return { providerMessageId: unwrapMessageId(res) };
  },
};
