import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { getApiUrl, getMetaAppCredentials, getMetaWebhookVerifyToken } from "./platformSettings.service";

/**
 * ADR-163: the Meta app's Page and Instagram webhooks, added by the server.
 * The app secret and verify token stay here; the panel only sees the result.
 * WhatsApp is not included: Meta keeps that one in its own dashboard.
 */
const TARGETS = [
  { object: "page", label: "Facebook Page", path: "/api/v1/facebook/webhook", fields: ["feed", "messages", "messaging_postbacks"], verifyToken: () => process.env.FB_VERIFY_TOKEN },
  { object: "instagram", label: "Instagram", path: "/api/v1/instagram/webhook", fields: ["comments", "messages"], verifyToken: () => process.env.IG_VERIFY_TOKEN },
] as const;

export type AppWebhookState = "CONNECTED" | "NOT_CONNECTED" | "OTHER_ADDRESS";
export interface AppWebhookView {
  object: "page" | "instagram";
  label: string;
  callbackUrl: string;
  state: AppWebhookState;
  missingFields: string[];
  /** Meta's own words when it refused this one. */
  error: string | null;
}

interface MetaSubscription { object?: string; callback_url?: string; active?: boolean; fields?: Array<string | { name?: string }> }

async function appAccess() {
  const { appId, appSecret } = await getMetaAppCredentials();
  if (!appId || !appSecret) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Save the Meta App ID and App Secret first.");
  return { url: `${META_GRAPH_BASE}/${encodeURIComponent(appId)}/subscriptions`, headers: { Authorization: `Bearer ${appId}|${appSecret}` } };
}

async function callMeta(url: string, init: RequestInit): Promise<{ ok: boolean; body: { data?: MetaSubscription[]; success?: boolean; error?: { message?: string } } }> {
  const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!response) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not answer. Try again.");
  return { ok: response.ok, body: await response.json().catch(() => ({})) };
}

export async function getAppWebhooks(): Promise<AppWebhookView[]> {
  const { url, headers } = await appAccess();
  const { ok, body } = await callMeta(url, { headers });
  if (!ok || !Array.isArray(body.data)) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, body.error?.message ?? "Meta did not return the webhook list.");
  const base = (await getApiUrl()).replace(/\/+$/, "");
  return TARGETS.map(({ object, label, path, fields }) => {
    const callbackUrl = `${base}${path}`;
    const saved = body.data!.find((item) => item.object === object && item.active !== false);
    const names = (saved?.fields ?? []).map((field) => (typeof field === "string" ? field : field.name));
    const missingFields = fields.filter((field) => !names.includes(field));
    const state: AppWebhookState = !saved?.callback_url ? "NOT_CONNECTED"
      : saved.callback_url !== callbackUrl ? "OTHER_ADDRESS"
      : missingFields.length ? "NOT_CONNECTED" : "CONNECTED";
    return { object, label, callbackUrl, state, missingFields: [...missingFields], error: null };
  });
}

/** Add whichever webhook is missing. One already sent somewhere else is left alone. */
export async function connectAppWebhooks(): Promise<AppWebhookView[]> {
  const before = await getAppWebhooks();
  const { url, headers } = await appAccess();
  const sharedToken = await getMetaWebhookVerifyToken();
  const errors = new Map<string, string>();
  for (const view of before) {
    if (view.state !== "NOT_CONNECTED") continue;
    const target = TARGETS.find((item) => item.object === view.object)!;
    const verifyToken = target.verifyToken() || sharedToken;
    if (!verifyToken) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Save a webhook verify token first.");
    if (!view.callbackUrl.startsWith("https://")) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Meta needs a public HTTPS API address.");
    // Meta calls our address with the token before it answers. New fields join the saved ones.
    const { ok, body } = await callMeta(url, {
      method: "POST", headers,
      body: new URLSearchParams({ object: view.object, callback_url: view.callbackUrl, verify_token: verifyToken, fields: target.fields.join(",") }),
    });
    if (!ok || body.success !== true) errors.set(view.object, (body.error?.message ?? "Meta did not accept this webhook.").split(verifyToken).join("•••"));
  }
  const after = await getAppWebhooks();
  return after.map((view) => ({ ...view, error: view.state === "CONNECTED" ? null : errors.get(view.object) ?? null }));
}
