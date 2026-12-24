import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ integration: vi.fn(), actor: vi.fn(), oauth: vi.fn(), query: vi.fn(), set: vi.fn(), release: vi.fn(), apiUrl: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { integration: { findFirst: m.integration }, user: { findFirst: m.actor } } }));
vi.mock("../lib/redis", () => ({ getRedis: async () => ({ set: m.set, eval: m.release }) }));
vi.mock("./integrationEvents.service", () => ({ resolveShopifyOAuth: m.oauth, shopifyAdminQuery: m.query }));
vi.mock("./platformSettings.service", () => ({ getApiUrl: m.apiUrl }));
import { getShopifyWebhookReadiness, setupShopifyWebhooks, SHOPIFY_WEBHOOK_TOPICS } from "./shopifyWebhookSetup.service";

const input = { tenantId: "tenant-1", integrationId: "integration-1", userId: "admin-1" };
const oauth = { domain: "fixture.myshopify.com", accessToken: "private-shopify-token", secretId: "verified-secret" };
const callback = "https://api.example.test/webhooks/integrations/shopify/integration-1";
const integration = { id: input.integrationId, status: "CONNECTED", authMethod: "OAUTH", secretId: oauth.secretId };
const existing = (topic = "ORDERS_CREATE", over: Record<string, unknown> = {}) => ({ id: `gid://shopify/WebhookSubscription/${topic}`, topic, uri: callback, format: "JSON", filter: null, includeFields: [], ...over });
const page = (nodes: unknown[] = [], scopes = ["read_orders"], next: string | null = null) => ({ data: {
  currentAppInstallation: { accessScopes: scopes.map(handle => ({ handle })) },
  webhookSubscriptions: { nodes, pageInfo: { hasNextPage: next !== null, endCursor: next } },
} });
const response = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

beforeEach(() => {
  Object.values(m).forEach(mock => mock.mockReset());
  m.integration.mockResolvedValue(integration);
  m.actor.mockResolvedValue({ id: input.userId });
  m.oauth.mockResolvedValue(oauth);
  m.apiUrl.mockResolvedValue("https://api.example.test");
  m.set.mockResolvedValue("OK");
  m.release.mockResolvedValue(1);
  m.query.mockImplementation(async (_oauth, query, variables) => query.includes("query NexaFlowShopifyWebhooks")
    ? response(page()) : response({ data: { webhookSubscriptionCreate: { webhookSubscription: existing(variables.topic), userErrors: [] } } }));
});

describe("Shopify webhook readiness", () => {
  it("scopes connection lookup to the active tenant before touching OAuth or Shopify", async () => {
    m.integration.mockResolvedValue(null);
    await expect(getShopifyWebhookReadiness(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.integration).toHaveBeenCalledWith({ where: { id: input.integrationId, tenantId: input.tenantId, provider: "SHOPIFY", tenant: { status: "ACTIVE" } }, select: { status: true, authMethod: true, secretId: true } });
    expect(m.oauth).not.toHaveBeenCalled();
    expect(m.query).not.toHaveBeenCalled();
  });

  it.each([{ ...integration, status: "DISCONNECTED" }, { ...integration, authMethod: "WEBHOOK" }])("does not mutate or inspect an unsupported connection", async row => {
    m.integration.mockResolvedValue(row);
    const result = await getShopifyWebhookReadiness(input);
    expect(result).toMatchObject({ state: "UNAVAILABLE", canSetup: false, issues: [{ code: "RECONNECT_REQUIRED" }] });
    expect(m.oauth).not.toHaveBeenCalled();
    expect(m.query).not.toHaveBeenCalled();
  });

  it("requires a verified, current OAuth credential and public HTTPS callback", async () => {
    m.oauth.mockResolvedValueOnce(null);
    expect(await getShopifyWebhookReadiness(input)).toMatchObject({ state: "UNAVAILABLE", issues: [{ code: "RECONNECT_REQUIRED" }] });
    m.apiUrl.mockResolvedValue("http://localhost:3001");
    expect(await getShopifyWebhookReadiness(input)).toMatchObject({ callbackUrl: null, canSetup: false, issues: [{ code: "HTTPS_CALLBACK_REQUIRED" }] });
    expect(m.query).not.toHaveBeenCalled();
  });

  it("reads actual granted scopes, preserves exact full-payload matches and makes no mutation", async () => {
    m.query.mockResolvedValueOnce(response(page(SHOPIFY_WEBHOOK_TOPICS.map(topic => existing(topic.graphql)))));
    const result = await getShopifyWebhookReadiness(input);
    expect(result).toMatchObject({ state: "READY", canSetup: false, shopDomain: oauth.domain, callbackUrl: callback, grantedScopes: ["read_orders"] });
    expect(result.topics.every(topic => topic.status === "READY")).toBe(true);
    expect(m.query).toHaveBeenCalledOnce();
    expect(JSON.stringify(result)).not.toContain(oauth.accessToken);
  });

  it("paginates before deciding which topics are missing", async () => {
    m.query.mockResolvedValueOnce(response(page([existing()], ["read_orders"], "next-page")))
      .mockResolvedValueOnce(response(page([existing("ORDERS_PAID")])));
    const result = await getShopifyWebhookReadiness(input);
    expect(result.topics.filter(topic => topic.status === "READY")).toHaveLength(2);
    expect(m.query.mock.calls[1][2]).toMatchObject({ after: "next-page" });
  });

  it("does not infer read_orders from mutable connection config", async () => {
    m.query.mockResolvedValueOnce(response(page([], ["read_products"])));
    const result = await getShopifyWebhookReadiness(input);
    expect(result.canSetup).toBe(false);
    expect(result.topics.every(topic => topic.status === "MISSING_SCOPE")).toBe(true);
  });
});

describe("explicit Shopify webhook setup", () => {
  it("checks the active admin and serializes setup before making any provider writes", async () => {
    m.actor.mockResolvedValueOnce(null);
    await expect(setupShopifyWebhooks(input)).rejects.toMatchObject({ statusCode: 403 });
    expect(m.query).not.toHaveBeenCalled();
    m.set.mockResolvedValueOnce(null);
    await expect(setupShopifyWebhooks(input)).rejects.toMatchObject({ statusCode: 409 });
    expect(m.query).not.toHaveBeenCalled();
  });

  it("creates only the supported missing topics at the exact callback, with no write scope or message activation", async () => {
    const result = await setupShopifyWebhooks(input);
    expect(result.state).toBe("READY");
    expect(result.topics.every(topic => topic.status === "CREATED")).toBe(true);
    expect(m.query.mock.calls.slice(1).map(call => call[2])).toEqual(SHOPIFY_WEBHOOK_TOPICS.map(topic => ({ topic: topic.graphql, webhookSubscription: { uri: callback, format: "JSON" } })));
    expect(m.release).toHaveBeenCalledOnce();
  });

  it("preserves existing matching subscriptions and subscriptions at unrelated callbacks", async () => {
    m.query.mockResolvedValueOnce(response(page([existing(), existing("ORDERS_PAID", { uri: "https://unrelated.example.test/hook" })])));
    const result = await setupShopifyWebhooks(input);
    expect(result.topics[0].status).toBe("READY");
    expect(m.query.mock.calls.filter(call => call[1].includes("mutation"))).toHaveLength(SHOPIFY_WEBHOOK_TOPICS.length - 1);
    expect(m.query.mock.calls.some(call => /Delete|Update/.test(call[1]))).toBe(false);
  });

  it("reports partial userErrors, redacts provider echoes, and continues other supported topics", async () => {
    m.query.mockImplementation(async (_oauth, query, variables) => {
      if (query.includes("query NexaFlowShopifyWebhooks")) return response(page());
      return response({ data: { webhookSubscriptionCreate: variables.topic === "CHECKOUTS_CREATE"
        ? { webhookSubscription: null, userErrors: [{ field: ["topic"], message: `Denied private-shopify-token checkout permission` }] }
        : { webhookSubscription: existing(variables.topic), userErrors: [] } } });
    });
    const result = await setupShopifyWebhooks(input);
    expect(result.state).toBe("PARTIAL");
    expect(result.topics.find(topic => topic.topic === "checkouts/create")).toMatchObject({ status: "ERROR", message: "Denied [redacted] checkout permission" });
    expect(result.topics.find(topic => topic.topic === "checkouts/update")?.status).toBe("CREATED");
    expect(JSON.stringify(result)).not.toContain(oauth.accessToken);
  });

  it.each([response({ errors: [{ message: "secret", extensions: { code: "THROTTLED" } }] }), new Response("secret", { status: 429 })])("stops on throttling without claiming missing subscriptions were created", async throttle => {
    m.query.mockResolvedValueOnce(response(page([existing()]))).mockResolvedValueOnce(throttle);
    const result = await setupShopifyWebhooks(input);
    expect(result.state).toBe("PARTIAL");
    expect(result.topics[0].status).toBe("READY");
    expect(result.topics.slice(1).every(topic => topic.status === "THROTTLED")).toBe(true);
    expect(m.query).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("does not replace an existing filtered or partial-payload subscription", async () => {
    m.query.mockResolvedValueOnce(response(page([existing("ORDERS_CREATE", { includeFields: ["id"] })])));
    const result = await setupShopifyWebhooks(input);
    expect(result.topics[0].status).toBe("ERROR");
    expect(m.query.mock.calls.slice(1).every(call => call[2].topic !== "ORDERS_CREATE")).toBe(true);
  });

  it("stops if the connection changes before a provider mutation", async () => {
    m.integration.mockResolvedValueOnce(integration).mockResolvedValue(null);
    const result = await setupShopifyWebhooks(input);
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "CONNECTION_CHANGED" }));
    expect(m.query).toHaveBeenCalledOnce();
    expect(m.release).toHaveBeenCalledOnce();
  });
});
