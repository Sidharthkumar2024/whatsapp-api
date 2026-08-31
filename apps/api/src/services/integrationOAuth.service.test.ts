import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { verifyShopifyOAuthHmac } from "./integrationOAuth.service";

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
  });
});
