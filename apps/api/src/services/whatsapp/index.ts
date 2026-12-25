import { whatsAppUserIdOf } from "../../lib/whatsappUserId";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { prisma, WhatsAppProviderKey, WhatsAppSendKind } from "@nexaflow/db";
import type {
  SendButtonsArgs,
  SendCatalogArgs,
  SendContext,
  SendCtaUrlArgs,
  SendFlowArgs,
  SendListArgs,
  SendLocationArgs,
  SendStickerArgs,
  SendContactsArgs,
  SendLocationRequestArgs,
  SendReactionArgs,
  SendMediaArgs,
  SendMpmArgs,
  SendOrderDetailsArgs,
  SendResult,
  SendTemplateArgs,
  SendTextArgs,
  WhatsAppProvider,
} from "./types";
import { metaProvider } from "./providers/meta";
import { gupshupProvider } from "./providers/gupshup";
import { dialog360Provider } from "./providers/dialog360";
import { twilioProvider } from "./providers/twilio";
import { haptikProvider } from "./providers/haptik";
import { decryptTokenIfNeeded } from "../../lib/tokenCrypto";
import { recordSample } from "../providerRouter.service";
import { isCircuitOpen } from "../providerCircuit.service";
import { isRetryableSendError } from "./retry";
import { resolveWhatsAppMessageBilling, type WhatsAppMessageBilling } from "./metaBilling";
import { hasGifTemplateHeader, isNativeGifSender } from "./metaMarketingMessages";
import type { TemplateDeliveryFeeSource } from "../templateDeliveryFee.service";
import { assertChannelAvailable } from "../channelAvailability.service";
import { withTemplateMedia } from "./templateMediaParts";

// Factory + back-compat thin wrappers (T-005 steps 1 + 2).
//
// Step 2 (this commit) consults the `ProviderRoute` table when a
// tenantId is in scope: the call site passes `{ tenantId, phoneNumberId? }`
// and the factory picks the matching adapter. No row → Meta fallback.
// Callers without tenant context (legacy paths, internal probes) still
// get Meta directly.
//
// The ProviderRoute table is the single source of truth for routing.
// No call site outside this module looks at provider keys.

const ADAPTERS: Partial<Record<WhatsAppProviderKey, WhatsAppProvider>> = {
  [WhatsAppProviderKey.META]: metaProvider,
  [WhatsAppProviderKey.GUPSHUP]: gupshupProvider,
  [WhatsAppProviderKey.DIALOG_360]: dialog360Provider,
  [WhatsAppProviderKey.TWILIO]: twilioProvider,
  [WhatsAppProviderKey.HAPTIK]: haptikProvider,
};

export interface ProviderSelector extends WhatsAppMessageBilling {
  tenantId?: string;
  /** WABA phone number id; lets a tenant pin different numbers to
   *  different providers (e.g. a primary BSP + a fallback). */
  phoneNumberId?: string;
}

/**
 * Wrap an adapter so its sends carry the route's decrypted config
 * without the caller having to pass it. Keeps the returned object
 * shape-compatible with WhatsAppProvider so existing call sites
 * (sendWhatsAppText / sendWhatsAppTemplate wrappers) don't change.
 */
function bindContext(
  adapter: WhatsAppProvider,
  config: SendContext["config"],
): WhatsAppProvider {
  if (!config) return adapter;
  const ctx: SendContext = { config };
  return {
    key: adapter.key,
    supportsMedia: adapter.supportsMedia,
    sendText: (args) => adapter.sendText(args, ctx),
    sendTemplate: (args) => adapter.sendTemplate(args, ctx),
    sendMedia: (args) => adapter.sendMedia(args, ctx),
    sendButtons: (args) => adapter.sendButtons(args, ctx),
    sendList: (args) => adapter.sendList(args, ctx),
    sendCtaUrl: (args) => adapter.sendCtaUrl(args, ctx),
    sendCatalog: (args) => adapter.sendCatalog(args, ctx),
    ...(adapter.sendProduct ? { sendProduct: (args: import("./types").SendProductArgs) => adapter.sendProduct!(args, ctx) } : {}),
    sendMpm: (args) => adapter.sendMpm(args, ctx),
    sendOrderDetails: (args) => adapter.sendOrderDetails(args, ctx),
    sendFlow: (args) => adapter.sendFlow(args, ctx),
  };
}

/** Decrypt + JSON-parse ProviderRoute.config. Returns null on any
 *  failure (decrypt error, malformed JSON) — the adapter then falls
 *  back to its env-based credentials path. */
function parseRouteConfig(raw: string | null | undefined): SendContext["config"] {
  if (!raw) return null;
  try {
    const decrypted = decryptTokenIfNeeded(raw);
    if (!decrypted) return null;
    const parsed = JSON.parse(decrypted) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/** Master kill-switch for health-based failover. Defaults ON, but the real
 *  gate is per-route: failover only ever happens for routes that carry a
 *  `fallbackProviderKey`, so ON is safe for tenants who never configured one. */
function failoverEnabled(): boolean {
  return (process.env.PROVIDER_FAILOVER_ENABLED ?? "true").toLowerCase() !== "false";
}

/**
 * Resolve which provider handles a send. Lookup order:
 *
 *   1. Active route matching (tenantId, phoneNumberId) exactly.
 *   2. Active route for the tenant with NULL phoneNumberId (default).
 *   3. Meta Cloud (built-in fallback).
 *
 * When a route row carries a `config` blob, it's decrypted + bound
 * into the returned provider so the adapter receives it via `ctx`
 * on every send. Decrypt / parse failures degrade silently to the
 * adapter's env-based credentials path.
 *
 * Health-based failover (provider smart-selection "Slice 2"): when the
 * resolved route has a `fallbackProviderKey` and the primary provider's
 * circuit is open (recent failure rate past threshold — see
 * providerCircuit.service.ts), the fallback adapter + its own decrypted
 * config are returned instead, until the primary recovers. This is opt-in
 * per route and fail-safe: any circuit-check error keeps the primary.
 *
 * Unknown providerKey entries (e.g. a future provider that isn't
 * implemented in this build) also fall back to Meta with a warning;
 * the operator sees the misconfiguration without losing traffic.
 */
export interface ResolvedRoute {
  /** The provider this send should be attempted on. */
  provider: WhatsAppProvider;
  /**
   * Provider to immediately re-attempt on if `provider` fails with an error
   * that proves the message was never accepted (see retry.ts). Null when no
   * fallback is configured, or when `provider` IS already the fallback —
   * a send must never be retried back onto a primary whose circuit is open.
   */
  retryTarget: WhatsAppProvider | null;
}

/**
 * Resolve the primary provider for a send plus, when configured, the target
 * for an in-send retry. One ProviderRoute lookup serves both, so adding retry
 * costs no extra query on the hot path.
 */
export async function resolveWhatsAppRoute(
  selector?: ProviderSelector & { accessToken?: string },
): Promise<ResolvedRoute> {
  const tenantId = selector?.tenantId;
  if (!tenantId) return { provider: metaProvider, retryTarget: null };

  try {
    const direct = selector?.metaBillingDirect ??
      (await resolveWhatsAppMessageBilling(tenantId, selector)).metaBillingDirect;
    if (direct) return { provider: metaProvider, retryTarget: null };

    const row =
      (selector?.phoneNumberId
        ? await prisma.providerRoute.findFirst({
            where: {
              tenantId,
              phoneNumberId: selector.phoneNumberId,
              isActive: true,
            },
          })
        : null) ??
      (await prisma.providerRoute.findFirst({
        where: { tenantId, phoneNumberId: null, isActive: true },
      }));

    if (!row) return { provider: metaProvider, retryTarget: null };

    // A usable fallback: configured, registered, and failover not killed.
    const fallbackAdapter =
      failoverEnabled() && row.fallbackProviderKey
        ? (ADAPTERS[row.fallbackProviderKey] ?? null)
        : null;
    const fallback = fallbackAdapter
      ? bindContext(fallbackAdapter, parseRouteConfig(row.fallbackConfig))
      : null;

    // Health-based failover: the primary's circuit has tripped, so the
    // fallback becomes the primary for this send. No retryTarget — the
    // circuit is open precisely because the primary is failing.
    if (fallback && (await isCircuitOpen(tenantId, row.providerKey))) {
      console.warn(
        `[whatsapp:factory] primary ${row.providerKey} circuit open for tenant ${tenantId}; failing over to ${row.fallbackProviderKey}.`,
      );
      return { provider: fallback, retryTarget: null };
    }

    const adapter = ADAPTERS[row.providerKey];
    if (!adapter) {
      console.warn(
        `[whatsapp:factory] provider ${row.providerKey} routed for tenant ${tenantId} but no adapter is registered; falling back to Meta.`,
      );
      return { provider: metaProvider, retryTarget: null };
    }
    return {
      provider: bindContext(adapter, parseRouteConfig(row.config)),
      retryTarget: fallback,
    };
  } catch (err) {
    // DB hiccup — fall back rather than fail the send.
    console.warn(
      "[whatsapp:factory] ProviderRoute lookup failed; falling back to Meta:",
      (err as Error).message,
    );
    return { provider: metaProvider, retryTarget: null };
  }
}

/** Back-compat accessor: the provider a send would be attempted on. */
export async function getWhatsAppProvider(
  selector?: ProviderSelector,
): Promise<WhatsAppProvider> {
  await assertChannelAvailable("WHATSAPP", selector?.tenantId);
  return (await resolveWhatsAppRoute(selector)).provider;
}

/** Synchronous accessor for tests / internal paths that already know they
 *  want Meta. New code should prefer the async `getWhatsAppProvider`. */
export function getDefaultProvider(): WhatsAppProvider {
  return metaProvider;
}

/**
 * Map adapter `key` (lowercase string union) to the Prisma enum used in
 * the telemetry table. Keep this exhaustive — a future adapter that
 * forgets to register here would silently log to "META" by default,
 * which would be misleading.
 */
function providerKeyToEnum(
  key: WhatsAppProvider["key"],
): WhatsAppProviderKey {
  switch (key) {
    case "meta":
      return WhatsAppProviderKey.META;
    case "gupshup":
      return WhatsAppProviderKey.GUPSHUP;
    case "360dialog":
      return WhatsAppProviderKey.DIALOG_360;
    case "twilio":
      return WhatsAppProviderKey.TWILIO;
    case "haptik":
      return WhatsAppProviderKey.HAPTIK;
  }
}

/**
 * Extract a meaningful error code from an adapter throw. Adapters wrap
 * provider HTTP responses, so we look for common shapes: a `.code` field,
 * a `.error.code` from Meta-style envelopes, or fall back to the error
 * name. Statuses come from `.status` / `.statusCode` for the same
 * adapters that surface them.
 */
function extractErrorMeta(err: unknown): {
  statusCode: number | null;
  errorCode: string | null;
} {
  if (!err || typeof err !== "object") {
    return { statusCode: null, errorCode: null };
  }
  const e = err as Record<string, unknown>;
  const status =
    typeof e.statusCode === "number"
      ? e.statusCode
      : typeof e.status === "number"
        ? e.status
        : null;
  const nested =
    e.error && typeof e.error === "object"
      ? (e.error as Record<string, unknown>)
      : null;
  const code =
    typeof e.code === "string"
      ? e.code
      : typeof e.code === "number"
        ? String(e.code)
        : nested && typeof nested.code !== "undefined"
          ? String(nested.code)
          : err instanceof Error
            ? err.name
            : null;
  return { statusCode: status, errorCode: code };
}

/**
 * Sample the send: time it, record success / failure to
 * ProviderHealthSample. Best-effort: telemetry must never disturb the
 * send result or change the thrown error.
 */
async function sampledSend<R extends SendResult>(args: {
  tenantId?: string;
  phoneNumberId?: string;
  providerKey: WhatsAppProviderKey;
  kind: WhatsAppSendKind;
  send: () => Promise<R>;
}): Promise<R> {
  const start = Date.now();
  try {
    const result = await args.send();
    if (args.tenantId) {
      void recordSample({
        tenantId: args.tenantId,
        providerKey: args.providerKey,
        phoneNumberId: args.phoneNumberId,
        kind: args.kind,
        success: true,
        latencyMs: Date.now() - start,
      });
    }
    return result;
  } catch (err) {
    if (args.tenantId) {
      const meta = extractErrorMeta(err);
      void recordSample({
        tenantId: args.tenantId,
        providerKey: args.providerKey,
        phoneNumberId: args.phoneNumberId,
        kind: args.kind,
        success: false,
        statusCode: meta.statusCode,
        errorCode: meta.errorCode,
        latencyMs: Date.now() - start,
      });
    }
    throw err;
  }
}

/**
 * Resolve the route, send, and — if the primary fails in a way that proves
 * the message was never accepted — immediately re-attempt on the configured
 * fallback provider. Every wrapper below funnels through here, so routing,
 * health telemetry and retry behave identically for all 11 message kinds.
 *
 * The retry is opt-in per route (it needs `fallbackProviderKey`) and narrow by
 * design: `isRetryableSendError` only admits failures where the provider
 * demonstrably never processed the send, because a duplicate WhatsApp message
 * is worse than a failed one. Anything else rethrows the ORIGINAL error — the
 * caller must see the real cause, not a fallback's incidental failure.
 *
 * Both attempts record their own ProviderHealthSample, so a primary that is
 * degrading still trips its circuit and stops being chosen at all.
 */
async function routedSend<R extends SendResult>(args: ProviderSelector & {
  to?: string;
  accessToken?: string;
  kind: WhatsAppSendKind;
  send: (provider: WhatsAppProvider) => Promise<R>;
}): Promise<R> {
  await assertChannelAvailable("WHATSAPP", args.tenantId);
  const { provider, retryTarget } = await resolveWhatsAppRoute(args);
  if (args.to && whatsAppUserIdOf(args.to) && provider.key !== "meta") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This customer has not shared a phone number, and your WhatsApp provider needs one. Ask them for it, or connect the number directly with Meta.");
  }

  const attempt = async (p: WhatsAppProvider) => {
    await assertChannelAvailable("WHATSAPP", args.tenantId);
    return sampledSend({
      tenantId: args.tenantId,
      phoneNumberId: args.phoneNumberId,
      providerKey: providerKeyToEnum(p.key),
      kind: args.kind,
      send: () => args.send(p),
    });
  };

  try {
    return await attempt(provider);
  } catch (err) {
    if (!retryTarget || !isRetryableSendError(err) || (args.to && whatsAppUserIdOf(args.to))) throw err;
    console.warn(
      `[whatsapp:factory] ${provider.key} send failed unsent for tenant ${args.tenantId}; retrying on ${retryTarget.key}.`,
    );
    try {
      return await attempt(retryTarget);
    } catch {
      // The fallback failed too. Surface the PRIMARY's error: it is the one
      // that describes the tenant's configured path, and swapping in the
      // fallback's error would mislead whoever debugs this.
      throw err;
    }
  }
}

/** Back-compat: forwards through the factory. Callers can now pass
 *  `tenantId` (and optionally `phoneNumberId`) to opt into routing. */
export async function sendWhatsAppText(
  args: SendTextArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendText({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        body: args.body,
        previewUrl: args.previewUrl,
        contextMessageId: args.contextMessageId,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. */
/** Limited-time offers and other Meta-format parts need Meta Cloud or 360dialog. */
function assertExtraComponentsSupported(providerKey: string, parts: Array<Record<string, unknown>>) {
  if (providerKey !== "meta" && providerKey !== "360dialog") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This WhatsApp provider can't send these template components.");
  }
  return parts;
}

/** Exact public API sends stay inside the provider abstraction, with one
 * selected Meta credential and no BSP/health-based retry/failover. */
export async function sendWhatsAppExactMetaTemplate(args: Omit<SendTemplateArgs, "bizOpaqueCallbackData"> & ProviderSelector & {
  tenantId: string; deliveryFee?: { templateId: string; source: TemplateDeliveryFeeSource }; beforeRequest: () => Promise<void>;
}): Promise<string> {
  const direct = args.metaBillingDirect ?? (await resolveWhatsAppMessageBilling(args.tenantId, args)).metaBillingDirect;
  if (!direct) {
    const route = await prisma.providerRoute.findFirst({ where: { tenantId: args.tenantId, phoneNumberId: args.phoneNumberId, isActive: true } })
      ?? await prisma.providerRoute.findFirst({ where: { tenantId: args.tenantId, phoneNumberId: null, isActive: true } });
    if (route && (route.providerKey !== WhatsAppProviderKey.META || route.fallbackProviderKey)) throw new ApiError(ErrorCodes.CONFLICT, 409, "Exact templates require a Meta route without failover.");
  }
  let callback: string | undefined;
  if (direct && args.deliveryFee) {
    const { prepareTemplateDeliveryFee } = await import("../templateDeliveryFee.service");
    callback = await prepareTemplateDeliveryFee({ tenantId: args.tenantId, phoneNumberId: args.phoneNumberId, accessToken: args.accessToken, templateId: args.deliveryFee.templateId, source: args.deliveryFee.source });
  }
  await args.beforeRequest();
  const result = await sampledSend({ tenantId: args.tenantId, phoneNumberId: args.phoneNumberId, providerKey: WhatsAppProviderKey.META, kind: WhatsAppSendKind.TEMPLATE,
    send: () => metaProvider.sendTemplate({ phoneNumberId: args.phoneNumberId, accessToken: args.accessToken, to: args.to, templateName: args.templateName, languageCode: args.languageCode, bodyParams: args.bodyParams, ...(callback ? { bizOpaqueCallbackData: callback } : {}) }, { signal: AbortSignal.timeout(15_000) }),
  });
  return result.providerMessageId;
}

export async function sendWhatsAppTemplate(
  args: Omit<SendTemplateArgs, "bizOpaqueCallbackData"> & ProviderSelector & {
    deliveryFee?: { templateId: string; source: TemplateDeliveryFeeSource };
    /** Internal conditional-send guard after route/fee preparation, before I/O. */
    beforeProviderSend?: () => Promise<void>;
  },
): Promise<string> {
  await assertChannelAvailable("WHATSAPP", args.tenantId);
  const nativeGif = hasGifTemplateHeader(args.extraComponents);
  if (nativeGif && (!isNativeGifSender(args.marketingMessages, args) || args.marketingMessages.tenantId !== args.tenantId)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "GIF templates require a WhatsApp number enrolled in Meta Marketing Messages.");
  }
  const metaBillingDirect = nativeGif || args.metaBillingDirect;
  let bizOpaqueCallbackData: string | undefined;
  if (args.tenantId && metaBillingDirect === true && args.deliveryFee) {
    const { prepareTemplateDeliveryFee } = await import("../templateDeliveryFee.service");
    bizOpaqueCallbackData = await prepareTemplateDeliveryFee({
      tenantId: args.tenantId,
      phoneNumberId: args.phoneNumberId,
      accessToken: args.accessToken,
      templateId: args.deliveryFee.templateId,
      source: args.deliveryFee.source,
    });
  }
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect,
    kind: WhatsAppSendKind.TEMPLATE,
    send: async (provider) => {
      // Other providers keep the header with their own copy of the template.
      const parts = provider.key === "meta" || provider.key === "360dialog"
        ? await withTemplateMedia(args.tenantId, args.templateName, args.languageCode ?? "en_US", args.extraComponents) : args.extraComponents;
      await args.beforeProviderSend?.();
      return provider.sendTemplate({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        templateName: args.templateName,
        languageCode: args.languageCode,
        bodyParams: args.bodyParams,
        ...(parts?.length ? { extraComponents: assertExtraComponentsSupported(provider.key, parts) } : {}),
        ...(nativeGif ? { marketingMessages: args.marketingMessages } : {}),
        ...(provider.key === "meta" && bizOpaqueCallbackData ? { bizOpaqueCallbackData } : {}),
      });
    },
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. */
export async function sendWhatsAppMedia(
  args: SendMediaArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    // WhatsAppSendKind has no MEDIA variant; media is a content message, so
    // its provider-health sample is bucketed under TEXT (avoids a migration).
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendMedia({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        mediaType: args.mediaType,
        link: args.link,
        caption: args.caption,
        filename: args.filename,
        contextMessageId: args.contextMessageId,
      }),
  });
  return result.providerMessageId;
}

/** Send a location pin. Providers without sendLocation reject with a clear error. */
export async function sendWhatsAppLocation(
  args: SendLocationArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    // No LOCATION variant in WhatsAppSendKind; it's a content message, so its
    // provider-health sample is bucketed under TEXT (see sendWhatsAppMedia).
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendLocation
        ? provider.sendLocation({
            phoneNumberId: args.phoneNumberId,
            accessToken: args.accessToken,
            to: args.to,
            latitude: args.latitude,
            longitude: args.longitude,
            name: args.name,
            address: args.address,
          })
        : Promise.reject(
            new Error("This WhatsApp provider does not support sending a location."),
          ),
  });
  return result.providerMessageId;
}

/** Send a WebP sticker. Providers without sendSticker reject with a clear error. */
export async function sendWhatsAppSticker(
  args: SendStickerArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendSticker
        ? provider.sendSticker({
            phoneNumberId: args.phoneNumberId,
            accessToken: args.accessToken,
            to: args.to,
            link: args.link,
          })
        : Promise.reject(new Error("This WhatsApp provider does not support stickers.")),
  });
  return result.providerMessageId;
}

/** Share phone contacts. Providers without sendContacts reject with a clear error. */
export async function sendWhatsAppContacts(
  args: SendContactsArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendContacts
        ? provider.sendContacts({
            phoneNumberId: args.phoneNumberId,
            accessToken: args.accessToken,
            to: args.to,
            contacts: args.contacts,
          })
        : Promise.reject(new Error("This WhatsApp provider does not support contact cards.")),
  });
  return result.providerMessageId;
}

/** Ask for the customer's location. Providers without sendLocationRequest reject. */
export async function sendWhatsAppLocationRequest(
  args: SendLocationRequestArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendLocationRequest
        ? provider.sendLocationRequest({
            phoneNumberId: args.phoneNumberId,
            accessToken: args.accessToken,
            to: args.to,
            body: args.body,
          })
        : Promise.reject(new Error("This WhatsApp provider does not support location requests.")),
  });
  return result.providerMessageId;
}

/** Ask for the customer's phone number. Providers without sendPhoneRequest reject. */
export async function sendWhatsAppPhoneRequest(
  args: SendLocationRequestArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendPhoneRequest
        ? provider.sendPhoneRequest({
            phoneNumberId: args.phoneNumberId,
            accessToken: args.accessToken,
            to: args.to,
            body: args.body,
          })
        : Promise.reject(new Error("This WhatsApp provider does not support phone number requests.")),
  });
  return result.providerMessageId;
}

/** Ask the customer to allow WhatsApp calls from this business (ADR-138). */
export async function sendWhatsAppCallPermissionRequest(
  args: SendLocationRequestArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendCallPermissionRequest
        ? provider.sendCallPermissionRequest({
            phoneNumberId: args.phoneNumberId,
            accessToken: args.accessToken,
            to: args.to,
            body: args.body,
          })
        : Promise.reject(new Error("This WhatsApp provider does not support call permission requests.")),
  });
  return result.providerMessageId;
}

/** React to a message with an emoji. Providers without sendReaction reject. */
export async function sendWhatsAppReaction(
  args: SendReactionArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendReaction
        ? provider.sendReaction({
            phoneNumberId: args.phoneNumberId,
            accessToken: args.accessToken,
            to: args.to,
            messageId: args.messageId,
            emoji: args.emoji,
          })
        : Promise.reject(
            new Error("This WhatsApp provider does not support reactions."),
          ),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. Interactive reply buttons. */
export async function sendWhatsAppButtons(
  args: SendButtonsArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    // No INTERACTIVE variant in WhatsAppSendKind; bucket under TEXT (a
    // content message) to avoid a migration — see sendWhatsAppMedia.
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendButtons({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        body: args.body,
        buttons: args.buttons,
        header: args.header,
        footer: args.footer,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. Interactive list menu. */
export async function sendWhatsAppList(
  args: SendListArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendList({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        body: args.body,
        buttonLabel: args.buttonLabel,
        rows: args.rows,
        header: args.header,
        footer: args.footer,
        sectionTitle: args.sectionTitle,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. Interactive CTA-URL button. */
export async function sendWhatsAppCtaUrl(
  args: SendCtaUrlArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendCtaUrl({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        body: args.body,
        displayText: args.displayText,
        url: args.url,
        header: args.header,
        footer: args.footer,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. Full-catalog message. */
export async function sendWhatsAppCatalog(
  args: SendCatalogArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendCatalog({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        body: args.body,
        thumbnailProductId: args.thumbnailProductId,
        footer: args.footer,
      }),
  });
  return result.providerMessageId;
}

/** Multi-Product Message — interactive product list from the catalog. */
export async function sendWhatsAppMpm(
  args: SendMpmArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendMpm({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        headerText: args.headerText,
        body: args.body,
        footer: args.footer,
        catalogId: args.catalogId,
        sections: args.sections,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. WhatsApp Pay order_details. */
export async function sendWhatsAppOrderDetails(
  args: SendOrderDetailsArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendOrderDetails({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        body: args.body,
        footer: args.footer,
        referenceId: args.referenceId,
        currency: args.currency,
        paymentConfiguration: args.paymentConfiguration,
        paymentType: args.paymentType,
        items: args.items,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. WhatsApp Flow (form) message. */
export async function sendWhatsAppFlow(
  args: SendFlowArgs & ProviderSelector,
): Promise<string> {
  const result = await routedSend({
    to: args.to,
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    metaBillingDirect: args.metaBillingDirect,
    // No INTERACTIVE variant in WhatsAppSendKind; bucket under TEXT (a
    // content message) to avoid a migration — see sendWhatsAppButtons.
    kind: WhatsAppSendKind.TEXT,
    send: (provider) =>
      provider.sendFlow({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        body: args.body,
        flowId: args.flowId,
        flowToken: args.flowToken,
        ctaLabel: args.ctaLabel,
        screenId: args.screenId,
        header: args.header,
        footer: args.footer,
        mode: args.mode,
      }),
  });
  return result.providerMessageId;
}

export type {
  WhatsAppProvider,
  SendTextArgs,
  SendTemplateArgs,
  SendMediaArgs,
  SendButtonsArgs,
  SendListArgs,
  SendCtaUrlArgs,
  SendCatalogArgs,
  SendOrderDetailsArgs,
  SendFlowArgs,
  SendResult,
};
