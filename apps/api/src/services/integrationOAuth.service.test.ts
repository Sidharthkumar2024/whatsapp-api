import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  completeGoogleConnectorOAuth,
  completeShopifyOAuth,
  startIntegrationOAuth,
  verifyShopifyOAuthHmac,
} from "./integrationOAuth.service";

const states = vi.hoisted(() => ({ create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() }));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { integrationOAuthState: states },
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
});
