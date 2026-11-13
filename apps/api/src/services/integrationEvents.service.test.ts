// Phase 3: e-commerce event handling — HMAC verification, topic → tag
// mapping, contact upsert + one-shot flow trigger.

import crypto from "node:crypto";
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { shopifyBindingProof } from "../lib/shopifyDomain";

const mocks = vi.hoisted(() => ({
  contactUpsert: vi.fn(),
  contactUpdate: vi.fn(),
  contactUpdateMany: vi.fn(),
  pausedConversation: vi.fn(),
  integrationUpdate: vi.fn(),
  integrationUpdateMany: vi.fn(),
  integrationFindFirst: vi.fn(),
  vaultFindFirst: vi.fn(),
  dispatchFlowTriggers: vi.fn(),
  decryptToken: vi.fn(),
  linkCreateMany: vi.fn(),
  flowFindMany: vi.fn(),
  flowRunCreateMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => {
  const tx = {
    contact: { upsert: mocks.contactUpsert, update: mocks.contactUpdate, updateMany: mocks.contactUpdateMany },
    conversation: { findFirst: mocks.pausedConversation },
    integration: {
      update: mocks.integrationUpdate,
      updateMany: mocks.integrationUpdateMany,
      findFirst: mocks.integrationFindFirst,
    },
    secretVaultEntry: { findFirst: mocks.vaultFindFirst },
    integrationObjectLink: { createMany: mocks.linkCreateMany },
    chatbotFlow: { findMany: mocks.flowFindMany },
    flowRun: { createMany: mocks.flowRunCreateMany },
  };
  return { prisma: { ...tx, $transaction: (work: (client: typeof tx) => unknown) => work(tx) } };
});
vi.mock("./flow/flowTrigger.service", () => ({
  dispatchFlowTriggers: mocks.dispatchFlowTriggers,
  MAX_RUNS_PER_EVENT: 5,
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptToken: mocks.decryptToken }));

import {
  verifyBase64Hmac,
  handleShopifyEvent,
  handleShiprocketTrackingEvent,
  handleWooEvent,
  wooOrderTrigger,
  resolveIntegrationForEvent,
  verifyWebhookToken,
} from "./integrationEvents.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.contactUpsert.mockResolvedValue({ id: "c-1", tags: [] });
  mocks.contactUpdate.mockResolvedValue({});
  mocks.contactUpdateMany.mockResolvedValue({ count: 1 });
  mocks.pausedConversation.mockResolvedValue(null);
  mocks.integrationUpdate.mockResolvedValue({});
  mocks.integrationUpdateMany.mockResolvedValue({ count: 1 });
  mocks.linkCreateMany.mockResolvedValue({ count: 1 });
  mocks.flowFindMany.mockImplementation(({ where }) => Promise.resolve([{ id: where.trigger }]));
  mocks.flowRunCreateMany.mockResolvedValue({ count: 1 });
  mocks.dispatchFlowTriggers.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllEnvs());

describe("verifyBase64Hmac", () => {
  const secret = "shpss_test_secret";
  const body = Buffer.from(JSON.stringify({ id: 1 }));
  const goodSig = crypto.createHmac("sha256", secret).update(body).digest("base64");

  it("accepts a valid signature", () => {
    expect(
      verifyBase64Hmac({ rawBody: body, signatureHeader: goodSig, secret }),
    ).toBe(true);
  });

  it("rejects a tampered body", () => {
    expect(
      verifyBase64Hmac({
        rawBody: Buffer.from("{}"),
        signatureHeader: goodSig,
        secret,
      }),
    ).toBe(false);
  });

  it("rejects when the header is missing", () => {
    expect(
      verifyBase64Hmac({ rawBody: body, signatureHeader: undefined, secret }),
    ).toBe(false);
  });
});

describe("verifyWebhookToken", () => {
  it("accepts only the exact Shiprocket x-api-key value", () => {
    expect(verifyWebhookToken({ tokenHeader: "track-secret", secret: "track-secret" })).toBe(
      true,
    );
    expect(verifyWebhookToken({ tokenHeader: "track-secrex", secret: "track-secret" })).toBe(
      false,
    );
    expect(verifyWebhookToken({ tokenHeader: undefined, secret: "track-secret" })).toBe(false);
  });
});

describe("handleShopifyEvent", () => {
  const base = { tenantId: "t1", integrationId: "int-1" };

  it("tags abandoned checkouts and fires the flow trigger once", async () => {
    const result = await handleShopifyEvent({
      ...base,
      topic: "checkouts/create",
      payload: {
        id: 42,
        abandoned_checkout_url: "https://shop/checkout/42",
        customer: { phone: "+91 99999-88888", first_name: "Asha", last_name: "K" },
        email: "asha@example.com",
      },
    });

    expect(result).toMatchObject({
      outcome: "processed",
      tag: "shopify-abandoned-cart",
      contactId: "c-1",
    });
    // Phone got normalized to E.164.
    expect(mocks.contactUpsert.mock.calls[0][0].where).toEqual({
      tenantId_phoneNumber: { tenantId: "t1", phoneNumber: "+919999988888" },
    });
    expect(mocks.dispatchFlowTriggers).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger: "tag_added",
        tag: "shopify-abandoned-cart",
        initialVars: expect.objectContaining({
          checkoutUrl: "https://shop/checkout/42",
        }),
      }),
    );
  });

  it("does NOT re-trigger when the tag is already on the contact", async () => {
    mocks.contactUpsert.mockResolvedValue({
      id: "c-1",
      tags: ["shopify-abandoned-cart"],
    });
    await handleShopifyEvent({
      ...base,
      topic: "checkouts/update",
      payload: { customer: { phone: "+919999988888" } },
    });
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
    expect(mocks.contactUpdate).not.toHaveBeenCalled();
  });

  it("skips events without a usable phone number", async () => {
    const result = await handleShopifyEvent({
      ...base,
      topic: "orders/create",
      payload: { email: "nophone@example.com" },
    });
    expect(result.outcome).toBe("skipped_no_phone");
    expect(mocks.contactUpsert).not.toHaveBeenCalled();
  });

  it("claims a signed order once per integration and dispatches subsequent orders for the same contact", async () => {
    const created = {
      ...base,
      secretId: "secret-version",
      topic: "orders/create",
      payload: { id: 123, phone: "+919999988888" },
    };
    mocks.linkCreateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });
    mocks.contactUpdateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    expect(await handleShopifyEvent(created)).toMatchObject({ outcome: "processed" });
    expect(await handleShopifyEvent(created)).toEqual({ outcome: "skipped_duplicate" });
    expect(await handleShopifyEvent({ ...created, payload: { ...created.payload, id: 124 } }))
      .toMatchObject({ outcome: "processed" });
    expect(mocks.contactUpsert).toHaveBeenCalledTimes(2);
    expect(mocks.linkCreateMany).toHaveBeenCalledWith({
      data: { tenantId: "t1", integrationId: "int-1", objectType: "shopify_order_created", localId: "123", remoteId: "123" },
      skipDuplicates: true,
    });
    expect(mocks.integrationUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "t1", secretId: "secret-version", status: "CONNECTED" }),
    }));
    const runs = mocks.flowRunCreateMany.mock.calls.flatMap(([call]) => call.data);
    expect(runs.map((run) => [run.flowId, JSON.parse(run.context).orderId]))
      .toEqual([["shopify_order_created", "123"], ["tag_added", "123"], ["shopify_order_created", "124"]]);
    expect(runs).toEqual(expect.arrayContaining([
      expect.objectContaining({ tenantId: "t1", contactId: "c-1", status: "WAITING", resumeAt: expect.any(Date) }),
    ]));
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });

  it("preserves a signed GraphQL order ID without JavaScript number truncation", async () => {
    const payload = { id: 9007199254740993, admin_graphql_api_id: "gid://shopify/Order/9007199254740993", phone: "+919999988888" };
    expect(await handleShopifyEvent({ ...base, topic: "orders/paid", payload })).toMatchObject({ outcome: "processed" });
    expect(mocks.linkCreateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ objectType: "shopify_order_paid", remoteId: "9007199254740993" }),
    }));
  });

  it("ignores unhandled topics", async () => {
    const result = await handleShopifyEvent({
      ...base,
      topic: "products/create",
      payload: {},
    });
    expect(result.outcome).toBe("skipped_unhandled_topic");
  });
});

describe("handleWooEvent", () => {
  const base = { tenantId: "t1", integrationId: "int-1" };

  it("maps order.created to woo-order", async () => {
    const result = await handleWooEvent({
      ...base,
      topic: "order.created",
      payload: {
        id: 7,
        status: "processing",
        billing: { phone: "919888877777", first_name: "Ravi" },
      },
    });
    expect(result).toMatchObject({ outcome: "processed", tag: "woo-order" });
    // A new order now starts "WooCommerce new order" flows too (ADR-085).
    expect(mocks.flowRunCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ flowId: "woo_order_created", contactId: "c-1", status: "WAITING" }),
        expect.objectContaining({ flowId: "tag_added", contactId: "c-1", context: expect.stringContaining('"triggerTag":"woo-order"') }),
      ],
    });
    expect(mocks.linkCreateMany).toHaveBeenCalledWith({
      data: { tenantId: base.tenantId, integrationId: base.integrationId, objectType: "woo_order_created", localId: "7", remoteId: "7" },
      skipDuplicates: true,
    });
  });

  it("starts order-completed flows once per order", async () => {
    mocks.contactUpdateMany.mockResolvedValueOnce({ count: 0 });
    await handleWooEvent({ ...base, topic: "order.updated", payload: { id: 7, status: "completed", billing: { phone: "+919888877777" } } });
    expect(mocks.flowRunCreateMany.mock.calls[0][0].data).toEqual([expect.objectContaining({ flowId: "woo_order_completed" })]);
    mocks.contactUpdateMany.mockResolvedValueOnce({ count: 0 });
    mocks.linkCreateMany.mockResolvedValueOnce({ count: 0 });
    await handleWooEvent({ ...base, topic: "order.updated", payload: { id: 7, status: "completed", billing: { phone: "+919888877777" } } });
    expect(mocks.flowRunCreateMany).toHaveBeenCalledTimes(1);
  });

  it("does not start order flows for other status updates", async () => {
    mocks.contactUpdateMany.mockResolvedValueOnce({ count: 0 });
    await handleWooEvent({ ...base, topic: "order.updated", payload: { id: 7, status: "processing", billing: { phone: "+919888877777" } } });
    expect(mocks.linkCreateMany).not.toHaveBeenCalled();
    expect(mocks.flowRunCreateMany).not.toHaveBeenCalled();
  });

  it("refines updated orders by status", async () => {
    const result = await handleWooEvent({
      ...base,
      topic: "order.updated",
      payload: { status: "completed", billing: { phone: "+919888877777" } },
    });
    expect(result.tag).toBe("woo-order-completed");
  });

  it("does not schedule another run when the same contact already has the tag", async () => {
    mocks.contactUpdateMany.mockResolvedValueOnce({ count: 0 });
    mocks.linkCreateMany.mockResolvedValueOnce({ count: 0 }); // order already handled
    const result = await handleWooEvent({
      ...base,
      topic: "order.updated",
      payload: { id: 7, status: "completed", billing: { phone: "+919888877777" } },
    });
    expect(result.outcome).toBe("processed");
    expect(mocks.flowRunCreateMany).not.toHaveBeenCalled();
  });

  it("records the WooCommerce tag without scheduling a paused chatbot", async () => {
    mocks.pausedConversation.mockResolvedValueOnce({ id: "paused-thread" });
    const result = await handleWooEvent({
      ...base,
      topic: "order.created",
      payload: { id: 7, billing: { phone: "+919888877777" } },
    });
    expect(result.outcome).toBe("processed");
    expect(mocks.contactUpdateMany).toHaveBeenCalledOnce();
    expect(mocks.flowRunCreateMany).not.toHaveBeenCalled();
  });

  it("ignores non-order topics", async () => {
    const result = await handleWooEvent({
      ...base,
      topic: "product.updated",
      payload: {},
    });
    expect(result.outcome).toBe("skipped_unhandled_topic");
  });
});

describe("handleShiprocketTrackingEvent", () => {
  const base = { tenantId: "t1", integrationId: "int-sr" };

  it("stores a normalized latest tracking event on the tenant connection", async () => {
    mocks.integrationFindFirst.mockResolvedValue({
      config: { channelName: "Primary" },
    });
    const result = await handleShiprocketTrackingEvent({
      ...base,
      payload: {
        awb: "19041424751540",
        courier_name: "Delhivery Surface",
        current_status: "IN TRANSIT",
        shipment_status: "IN TRANSIT",
        order_id: "1373900_150876814",
        sr_order_id: 348456385,
        current_timestamp: "23 05 2023 11:43:52",
      },
    });

    expect(result).toEqual({
      outcome: "processed_tracking",
      awb: "19041424751540",
      orderId: "1373900_150876814",
      shipmentStatus: "IN TRANSIT",
    });
    expect(mocks.integrationUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "int-sr",
          tenantId: "t1",
          provider: "SHIPROCKET",
        }),
        data: expect.objectContaining({
          config: expect.objectContaining({
            channelName: "Primary",
            lastTrackingEvent: expect.objectContaining({
              awb: "19041424751540",
              shipmentStatus: "IN TRANSIT",
            }),
          }),
        }),
      }),
    );
  });

  it("rejects incomplete payloads without touching the database", async () => {
    const result = await handleShiprocketTrackingEvent({
      ...base,
      payload: { awb: "19041424751540" },
    });
    expect(result.outcome).toBe("skipped_invalid_payload");
    expect(mocks.integrationFindFirst).not.toHaveBeenCalled();
    expect(mocks.integrationUpdateMany).not.toHaveBeenCalled();
  });

  it("keeps inactive or cross-tenant integrations untouched", async () => {
    mocks.integrationFindFirst.mockResolvedValue(null);
    const result = await handleShiprocketTrackingEvent({
      ...base,
      payload: {
        awb: "19041424751540",
        order_id: "order-1",
        shipment_status: "DELIVERED",
      },
    });
    expect(result.outcome).toBe("skipped_integration_inactive");
    expect(mocks.integrationUpdateMany).not.toHaveBeenCalled();
  });
});

describe("resolveIntegrationForEvent", () => {
  it("resolves the integration and decrypts its webhook secret", async () => {
    mocks.integrationFindFirst.mockResolvedValue({
      id: "int-1",
      tenantId: "t1",
      provider: "SHOPIFY",
      secretId: "sec-1",
    });
    mocks.vaultFindFirst.mockResolvedValue({ ciphertext: "v1:blob" });
    mocks.decryptToken.mockReturnValue("whsec");

    const resolved = await resolveIntegrationForEvent("int-1", "SHOPIFY");
    expect(resolved).toEqual({
      id: "int-1",
      tenantId: "t1",
      provider: "SHOPIFY",
      webhookSecret: "whsec",
      secretId: "sec-1",
    });
  });

  it("uses app HMAC only with an OAuth shop proof issued for the integration tenant", async () => {
    const secret = "test-shopify-app-key";
    const shopDomain = "verified-store.myshopify.com";
    const accessToken = "test-shopify-offline-token";
    vi.stubEnv("SHOPIFY_CLIENT_SECRET", secret);
    mocks.integrationFindFirst.mockResolvedValue({
      id: "int-1", tenantId: "t1", provider: "SHOPIFY", secretId: "sec-1", authMethod: "OAUTH",
      config: { shopDomain: "forged.myshopify.com" },
    });
    mocks.vaultFindFirst.mockResolvedValue({ ciphertext: "encrypted" });
    mocks.decryptToken
      .mockReturnValueOnce(JSON.stringify({ accessToken, shopDomain }))
      .mockReturnValueOnce(JSON.stringify({
        accessToken, shopDomain, shopifyProof: shopifyBindingProof(secret, "foreign-tenant", shopDomain, accessToken),
      }))
      .mockReturnValueOnce(JSON.stringify({
        accessToken, shopDomain, shopifyProof: shopifyBindingProof(secret, "t1", shopDomain, accessToken),
      }));
    expect(await resolveIntegrationForEvent("int-1", "SHOPIFY")).toMatchObject({ webhookSecret: null });
    expect(await resolveIntegrationForEvent("int-1", "SHOPIFY")).toMatchObject({ webhookSecret: null });
    expect(await resolveIntegrationForEvent("int-1", "SHOPIFY")).toMatchObject({ webhookSecret: secret, shopDomain });
    expect(mocks.vaultFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "sec-1", tenantId: "t1", status: "ACTIVE" }),
    }));
  });

  it("returns null for unknown or inactive integrations", async () => {
    mocks.integrationFindFirst.mockResolvedValue(null);
    expect(await resolveIntegrationForEvent("nope", "SHOPIFY")).toBeNull();
  });
});

describe("WooCommerce order triggers", () => {
  it("maps new and completed orders only", () => {
    expect(wooOrderTrigger("order.created", "pending")).toBe("woo_order_created");
    expect(wooOrderTrigger("order.updated", "completed")).toBe("woo_order_completed");
    expect(wooOrderTrigger("order.updated", "processing")).toBeUndefined();
    expect(wooOrderTrigger("product.updated", "")).toBeUndefined();
  });
});
