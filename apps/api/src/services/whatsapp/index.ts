import { prisma, WhatsAppProviderKey, WhatsAppSendKind } from "@nexaflow/db";
import type {
  SendButtonsArgs,
  SendCatalogArgs,
  SendContext,
  SendCtaUrlArgs,
  SendFlowArgs,
  SendListArgs,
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

export interface ProviderSelector {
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
export async function getWhatsAppProvider(
  selector?: ProviderSelector,
): Promise<WhatsAppProvider> {
  const tenantId = selector?.tenantId;
  if (!tenantId) return metaProvider;

  try {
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

    if (!row) return metaProvider;

    // Health-based failover: only when a fallback is configured, the fallback
    // adapter is actually registered, and the primary's circuit has tripped.
    if (
      failoverEnabled() &&
      row.fallbackProviderKey &&
      ADAPTERS[row.fallbackProviderKey] &&
      (await isCircuitOpen(tenantId, row.providerKey))
    ) {
      const fallback = ADAPTERS[row.fallbackProviderKey]!;
      console.warn(
        `[whatsapp:factory] primary ${row.providerKey} circuit open for tenant ${tenantId}; failing over to ${row.fallbackProviderKey}.`,
      );
      return bindContext(fallback, parseRouteConfig(row.fallbackConfig));
    }

    const adapter = ADAPTERS[row.providerKey];
    if (!adapter) {
      console.warn(
        `[whatsapp:factory] provider ${row.providerKey} routed for tenant ${tenantId} but no adapter is registered; falling back to Meta.`,
      );
      return metaProvider;
    }
    return bindContext(adapter, parseRouteConfig(row.config));
  } catch (err) {
    // DB hiccup — fall back rather than fail the send.
    console.warn(
      "[whatsapp:factory] ProviderRoute lookup failed; falling back to Meta:",
      (err as Error).message,
    );
    return metaProvider;
  }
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

/** Back-compat: forwards through the factory. Callers can now pass
 *  `tenantId` (and optionally `phoneNumberId`) to opt into routing. */
export async function sendWhatsAppText(
  args: SendTextArgs & ProviderSelector,
): Promise<string> {
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    kind: WhatsAppSendKind.TEXT,
    send: () =>
      provider.sendText({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        body: args.body,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. */
export async function sendWhatsAppTemplate(
  args: SendTemplateArgs & ProviderSelector,
): Promise<string> {
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    kind: WhatsAppSendKind.TEMPLATE,
    send: () =>
      provider.sendTemplate({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        templateName: args.templateName,
        languageCode: args.languageCode,
        bodyParams: args.bodyParams,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. */
export async function sendWhatsAppMedia(
  args: SendMediaArgs & ProviderSelector,
): Promise<string> {
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    // WhatsAppSendKind has no MEDIA variant; media is a content message, so
    // its provider-health sample is bucketed under TEXT (avoids a migration).
    kind: WhatsAppSendKind.TEXT,
    send: () =>
      provider.sendMedia({
        phoneNumberId: args.phoneNumberId,
        accessToken: args.accessToken,
        to: args.to,
        mediaType: args.mediaType,
        link: args.link,
        caption: args.caption,
        filename: args.filename,
      }),
  });
  return result.providerMessageId;
}

/** Back-compat: forwards through the factory. Interactive reply buttons. */
export async function sendWhatsAppButtons(
  args: SendButtonsArgs & ProviderSelector,
): Promise<string> {
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    // No INTERACTIVE variant in WhatsAppSendKind; bucket under TEXT (a
    // content message) to avoid a migration — see sendWhatsAppMedia.
    kind: WhatsAppSendKind.TEXT,
    send: () =>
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
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    kind: WhatsAppSendKind.TEXT,
    send: () =>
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
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    kind: WhatsAppSendKind.TEXT,
    send: () =>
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
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    kind: WhatsAppSendKind.TEXT,
    send: () =>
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
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    kind: WhatsAppSendKind.TEXT,
    send: () =>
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
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    kind: WhatsAppSendKind.TEXT,
    send: () =>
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
  const provider = await getWhatsAppProvider({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
  });
  const result = await sampledSend({
    tenantId: args.tenantId,
    phoneNumberId: args.phoneNumberId,
    providerKey: providerKeyToEnum(provider.key),
    // No INTERACTIVE variant in WhatsAppSendKind; bucket under TEXT (a
    // content message) to avoid a migration — see sendWhatsAppButtons.
    kind: WhatsAppSendKind.TEXT,
    send: () =>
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
