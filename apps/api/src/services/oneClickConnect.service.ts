import crypto from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { requestPublicUrl } from "./flow/flowHttp";
import { getApiUrl, getWebUrl } from "./platformSettings.service";

// Connections the customer makes by approving access, with every webhook set
// up for them (ADR-132): WooCommerce and Calendly.

const APP_NAME = "Nexadly";

/** The store address as typed, reduced to what WooCommerce needs. */
export function normalizeStoreUrl(raw: unknown): string {
  try {
    const text = String(raw ?? "").trim();
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".")) throw new Error();
    const path = url.pathname.replace(/\/(wp-admin.*|shop|cart|checkout)?\/?$/i, "");
    return `${url.origin}${path}`;
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter your store's web address, for example https://mystore.com. It must use https.");
  }
}

export async function publicApiBase(): Promise<string> {
  const base = (await getApiUrl()).replace(/\/+$/, "");
  if (!base.startsWith("https://")) throw new ApiError(ErrorCodes.CONFLICT, 409, "This connection needs a public HTTPS address for the platform.");
  return base;
}

export async function wooAuthorizeUrl(storeUrl: string, state: string): Promise<string> {
  const params = new URLSearchParams({
    app_name: APP_NAME, scope: "read_write", user_id: state,
    return_url: `${(await getWebUrl()).replace(/\/+$/, "")}/dashboard/integrations`,
    callback_url: `${await publicApiBase()}/webhooks/integrations/oauth/woocommerce`,
  });
  return `${storeUrl}/wc-auth/v1/authorize?${params.toString()}`;
}

export const wooKeysSchema = z.object({
  user_id: z.string().min(20).max(200),
  consumer_key: z.string().regex(/^ck_[A-Za-z0-9]{20,100}$/),
  consumer_secret: z.string().regex(/^cs_[A-Za-z0-9]{20,100}$/),
});

async function failConnection(tenantId: string, integrationId: string, message: string): Promise<never> {
  await prisma.integration.updateMany({ where: { id: integrationId, tenantId }, data: { status: "ERROR", error: message } });
  throw new ApiError(ErrorCodes.CONFLICT, 502, message);
}

/** Creates the order webhooks in the store. The store's keys are used here once and never saved. */
export async function setupWooWebhooks(args: { tenantId: string; integrationId: string; storeUrl: string; consumerKey: string; consumerSecret: string; webhookSecret: string }) {
  const delivery_url = `${await publicApiBase()}/webhooks/integrations/woocommerce/${args.integrationId}`;
  for (const topic of ["order.created", "order.updated"]) {
    const response = await requestPublicUrl(`${args.storeUrl}/wp-json/wc/v3/webhooks`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${Buffer.from(`${args.consumerKey}:${args.consumerSecret}`).toString("base64")}`,
      },
      body: JSON.stringify({ name: `${APP_NAME} ${topic}`, topic, delivery_url, secret: args.webhookSecret, status: "active" }),
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    if (!response || response.status < 200 || response.status >= 300) {
      await failConnection(args.tenantId, args.integrationId, "The store approved access but its order updates could not be turned on. Check that the WordPress REST API is reachable, then connect again.");
    }
  }
}

export async function setupCalendlyWebhook(args: { tenantId: string; integrationId: string; accessToken: string; user: string; organization: string; signingKey: string }) {
  const response = await fetch("https://api.calendly.com/webhook_subscriptions", {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json", authorization: `Bearer ${args.accessToken}` },
    body: JSON.stringify({
      url: `${await publicApiBase()}/webhooks/integrations/calendly/${args.integrationId}`,
      events: ["invitee.created", "invitee.canceled"], organization: args.organization, user: args.user, scope: "user", signing_key: args.signingKey,
    }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!response?.ok) {
    await failConnection(args.tenantId, args.integrationId, response?.status === 403
      ? "Calendly sends booking updates only on its paid plans. Upgrade the Calendly plan, then connect again."
      : "Calendly approved access but its booking updates could not be turned on. Connect again.");
  }
}

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`, no older than five minutes. */
export function verifyCalendlySignature(rawBody: Buffer | undefined, header: string | undefined, key: string, now = Date.now()): boolean {
  const match = /^t=(\d{1,12}),\s*v1=([a-f0-9]{64})$/i.exec(header ?? "");
  if (!rawBody || !match || !key || Math.abs(now / 1000 - Number(match[1])) > 300) return false;
  const expected = crypto.createHmac("sha256", key).update(`${match[1]}.`).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(match[2], "hex"));
}
