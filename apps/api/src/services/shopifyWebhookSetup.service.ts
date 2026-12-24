import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { getRedis } from "../lib/redis";
import { resolveShopifyOAuth, shopifyAdminQuery } from "./integrationEvents.service";
import { getApiUrl } from "./platformSettings.service";

export const SHOPIFY_WEBHOOK_TOPICS = [
  { topic: "orders/create", graphql: "ORDERS_CREATE" },
  { topic: "orders/paid", graphql: "ORDERS_PAID" },
  { topic: "orders/fulfilled", graphql: "ORDERS_FULFILLED" },
  { topic: "orders/cancelled", graphql: "ORDERS_CANCELLED" },
  { topic: "order_transactions/create", graphql: "ORDER_TRANSACTIONS_CREATE" },
  { topic: "checkouts/create", graphql: "CHECKOUTS_CREATE" },
  { topic: "checkouts/update", graphql: "CHECKOUTS_UPDATE" },
] as const;

export const SHOPIFY_WEBHOOK_LIST_QUERY = `query NexaFlowShopifyWebhooks($after: String, $topics: [WebhookSubscriptionTopic!]) {
  currentAppInstallation { accessScopes { handle } }
  webhookSubscriptions(first: 100, after: $after, topics: $topics) {
    nodes { id topic uri format filter includeFields }
    pageInfo { hasNextPage endCursor }
  }
}`;
export const SHOPIFY_WEBHOOK_CREATE_MUTATION = `mutation NexaFlowShopifyWebhookCreate($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
    webhookSubscription { id topic uri format filter includeFields }
    userErrors { field message }
  }
}`;

type TopicStatus = "READY" | "MISSING" | "MISSING_SCOPE" | "UNVERIFIED" | "CREATED" | "ERROR" | "THROTTLED" | "SKIPPED";
export interface ShopifyWebhookReadiness {
  integrationId: string;
  shopDomain: string | null;
  connected: boolean;
  callbackUrl: string | null;
  canSetup: boolean;
  checkedAt: string;
  state: "READY" | "ACTION_REQUIRED" | "PARTIAL" | "UNAVAILABLE";
  issues: Array<{ code: string; message: string }>;
  topics: Array<{ topic: string; status: TopicStatus; message?: string; subscriptionId?: string }>;
  grantedScopes: string[];
}
type Input = { tenantId: string; integrationId: string; userId?: string };
type OAuth = NonNullable<Awaited<ReturnType<typeof resolveShopifyOAuth>>>;
const subscription = z.object({
  id: z.string().min(1), topic: z.string(), uri: z.string(), format: z.string(),
  filter: z.string().nullable(), includeFields: z.array(z.string()),
});
const listResult = z.object({
  currentAppInstallation: z.object({ accessScopes: z.array(z.object({ handle: z.string() })) }),
  webhookSubscriptions: z.object({
    nodes: z.array(subscription), pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
  }),
});
const createResult = z.object({ webhookSubscriptionCreate: z.object({
  webhookSubscription: subscription.nullable(), userErrors: z.array(z.object({ message: z.string(), field: z.array(z.string()).nullable().optional() })),
}) });
const envelope = z.object({ data: z.unknown().optional(), errors: z.array(z.object({ extensions: z.object({ code: z.string().optional() }).passthrough().optional() }).passthrough()).optional() });
class ShopifySetupError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
const safeMessage = (message: string, token: string) => message.split(token).join("[redacted]").replace(/(?:Bearer|shp[a-z]+_)[A-Za-z0-9_ .-]+/gi, "[redacted]").slice(0, 240);

function callbackFor(base: string, integrationId: string): string | null {
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash || url.pathname !== "/" ||
      !url.hostname.includes(".") || /^(?:127\.|10\.|192\.168\.|0\.)/.test(url.hostname) || url.hostname.endsWith(".localhost")) return null;
    return `${url.origin}/webhooks/integrations/shopify/${integrationId}`;
  } catch { return null; }
}

async function request(oauth: OAuth, query: string, variables: Record<string, unknown>, signal: AbortSignal) {
  let response: Response;
  try { response = await shopifyAdminQuery(oauth, query, variables, signal); }
  catch { throw new ShopifySetupError("PROVIDER_UNAVAILABLE", "Shopify could not confirm this request. Refresh before retrying setup."); }
  if (response.status === 429) throw new ShopifySetupError("THROTTLED", "Shopify is rate limiting setup. Wait, then refresh and retry.");
  if (response.status === 401 || response.status === 403) throw new ShopifySetupError("ACCESS_DENIED", "Shopify denied access. Reconnect the store and check its approved permissions.");
  if (!response.ok) throw new ShopifySetupError("PROVIDER_UNAVAILABLE", "Shopify could not confirm this request. Refresh before retrying setup.");
  const parsed = envelope.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ShopifySetupError("INVALID_RESPONSE", "Shopify returned an incomplete setup response.");
  if (parsed.data.errors?.length) {
    if (parsed.data.errors.some(error => error.extensions?.code === "THROTTLED")) throw new ShopifySetupError("THROTTLED", "Shopify is rate limiting setup. Wait, then refresh and retry.");
    throw new ShopifySetupError("PROVIDER_ERROR", "Shopify could not complete the setup query. Check the store's permissions and retry.");
  }
  return parsed.data.data;
}

async function inspect(input: Input, signal: AbortSignal): Promise<{ view: ShopifyWebhookReadiness; oauth: OAuth | null }> {
  const integration = await prisma.integration.findFirst({
    where: { id: input.integrationId, tenantId: input.tenantId, provider: "SHOPIFY", tenant: { status: "ACTIVE" } },
    select: { status: true, authMethod: true, secretId: true },
  });
  if (!integration) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Shopify connection not found.");
  const view: ShopifyWebhookReadiness = {
    integrationId: input.integrationId, shopDomain: null, connected: integration.status === "CONNECTED", callbackUrl: callbackFor(await getApiUrl(), input.integrationId),
    canSetup: false, checkedAt: new Date().toISOString(), state: "UNAVAILABLE", issues: [],
    topics: SHOPIFY_WEBHOOK_TOPICS.map(({ topic }) => ({ topic, status: "UNVERIFIED" })), grantedScopes: [],
  };
  if (!view.connected || integration.authMethod !== "OAUTH" || !integration.secretId) {
    view.issues.push({ code: "RECONNECT_REQUIRED", message: "Connect this store with Shopify OAuth before setting up its webhooks." });
    return { view, oauth: null };
  }
  let oauth: OAuth | null = null;
  try { oauth = await resolveShopifyOAuth({ tenantId: input.tenantId, integrationId: input.integrationId, secretId: integration.secretId }, signal); } catch { /* Never expose credential errors. */ }
  if (!oauth) {
    view.issues.push({ code: "RECONNECT_REQUIRED", message: "The verified Shopify credential is unavailable or expired. Reconnect the store." });
    return { view, oauth: null };
  }
  view.shopDomain = oauth.domain;
  if (!view.callbackUrl) {
    view.issues.push({ code: "HTTPS_CALLBACK_REQUIRED", message: "Configure a public HTTPS API origin before setting up Shopify webhooks." });
    return { view, oauth };
  }
  try {
    const all: Array<z.infer<typeof subscription>> = [];
    let after: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const parsed = listResult.safeParse(await request(oauth, SHOPIFY_WEBHOOK_LIST_QUERY, { after, topics: SHOPIFY_WEBHOOK_TOPICS.map(item => item.graphql) }, signal));
      if (!parsed.success) throw new ShopifySetupError("INVALID_RESPONSE", "Shopify returned an incomplete subscription list.");
      view.grantedScopes = [...new Set(parsed.data.currentAppInstallation.accessScopes.map(scope => scope.handle))];
      all.push(...parsed.data.webhookSubscriptions.nodes);
      const next = parsed.data.webhookSubscriptions.pageInfo;
      if (!next.hasNextPage) break;
      if (!next.endCursor || next.endCursor === after || page === 9) throw new ShopifySetupError("INCOMPLETE_LIST", "Shopify has more subscriptions than this check can safely inspect. Review them before setup.");
      after = next.endCursor;
    }
    const hasScope = view.grantedScopes.includes("read_orders") || view.grantedScopes.includes("write_orders");
    view.topics = SHOPIFY_WEBHOOK_TOPICS.map(({ topic, graphql }) => {
      const matches = all.filter(item => item.topic === graphql && item.uri === view.callbackUrl);
      const exact = matches.find(item => item.format === "JSON" && !item.filter?.trim() && item.includeFields.length === 0);
      if (exact) return { topic, status: "READY", subscriptionId: exact.id };
      if (matches.length) return { topic, status: "ERROR", message: "An existing subscription at this callback filters or limits its payload. Review it in Shopify; setup will preserve it." };
      return hasScope ? { topic, status: "MISSING" } : { topic, status: "MISSING_SCOPE", message: "Shopify has not granted read access to orders. Reconnect to approve it." };
    });
    view.canSetup = hasScope && view.topics.some(topic => topic.status === "MISSING");
    finish(view);
  } catch (error) { fail(view, error); }
  return { view, oauth };
}

function finish(view: ShopifyWebhookReadiness) {
  const ready = view.topics.filter(topic => topic.status === "READY" || topic.status === "CREATED").length;
  view.state = ready === view.topics.length ? "READY" : ready ? "PARTIAL" : "ACTION_REQUIRED";
}
function fail(view: ShopifyWebhookReadiness, error: unknown) {
  const known = error instanceof ShopifySetupError ? error : new ShopifySetupError("PROVIDER_UNAVAILABLE", "Shopify could not confirm setup. Refresh before retrying.");
  view.issues.push({ code: known.code, message: known.message });
  view.topics = view.topics.map(topic => topic.status === "UNVERIFIED" || topic.status === "MISSING"
    ? { ...topic, status: known.code === "THROTTLED" ? "THROTTLED" : "ERROR", message: known.message } : topic);
  view.canSetup = false;
  view.state = view.topics.some(topic => topic.status === "CREATED" || topic.status === "READY") ? "PARTIAL" : "UNAVAILABLE";
}

export async function getShopifyWebhookReadiness(input: Input) {
  return (await inspect(input, AbortSignal.timeout(30_000))).view;
}

/** Explicit admin action: preserve existing subscriptions and add only missing supported topics. */
export async function setupShopifyWebhooks(input: Input & { userId: string }) {
  const actor = await prisma.user.findFirst({ where: { id: input.userId, tenantId: input.tenantId, role: "BUSINESS_ADMIN", status: "ACTIVE", tenant: { status: "ACTIVE" } }, select: { id: true } });
  if (!actor) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active workspace admin is required to set up Shopify webhooks.");
  const redis = await getRedis();
  const key = `shopify-webhook-setup:{${input.tenantId}}:${input.integrationId}`;
  const claim = randomUUID();
  if (!await redis.set(key, claim, { NX: true, EX: 120 })) throw new ApiError(ErrorCodes.CONFLICT, 409, "Shopify webhook setup is already running. Refresh its status shortly.");
  try {
    const signal = AbortSignal.timeout(30_000);
    const { view, oauth } = await inspect(input, signal);
    if (!view.canSetup || !oauth) return view;
    for (const topic of view.topics) {
      if (topic.status !== "MISSING") continue;
      try {
        const [stillConnected, stillAuthorized] = await Promise.all([
          prisma.integration.findFirst({
            where: { id: input.integrationId, tenantId: input.tenantId, provider: "SHOPIFY", status: "CONNECTED", authMethod: "OAUTH", secretId: oauth.secretId, tenant: { status: "ACTIVE" } }, select: { id: true },
          }),
          prisma.user.findFirst({ where: { id: input.userId, tenantId: input.tenantId, role: "BUSINESS_ADMIN", status: "ACTIVE", tenant: { status: "ACTIVE" } }, select: { id: true } }),
        ]);
        if (!stillConnected || !stillAuthorized) throw new ShopifySetupError("CONNECTION_CHANGED", "The store connection or your access changed during setup. Refresh before retrying.");
        const graphql = SHOPIFY_WEBHOOK_TOPICS.find(item => item.topic === topic.topic)!.graphql;
        const parsed = createResult.safeParse(await request(oauth, SHOPIFY_WEBHOOK_CREATE_MUTATION, { topic: graphql, webhookSubscription: { uri: view.callbackUrl, format: "JSON" } }, signal));
        if (!parsed.success) throw new ShopifySetupError("INVALID_RESPONSE", "Shopify did not confirm that this subscription was created. Refresh before retrying.");
        const result = parsed.data.webhookSubscriptionCreate;
        if (result.userErrors.length) {
          topic.status = "ERROR";
          topic.message = result.userErrors.map(error => safeMessage(error.message, oauth.accessToken)).join(" ").slice(0, 240);
          continue;
        }
        const created = result.webhookSubscription;
        if (!created || created.uri !== view.callbackUrl || created.topic !== graphql || created.format !== "JSON" || created.filter?.trim() || created.includeFields.length) {
          throw new ShopifySetupError("INVALID_RESPONSE", "Shopify did not confirm the expected full-payload subscription. Refresh before retrying.");
        }
        topic.status = "CREATED"; topic.subscriptionId = created.id;
      } catch (error) { fail(view, error); return view; }
    }
    finish(view);
    view.canSetup = view.topics.some(topic => ["MISSING", "ERROR", "THROTTLED"].includes(topic.status));
    return view;
  } finally {
    await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end", { keys: [key], arguments: [claim] }).catch(() => undefined);
  }
}
