import { createHmac } from "node:crypto";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import integrationEvents from "./integration-events.routes";

const mocks = vi.hoisted(() => ({ resolve: vi.fn(), handleWoo: vi.fn(), handleShopify: vi.fn(), handleShiprocket: vi.fn() }));

vi.mock("../services/integrationEvents.service", async (importOriginal) => {
  const original = await importOriginal<typeof import("../services/integrationEvents.service")>();
  return {
    ...original,
    resolveIntegrationForEvent: mocks.resolve,
    handleWooEvent: mocks.handleWoo,
    handleShopifyEvent: mocks.handleShopify,
    handleShiprocketTrackingEvent: mocks.handleShiprocket,
  };
});

let server: Server;
let origin: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, body) => { Object.assign(req, { rawBody: body }); } }));
  app.use(integrationEvents);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("WooCommerce test server is unavailable.");
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const secret = "local-woocommerce-test-secret";
const body = JSON.stringify({ id: 7, billing: { phone: "+12025550101" } });
const signature = createHmac("sha256", secret).update(body).digest("base64");

function deliver(signed = signature) {
  return fetch(`${origin}/woocommerce/test-store`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-wc-webhook-signature": signed,
      "x-wc-webhook-topic": "order.created",
    },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolve.mockResolvedValue({ id: "test-store", tenantId: "test-tenant", webhookSecret: secret, secretId: "secret-1" });
});

describe("WooCommerce webhook acknowledgement", () => {
  it("reports a failed write and accepts a replay after recovery", async () => {
    mocks.handleWoo.mockRejectedValueOnce(new Error("database unavailable"))
      .mockResolvedValueOnce({ outcome: "processed" });
    const failed = await deliver();
    expect(failed.status).toBe(503);
    expect(await failed.json()).toMatchObject({ success: false });

    const replay = await deliver();
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ success: true, data: { outcome: "processed" } });
    expect(mocks.handleWoo).toHaveBeenLastCalledWith(expect.objectContaining({
      tenantId: "test-tenant", integrationId: "test-store", secretId: "secret-1", topic: "order.created", verified: true,
    }));
  });

  it("rejects a bad signature before processing the payload", async () => {
    expect((await deliver("invalid")).status).toBe(401);
    expect(mocks.handleWoo).not.toHaveBeenCalled();
  });
});

describe("Shopify order and payment webhook authentication", () => {
  const shopDomain = "test-store.myshopify.com";
  const transaction = JSON.stringify({ admin_graphql_api_id: "gid://shopify/OrderTransaction/120560818172775265", kind: "sale", status: "failure" });

  function deliverShopify(topic: string, payload: string, shop = shopDomain, signature = createHmac("sha256", secret).update(payload).digest("base64")) {
    return fetch(`${origin}/shopify/test-store`, {
      method: "POST", body: payload,
      headers: { "content-type": "application/json", "x-shopify-hmac-sha256": signature, "x-shopify-shop-domain": shop, "x-shopify-topic": topic },
    });
  }

  beforeEach(() => {
    mocks.resolve.mockResolvedValue({ id: "test-store", tenantId: "test-tenant", webhookSecret: secret, secretId: "secret-1", shopDomain });
  });

  it("only routes the signed transaction from the bound store, and reports provider failure for retry", async () => {
    expect((await deliverShopify("order_transactions/create", transaction, "other.myshopify.com")).status).toBe(401);
    expect((await deliverShopify("order_transactions/create", transaction, shopDomain, "bad-signature")).status).toBe(401);
    expect(mocks.handleShopify).not.toHaveBeenCalled();

    mocks.handleShopify.mockRejectedValueOnce(new Error("temporary provider failure")).mockResolvedValueOnce({ outcome: "processed" });
    expect((await deliverShopify("order_transactions/create", transaction)).status).toBe(503);
    expect((await deliverShopify("order_transactions/create", transaction)).status).toBe(200);
    expect(mocks.handleShopify).toHaveBeenLastCalledWith({
      tenantId: "test-tenant", integrationId: "test-store", secretId: "secret-1",
      topic: "order_transactions/create", payload: JSON.parse(transaction),
    });
  });
});

describe("Shiprocket tracking callback", () => {
  const tracking = { awb: "19041424751540", order_id: "1373900_150876814", shipment_status: "IN TRANSIT", current_timestamp: "23 05 2023 11:43:52" };

  function deliverTracking(path: string, token?: string) {
    return fetch(`${origin}/${path}/test-store`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { "x-api-key": token } : {}) },
      body: JSON.stringify(tracking),
    });
  }

  it.each(["tracking", "shiprocket"])("accepts authenticated tracking at /%s", async (path) => {
    mocks.handleShiprocket.mockResolvedValue({ outcome: "processed_tracking" });
    expect((await deliverTracking(path, "wrong")).status).toBe(401);
    expect((await deliverTracking(path)).status).toBe(401);
    expect(mocks.handleShiprocket).not.toHaveBeenCalled();

    const result = await deliverTracking(path, secret);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ success: true, data: { outcome: "processed_tracking" } });
    expect(mocks.resolve).toHaveBeenCalledWith("test-store", "SHIPROCKET");
    expect(mocks.handleShiprocket).toHaveBeenCalledTimes(1);
    expect(mocks.handleShiprocket).toHaveBeenCalledWith({ tenantId: "test-tenant", integrationId: "test-store", payload: tracking, verified: true, secretId: "secret-1" });
  });

  it("returns a retryable error for a temporary tracking/automation write failure", async () => {
    mocks.handleShiprocket.mockRejectedValueOnce(new Error("database temporarily unavailable"))
      .mockResolvedValueOnce({ outcome: "processed_tracking" });
    expect((await deliverTracking("tracking", secret)).status).toBe(503);
    expect((await deliverTracking("tracking", secret)).status).toBe(200);
  });
});
