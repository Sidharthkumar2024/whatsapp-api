vi.mock("./planEntitlements.service", () => ({ assertPlanIntegrationAllowed: vi.fn(async () => null) }));
vi.mock("./planConnectionLimits.service", () => ({ assertIntegrationConnectionCapacity: vi.fn(async () => undefined) }));
import crypto from "node:crypto";
vi.mock("./planIntegrationAccess.service", () => ({ assertIntegrationDispatchAllowed: vi.fn(async () => undefined), assertOwnedIntegrationDispatchAllowed: vi.fn(async () => undefined) }));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  completeGoogleConnectorOAuth,
  completeHubspotOAuth,
  completeZohoOAuth,
  completeShopifyOAuth,
  startIntegrationOAuth,
  verifyShopifyOAuthHmac,
} from "./integrationOAuth.service";

const states = vi.hoisted(() => ({ create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() }));
const upgrade = vi.hoisted(() => ({ user: vi.fn(), integration: vi.fn(), transaction: vi.fn() }));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { integrationOAuthState: states, user: { findFirst: upgrade.user }, integration: { findFirst: upgrade.integration }, $transaction: upgrade.transaction },
}));
vi.mock("./platformSettings.service", () => ({
  getApiUrl: async () => "https://api.example.com",
  getWebUrl: async () => "https://app.example.com",
}));

const originalSecret = process.env.SHOPIFY_CLIENT_SECRET;
const originalClientId = process.env.SHOPIFY_CLIENT_ID;

describe("Shopify OAuth callback signature", () => {
  beforeEach(() => {
    process.env.SHOPIFY_CLIENT_SECRET = "test-shopify-client-secret";
    process.env.SHOPIFY_CLIENT_ID = "test-shopify-client-id";
  });
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.SHOPIFY_CLIENT_SECRET;
    else process.env.SHOPIFY_CLIENT_SECRET = originalSecret;
    if (originalClientId === undefined) delete process.env.SHOPIFY_CLIENT_ID;
    else process.env.SHOPIFY_CLIENT_ID = originalClientId;
  });

  it("accepts the canonical sorted HMAC and rejects tampering", () => {
    const query: Record<string, unknown> = {
      shop: "store.myshopify.com",
      state: "state-1",
      code: "code-1",
      timestamp: "1787880000",
    };
    const message = "code=code-1&shop=store.myshopify.com&state=state-1&timestamp=1787880000";
    query.hmac = crypto.createHmac("sha256", "test-shopify-client-secret").update(message).digest("hex");
    expect(verifyShopifyOAuthHmac(query)).toBe(true);
    expect(verifyShopifyOAuthHmac({ ...query, shop: "attacker.myshopify.com" })).toBe(false);
    expect(verifyShopifyOAuthHmac({ ...query, extra: ["unexpected", "duplicate"] })).toBe(false);
  });
});

describe("connector OAuth browser binding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SHOPIFY_CLIENT_ID", "fixture-shopify-client");
    vi.stubEnv("SHOPIFY_CLIENT_SECRET", "fixture-shopify-secret");
    vi.stubEnv("INTEGRATIONS_GOOGLE_CLIENT_ID", "fixture-google-client");
    vi.stubEnv("INTEGRATIONS_GOOGLE_CLIENT_SECRET", "fixture-google-secret");
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(["SHOPIFY", "GOOGLE_SHEETS"] as const)("rejects a foreign browser before claiming %s state", async (provider) => {
    const started = await startIntegrationOAuth({
      provider, tenantId: "tenant", userId: "admin", config: { shopDomain: "store.myshopify.com" },
    });
    const cookie = started.browserCookie!;
    const url = new URL(started.authorizationUrl);
    expect(url.searchParams.get("state")).toBe(cookie.state);
    expect(cookie.secure).toBe(true);
    if (provider === "SHOPIFY") expect(url.searchParams.get("scope")).toBe("read_orders,read_products");
    const stored = states.create.mock.calls[0][0].data;
    expect(stored.metadata.browserNonceHash)
      .toBe(crypto.createHash("sha256").update(cookie.browserNonce).digest("hex"));
    expect(JSON.stringify(stored)).not.toContain(cookie.browserNonce);
    states.findUnique.mockResolvedValue({ id: "state", ...stored });
    const input = { state: cookie.state, browserNonce: "foreign-browser", code: "provider-code" };
    const complete = provider === "SHOPIFY"
      ? completeShopifyOAuth({ ...input, shop: "store.myshopify.com" })
      : completeGoogleConnectorOAuth(input);
    await expect(complete).rejects.toMatchObject({ statusCode: 403 });
    expect(states.updateMany).not.toHaveBeenCalled();
  });

  it("adds write_discounts only for an explicitly authorized existing store upgrade", async () => {
    upgrade.user.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null });
    upgrade.integration.mockResolvedValue({ id: "store-owned", label: "Own store", externalAccountLabel: "owned.myshopify.com", secretId: "secret-generation-a", config: { retained: true } });
    const result = await startIntegrationOAuth({ provider: "SHOPIFY", tenantId: "tenant", userId: "admin", purpose: "DISCOUNTS", integrationId: "store-owned", config: { shopDomain: "foreign.myshopify.com" } });
    const url = new URL(result.authorizationUrl);
    expect(url.hostname).toBe("owned.myshopify.com"); expect(url.searchParams.get("scope")).toBe("read_orders,read_products,write_discounts");
    expect(states.create.mock.calls[0][0].data.metadata).toMatchObject({ purpose: "DISCOUNTS", integrationId: "store-owned", upgradeSecretId: "secret-generation-a", config: { retained: true, shopDomain: "owned.myshopify.com" } });
    expect(upgrade.integration).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "store-owned", tenantId: "tenant", status: "CONNECTED", authMethod: "OAUTH" }) }));
  });
  it("denies discount upgrade for a trimmed commerce permission and invalid provider", async () => {
    upgrade.user.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: { tenantId: "tenant", permissions: ["integration:manage"] } });
    await expect(startIntegrationOAuth({ provider: "SHOPIFY", tenantId: "tenant", userId: "admin", purpose: "DISCOUNTS", integrationId: "store-owned" })).rejects.toMatchObject({ statusCode: 403 });
    await expect(startIntegrationOAuth({ provider: "GOOGLE_SHEETS", tenantId: "tenant", userId: "admin", purpose: "DISCOUNTS", integrationId: "store-owned" })).rejects.toMatchObject({ statusCode: 400 });
    expect(states.create).not.toHaveBeenCalled();
  });
  it("preserves the existing connection when the discount callback omits the requested write grant", async () => {
    upgrade.user.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null });
    upgrade.integration.mockResolvedValue({ id: "store-owned", label: "Own store", externalAccountLabel: "owned.myshopify.com", secretId: "secret-a", config: {} });
    const result = await startIntegrationOAuth({ provider: "SHOPIFY", tenantId: "tenant", userId: "admin", purpose: "DISCOUNTS", integrationId: "store-owned" });
    const stored = states.create.mock.calls[0][0].data;
    states.findUnique.mockResolvedValue({ id: "state", ...stored }); states.updateMany.mockResolvedValue({ count: 1 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ access_token: "fixture-upgrade-token", scope: "read_orders,read_products" })));
    try { await expect(completeShopifyOAuth({ state: result.browserCookie!.state, code: "provider-code", browserNonce: result.browserCookie!.browserNonce, shop: "owned.myshopify.com" })).rejects.toMatchObject({ statusCode: 403 });
      expect(upgrade.transaction).not.toHaveBeenCalled(); }
    finally { vi.unstubAllGlobals(); }
  });
});


describe("all OAuth callbacks recheck the current actor", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it.each(["HUBSPOT", "ZOHO_CRM"] as const)("rejects a demoted %s operator before writing credentials", async provider => {
    vi.stubEnv("HUBSPOT_CLIENT_ID", "fixture-client"); vi.stubEnv("HUBSPOT_CLIENT_SECRET", "fixture-secret");
    vi.stubEnv("ZOHO_CLIENT_ID", "fixture-client"); vi.stubEnv("ZOHO_CLIENT_SECRET", "fixture-secret");
    const secretCreate = vi.fn(); const connectionCreate = vi.fn();
    states.findUnique.mockResolvedValue({ id: "state", tenantId: "tenant", userId: "original-operator", provider, consumedAt: null, expiresAt: new Date(Date.now() + 60000), metadata: {} });
    states.updateMany.mockResolvedValue({ count: 1 });
    upgrade.transaction.mockImplementation(async work => work({ user: { findFirst: async () => ({ role: "AGENT", customRole: null }) }, secretVaultEntry: { create: secretCreate }, integration: { create: connectionCreate } }));
    const providerFetch = vi.fn(async () => Response.json({ access_token: "fixture-never-stored" })); vi.stubGlobal("fetch", providerFetch);
    const complete = provider === "HUBSPOT" ? completeHubspotOAuth : completeZohoOAuth;
    await expect(complete({ state: "opaque-state", code: "fixture-code" })).rejects.toMatchObject({ statusCode: 403 });
    expect(providerFetch).toHaveBeenCalledOnce();
    expect(secretCreate).not.toHaveBeenCalled(); expect(connectionCreate).not.toHaveBeenCalled();
  });
});
