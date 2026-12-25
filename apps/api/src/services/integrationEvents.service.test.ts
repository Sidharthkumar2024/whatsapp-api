// Phase 3: e-commerce event handling — HMAC verification, topic → tag
// mapping, contact upsert + one-shot flow trigger.

vi.mock("./planIntegrationAccess.service", () => ({ assertIntegrationDispatchAllowed: vi.fn(async () => undefined), assertOwnedIntegrationDispatchAllowed: vi.fn(async () => undefined) }));

import crypto from "node:crypto";
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { shopifyBindingProof } from "../lib/shopifyDomain";

const mocks = vi.hoisted(() => ({
  contactUpsert: vi.fn(),
  contactFindFirst: vi.fn(),
  contactUpdateMany: vi.fn(),
  pausedConversation: vi.fn(),
  integrationUpdateMany: vi.fn(),
  integrationFindFirst: vi.fn(),
  vaultFindFirst: vi.fn(),
  vaultUpdateMany: vi.fn(),
  dispatchFlowTriggers: vi.fn(),
  decryptToken: vi.fn(),
  encryptToken: vi.fn(),
  linkCreateMany: vi.fn(),
  linkFindFirst: vi.fn(),
  flowFindMany: vi.fn(),
  flowRunCreateMany: vi.fn(),
  recordStoreEvent: vi.fn(),
  enqueueBusinessAlert: vi.fn(),
  queueShipmentStatus: vi.fn(), rememberOrder: vi.fn(),
  reminderRuleFindMany: vi.fn(),
  reminderEventCreateMany: vi.fn(),
  reminderEventUpdateMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => {
  const tx = {
    contact: { upsert: mocks.contactUpsert, findFirst: mocks.contactFindFirst, updateMany: mocks.contactUpdateMany },
    conversation: { findFirst: mocks.pausedConversation },
    integration: {
      updateMany: mocks.integrationUpdateMany,
      findFirst: mocks.integrationFindFirst,
    },
    secretVaultEntry: { findFirst: mocks.vaultFindFirst, updateMany: mocks.vaultUpdateMany },
    integrationObjectLink: { createMany: mocks.linkCreateMany, findFirst: mocks.linkFindFirst },
    reminderRule: { findMany: mocks.reminderRuleFindMany },
    reminderEvent: { createMany: mocks.reminderEventCreateMany, updateMany: mocks.reminderEventUpdateMany },
    chatbotFlow: { findMany: mocks.flowFindMany },
    flowRun: { createMany: mocks.flowRunCreateMany },
  };
  return { prisma: { ...tx, $transaction: (work: (client: typeof tx) => unknown) => work(tx) } };
});
vi.mock("./flow/flowTrigger.service", () => ({
  dispatchFlowTriggers: mocks.dispatchFlowTriggers,
  MAX_RUNS_PER_EVENT: 5,
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptToken: mocks.decryptToken, encryptToken: mocks.encryptToken }));
vi.mock("./reminderEvents.service", async (original) => ({
  ...await original<typeof import("./reminderEvents.service")>(), recordStoreEvent: mocks.recordStoreEvent,
}));
vi.mock("./businessWhatsAppAlerts.service", () => ({ enqueueBusinessWhatsAppAlert: mocks.enqueueBusinessAlert }));
vi.mock("./shiprocketShipment.service", () => ({ queueShiprocketShipmentStatus: mocks.queueShipmentStatus, rememberStoreOrderCustomer: mocks.rememberOrder }));

import {
  verifyBase64Hmac,
  handleShopifyEvent,
  handleShiprocketTrackingEvent,
  handleWooEvent,
  wooOrderTrigger,
  resolveIntegrationForEvent,
  verifyWebhookToken,
  verifyShopifyCheckoutRecovery,
  shopifyAdminQuery,
} from "./integrationEvents.service";
import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.contactUpsert.mockResolvedValue({ id: "c-1", tags: [] });
  mocks.contactFindFirst.mockResolvedValue({ id: "c-1" });
  mocks.contactUpdateMany.mockResolvedValue({ count: 1 });
  mocks.pausedConversation.mockResolvedValue(null);
  mocks.integrationUpdateMany.mockReset().mockResolvedValue({ count: 1 });
  mocks.vaultUpdateMany.mockResolvedValue({ count: 1 });
  mocks.encryptToken.mockReturnValue("updated-ciphertext");
  mocks.linkCreateMany.mockResolvedValue({ count: 1 });
  mocks.linkFindFirst.mockResolvedValue(null);
  mocks.reminderRuleFindMany.mockResolvedValue([{ config: { event: "cart_abandoned", offsetsMinutes: [60], stopOnEvents: ["order_placed"] } }]);
  mocks.flowFindMany.mockImplementation(({ where }) => Promise.resolve([{ id: where.trigger }]));
  mocks.flowRunCreateMany.mockResolvedValue({ count: 1 });
  mocks.dispatchFlowTriggers.mockResolvedValue(undefined);
  mocks.queueShipmentStatus.mockResolvedValue({ outcome: "unbound_shipment", scheduled: 0 });
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const checkout = {
  token: "example-checkout-token",
  created_at: "2026-01-08T08:00:00.000Z",
  updated_at: "2026-01-08T08:15:00.000Z",
  abandoned_checkout_url: "https://shop.example/123/checkouts/ac/cart-42/recover?key=sample",
  customer: { phone: "+91 99999-88888" },
};
const checkoutHash = crypto.createHash("sha256").update(checkout.token).digest("hex");

describe("Shopify final request boundary", () => {
  const oauth = { tenantId: "tenant-a", integrationId: "shopify-a", domain: "own-store.myshopify.com", accessToken: "fixture-only" };
  it("rejects a current plan/ownership denial before the caller marks submission or fetch writes", async () => {
    const denied = Object.assign(new Error("Connection unavailable"), { statusCode: 403 });
    vi.mocked(assertOwnedIntegrationDispatchAllowed).mockRejectedValueOnce(denied);
    const beforeRequest = vi.fn(async () => undefined); const provider = vi.fn(); vi.stubGlobal("fetch", provider);
    await expect(shopifyAdminQuery(oauth, "mutation Test", {}, AbortSignal.timeout(1000), beforeRequest)).rejects.toBe(denied);
    expect(beforeRequest).not.toHaveBeenCalled(); expect(provider).not.toHaveBeenCalled();
  });
  it("does not contact Shopify when the caller's final permissions or OAuth generation changed", async () => {
    const denied = new Error("Original operator or store generation changed");
    const beforeRequest = vi.fn(async () => { throw denied; }); const provider = vi.fn(); vi.stubGlobal("fetch", provider);
    await expect(shopifyAdminQuery(oauth, "mutation Test", {}, AbortSignal.timeout(1000), beforeRequest)).rejects.toBe(denied);
    expect(beforeRequest).toHaveBeenCalledOnce(); expect(provider).not.toHaveBeenCalled();
  });
  it("runs the final callback before the provider boundary and retains an uncertain network failure", async () => {
    const events: string[] = [];
    const beforeRequest = vi.fn(async () => { events.push("submitted"); });
    const network = new Error("Connection interrupted after request");
    vi.stubGlobal("fetch", vi.fn(async () => { events.push("provider"); throw network; }));
    await expect(shopifyAdminQuery(oauth, "mutation Test", {}, AbortSignal.timeout(1000), beforeRequest)).rejects.toBe(network);
    expect(events).toEqual(["submitted", "provider"]);
    expect(assertOwnedIntegrationDispatchAllowed).toHaveBeenCalledWith("tenant-a", "shopify-a", "SHOPIFY");
  });
});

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

  it("keeps a current Shopify webhook as a pending recovery candidate without tagging or sending", async () => {
    const result = await handleShopifyEvent({
      ...base,
      topic: "checkouts/create",
      payload: checkout,
    });

    expect(result).toMatchObject({
      outcome: "processed",
      contactId: "c-1",
    });
    expect(mocks.contactFindFirst.mock.calls[0][0].where).toEqual({
      tenantId: "t1", phoneNumber: "+919999988888", optedOut: false, optedInAt: { not: null },
    });
    expect(mocks.contactUpsert).not.toHaveBeenCalled();
    expect(mocks.contactUpdateMany).not.toHaveBeenCalled();
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
    expect(mocks.flowRunCreateMany).not.toHaveBeenCalled();
  });

  it("invalidates the previous recipient when a newer checkout update has no opted-in contact", async () => {
    mocks.contactFindFirst.mockResolvedValueOnce(null);
    await handleShopifyEvent({
      ...base,
      topic: "checkouts/update",
      payload: checkout,
    });
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
    expect(mocks.reminderEventCreateMany).not.toHaveBeenCalled();
    expect(mocks.reminderEventUpdateMany).toHaveBeenCalledWith({
      where: { tenantId: "t1", name: "cart_abandoned", externalId: `shopify-checkout:int-1:${checkoutHash}`, source: "SHOPIFY", occurredAt: { lt: new Date(checkout.updated_at) } },
      data: { occurredAt: new Date(checkout.updated_at), data: {} },
    });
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
    // eslint-disable-next-line @typescript-eslint/no-loss-of-precision -- the lost precision is what this test covers
    const payload = { id: 9007199254740993, admin_graphql_api_id: "gid://shopify/Order/9007199254740993", phone: "+919999988888" };
    expect(await handleShopifyEvent({ ...base, topic: "orders/paid", payload })).toMatchObject({ outcome: "processed" });
    expect(mocks.linkCreateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ objectType: "shopify_order_paid", remoteId: "9007199254740993" }),
    }));
  });

  it("runs a fully fulfilled order once for an opted-in contact and keeps paused chats paused", async () => {
    const fulfilled = { ...base, topic: "orders/fulfilled", payload: { id: 123, phone: "+919999988888", fulfillment_status: "fulfilled" } };
    mocks.linkCreateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await handleShopifyEvent(fulfilled)).toMatchObject({ outcome: "processed", tag: "shopify-order-fulfilled" });
    expect(await handleShopifyEvent(fulfilled)).toEqual({ outcome: "skipped_duplicate" });
    mocks.pausedConversation.mockResolvedValueOnce({ id: "paused" });
    await handleShopifyEvent({ ...fulfilled, payload: { ...fulfilled.payload, id: 124 } });
    expect(mocks.flowRunCreateMany).toHaveBeenCalledTimes(1);
    expect(mocks.flowRunCreateMany).toHaveBeenCalledWith({ data: expect.arrayContaining([
      expect.objectContaining({ tenantId: "t1", contactId: "c-1", flowId: "shopify_order_fulfilled" }),
    ]) });
    expect(mocks.contactFindFirst).toHaveBeenCalledWith({
      where: { tenantId: "t1", phoneNumber: "+919999988888", optedOut: false, optedInAt: { not: null } }, select: { id: true },
    });
    expect(mocks.contactUpsert).not.toHaveBeenCalled();
  });

  it("does not dispatch partially fulfilled orders or fulfillment alerts to an unconsented contact", async () => {
    const order = { ...base, topic: "orders/fulfilled", payload: { id: 123, phone: "+919999988888", fulfillment_status: "partial" } };
    expect(await handleShopifyEvent(order)).toEqual({ outcome: "skipped_invalid_payload" });
    mocks.contactFindFirst.mockResolvedValueOnce(null);
    expect(await handleShopifyEvent({ ...order, payload: { ...order.payload, fulfillment_status: "fulfilled" } }))
      .toEqual({ outcome: "skipped_no_consent" });
    expect(mocks.linkCreateMany).not.toHaveBeenCalled();
    expect(mocks.flowRunCreateMany).not.toHaveBeenCalled();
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

describe("Shopify payment failure", () => {
  const orderId = "820982911946154508";
  const transactionId = "120560818172775265";
  const gid = `gid://shopify/OrderTransaction/${transactionId}`;
  const shop = "payment-test.myshopify.com";
  const appSecret = "app-test-secret";
  const event = {
    tenantId: "t1", integrationId: "int-1", secretId: "vault-1", topic: "order_transactions/create",
    payload: { admin_graphql_api_id: gid, kind: "authorization", status: "failure", phone: "+12025550102" },
  };
  const order = {
    id: `gid://shopify/Order/${orderId}`, name: "#1001", fullyPaid: false, cancelledAt: null,
    phone: null, billingAddress: { phone: "+919999988888" }, shippingAddress: null,
  };
  const transaction = {
    id: gid, kind: "AUTHORIZATION", status: "FAILURE", errorCode: "CARD_DECLINED",
    amountSet: { presentmentMoney: { amount: "1200.50", currencyCode: "INR" } }, order,
  };

  beforeEach(() => {
    vi.stubEnv("SHOPIFY_CLIENT_SECRET", appSecret);
    vi.stubEnv("SHOPIFY_CLIENT_ID", "app-test-id");
    mocks.integrationFindFirst.mockResolvedValue({ secretId: "vault-1" });
    mocks.vaultFindFirst.mockResolvedValue({ ciphertext: "cipher" });
    mocks.decryptToken.mockReturnValue(JSON.stringify({
      accessToken: "test-token", shopDomain: shop, shopifyProof: shopifyBindingProof(appSecret, "t1", shop, "test-token"),
    }));
  });

  function shopifyResponse(node: typeof transaction | null = transaction) {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { node } }) });
    vi.stubGlobal("fetch", request);
    return request;
  }

  it("uses the verified store and full transaction GID to resolve the recipient and dispatch once", async () => {
    const request = shopifyResponse();
    expect(await handleShopifyEvent(event)).toMatchObject({ outcome: "processed", tag: "shopify-payment-failed" });
    expect(request).toHaveBeenCalledWith(`https://${shop}/admin/api/2026-10/graphql.json`, expect.objectContaining({ redirect: "error" }));
    expect(JSON.parse(request.mock.calls[0][1].body).variables).toEqual({ id: gid });
    expect(mocks.integrationFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "int-1", tenantId: "t1", secretId: "vault-1", authMethod: "OAUTH" }),
    }));
    expect(mocks.contactFindFirst).toHaveBeenCalledWith({
      where: { tenantId: "t1", phoneNumber: "+919999988888", optedOut: false, optedInAt: { not: null } }, select: { id: true },
    });
    expect(mocks.linkCreateMany).toHaveBeenCalledWith({
      data: { tenantId: "t1", integrationId: "int-1", objectType: "shopify_payment_failed", remoteId: transactionId, localId: transactionId },
      skipDuplicates: true,
    });
    const [{ data: [run] }] = mocks.flowRunCreateMany.mock.calls[0];
    expect(run).toMatchObject({ contactId: "c-1", tenantId: "t1", flowId: "shopify_payment_failed" });
    expect(JSON.parse(run.context)).toEqual({
      shopifyTopic: "order_transactions/create", orderId, orderName: "#1001", transactionId,
      transactionKind: "authorization", transactionStatus: "failure", errorCode: "CARD_DECLINED",
      total: "1200.50", currency: "INR", integrationTag: "shopify-payment-failed",
    });
    mocks.linkFindFirst.mockResolvedValueOnce({ id: "prior-receipt" });
    expect(await handleShopifyEvent(event)).toEqual({ outcome: "skipped_duplicate" });
    expect(request).toHaveBeenCalledTimes(1);
    expect(mocks.recordStoreEvent).not.toHaveBeenCalled();
  });

  it.each([{ kind: "refund", status: "failure" }, { kind: "sale", status: "pending" }, { kind: "void", status: "error" }])(
    "skips unrelated transaction kind/status %o before provider lookup", async (fields) => {
      const request = shopifyResponse();
      expect(await handleShopifyEvent({ ...event, payload: { ...event.payload, ...fields } }))
        .toEqual({ outcome: "skipped_unhandled_topic" });
      expect(request).not.toHaveBeenCalled();
    },
  );

  it("drops mismatched or already paid transactions and a concurrently recorded payment", async () => {
    shopifyResponse({ ...transaction, id: "gid://shopify/OrderTransaction/5" });
    expect(await handleShopifyEvent(event)).toEqual({ outcome: "skipped_invalid_payload" });
    shopifyResponse({ ...transaction, order: { ...order, fullyPaid: true } });
    expect(await handleShopifyEvent(event)).toEqual({ outcome: "skipped_invalid_payload" });
    shopifyResponse();
    mocks.linkFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "paid-receipt" });
    expect(await handleShopifyEvent(event)).toEqual({ outcome: "skipped_invalid_payload" });
    expect(mocks.linkFindFirst).toHaveBeenLastCalledWith({
      where: { tenantId: "t1", integrationId: "int-1", objectType: "shopify_order_paid", remoteId: orderId }, select: { id: true },
    });
    expect(mocks.linkCreateMany).not.toHaveBeenCalled();
    expect(mocks.flowRunCreateMany).not.toHaveBeenCalled();
  });

  it("rejects unbound credentials, provider errors and contacts without consent", async () => {
    const request = shopifyResponse();
    mocks.decryptToken.mockReturnValueOnce(JSON.stringify({ accessToken: "token", shopDomain: "unbound.myshopify.com" }));
    expect(await handleShopifyEvent(event)).toEqual({ outcome: "skipped_integration_inactive" });
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce({ ok: false });
    await expect(handleShopifyEvent(event)).rejects.toThrow("Shopify payment verification failed.");
    mocks.contactFindFirst.mockResolvedValueOnce(null);
    expect(await handleShopifyEvent(event)).toEqual({ outcome: "skipped_no_consent" });
    expect(mocks.linkCreateMany).not.toHaveBeenCalled();
    expect(mocks.flowRunCreateMany).not.toHaveBeenCalled();
  });

  it("rotates expired offline credentials under the exact integration and tenant vault entry", async () => {
    const expiredAt = new Date(Date.now() - 1_000);
    const token = "new-access-token";
    mocks.integrationFindFirst.mockResolvedValueOnce({ secretId: "vault-1", tokenExpiresAt: expiredAt });
    mocks.decryptToken.mockReturnValueOnce(JSON.stringify({
      accessToken: "old-token", refreshToken: "old-refresh-token", shopDomain: shop,
      shopifyProof: shopifyBindingProof(appSecret, "t1", shop, "old-token"),
    }));
    const request = shopifyResponse();
    request.mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: token, refresh_token: "new-refresh-token", expires_in: 3600 }) });
    expect(await handleShopifyEvent(event)).toMatchObject({ outcome: "processed" });
    const [refresh, query] = request.mock.calls;
    expect(refresh[0]).toBe(`https://${shop}/admin/oauth/access_token`);
    expect(Object.fromEntries(refresh[1].body)).toEqual({
      grant_type: "refresh_token", client_id: "app-test-id", client_secret: appSecret, refresh_token: "old-refresh-token",
    });
    expect(refresh[1].redirect).toBe("error");
    expect(query[1].headers["X-Shopify-Access-Token"]).toBe(token);
    expect(refresh[1].signal).toBe(query[1].signal);
    expect(mocks.integrationUpdateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: "int-1", tenantId: "t1", secretId: "vault-1", tokenExpiresAt: expiredAt }),
      data: { tokenExpiresAt: expiredAt },
    });
    expect(mocks.vaultUpdateMany).toHaveBeenCalledWith({
      where: { id: "vault-1", tenantId: "t1", status: "ACTIVE", ciphertext: "cipher" },
      data: { ciphertext: "updated-ciphertext", last4: "oken", lastRotatedAt: expect.any(Date) },
    });
    expect(JSON.parse(mocks.encryptToken.mock.calls[0][0])).toMatchObject({
      accessToken: token, refreshToken: "new-refresh-token", shopDomain: shop,
      shopifyProof: shopifyBindingProof(appSecret, "t1", shop, token),
    });
  });

  it("uses the current token if another worker already refreshed it", async () => {
    mocks.integrationFindFirst
      .mockResolvedValueOnce({ secretId: "vault-1", tokenExpiresAt: new Date(Date.now() - 1_000) })
      .mockResolvedValueOnce({ secretId: "vault-1", tokenExpiresAt: new Date(Date.now() + 3_600_000) });
    mocks.decryptToken.mockReturnValueOnce(JSON.stringify({
      accessToken: "old-token", refreshToken: "old-refresh-token", shopDomain: shop,
      shopifyProof: shopifyBindingProof(appSecret, "t1", shop, "old-token"),
    }));
    mocks.integrationUpdateMany.mockResolvedValueOnce({ count: 0 });
    const request = shopifyResponse();
    expect(await handleShopifyEvent(event)).toMatchObject({ outcome: "processed" });
    expect(mocks.vaultUpdateMany).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1].headers["X-Shopify-Access-Token"]).toBe("test-token");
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

  it.each(["a".repeat(181), Number.MAX_SAFE_INTEGER + 1, "AWB\nforged"])("does not truncate or round a shipment identity (%s)", async awb => {
    expect((await handleShiprocketTrackingEvent({ ...base, payload: { awb, order_id: "order-1", shipment_status: "DELIVERED" }, verified: true })).outcome).toBe("skipped_invalid_payload");
    expect(mocks.queueShipmentStatus).not.toHaveBeenCalled();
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

describe("business WhatsApp alerts for verified commerce events", () => {
  const integration = { tenantId: "t1", integrationId: "store-1", secretId: "secret-1" };

  it("alerts for a Shopify order with no customer phone only on an active connection", async () => {
    const args = { ...integration, topic: "orders/create", payload: { id: 42 } };
    await expect(handleShopifyEvent(args)).resolves.toEqual({ outcome: "skipped_no_phone" });
    expect(mocks.enqueueBusinessAlert).toHaveBeenCalledWith({
      tenantId: "t1", eventType: "SHOPIFY_ORDER", referenceId: "store-1:42", details: "Shopify order #42",
    });
    expect(mocks.contactUpsert).not.toHaveBeenCalled();

    mocks.integrationUpdateMany.mockResolvedValueOnce({ count: 0 });
    await expect(handleShopifyEvent(args)).resolves.toEqual({ outcome: "skipped_integration_inactive" });
    expect(mocks.enqueueBusinessAlert).toHaveBeenCalledTimes(1);
  });

  it("alerts for a verified WooCommerce order with no customer phone", async () => {
    const args = { ...integration, topic: "order.created", payload: { id: 42 } };
    await handleWooEvent(args);
    expect(mocks.enqueueBusinessAlert).not.toHaveBeenCalled();

    await handleWooEvent({ ...args, verified: true });
    expect(mocks.enqueueBusinessAlert).toHaveBeenCalledWith({
      tenantId: "t1", eventType: "WOOCOMMERCE_ORDER", referenceId: "store-1:42", details: "WooCommerce order #42",
    });
    expect(mocks.contactUpsert).not.toHaveBeenCalled();
  });

  it("normalizes shipment states for deduplication and ignores unauthenticated tracking", async () => {
    mocks.integrationFindFirst.mockResolvedValue({ config: {} });
    const args = { ...integration, payload: { awb: "abc", order_id: "42", shipment_status: "IN TRANSIT" } };
    await handleShiprocketTrackingEvent(args);
    expect(mocks.enqueueBusinessAlert).not.toHaveBeenCalled();

    await handleShiprocketTrackingEvent({ ...args, verified: true });
    await handleShiprocketTrackingEvent({
      ...args, verified: true, payload: { ...args.payload, awb: "ABC", shipment_status: "in  transit" },
    });
    expect(mocks.enqueueBusinessAlert.mock.calls.map(([alert]) => alert.referenceId)).toEqual([
      'store-1:["ABC","in transit"]', 'store-1:["ABC","in transit"]',
    ]);
    expect(mocks.integrationUpdateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "t1", id: "store-1", secretId: "secret-1" }),
    }));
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

describe("reminder events from stores (ADR-090)", () => {
  const base = { tenantId: "t1", integrationId: "int-1" };

  it("keeps one candidate per store and token, with updates accepted only when newer", async () => {
    await handleShopifyEvent({
      ...base, topic: "checkouts/create",
      payload: { ...checkout, total_price: "1499.00", currency: "INR" },
    });
    const row = {
      tenantId: "t1", contactId: "c-1", name: "cart_abandoned", externalId: `shopify-checkout:int-1:${checkoutHash}`,
      occurredAt: new Date(checkout.updated_at), source: "SHOPIFY",
      data: { checkout_url: checkout.abandoned_checkout_url, checkout_created_at: checkout.created_at,
        checkout_token: checkoutHash, integration_id: "int-1", cart_total: "1499.00 INR" },
    };
    expect(mocks.reminderEventCreateMany).toHaveBeenCalledWith({ data: [row], skipDuplicates: true });
    expect(mocks.reminderEventUpdateMany).toHaveBeenCalledWith({
      where: { tenantId: row.tenantId, name: row.name, externalId: row.externalId, source: row.source, occurredAt: { lt: row.occurredAt } },
      data: { contactId: row.contactId, occurredAt: row.occurredAt, data: row.data },
    });
  });

  it("records exact checkout completion for an order or closed checkout even without a phone", async () => {
    const result = await handleShopifyEvent({ ...base, topic: "orders/paid", payload: { id: 123, checkout_token: checkout.token } });
    expect(result.outcome).toBe("skipped_no_phone");
    await handleShopifyEvent({ ...base, topic: "checkouts/update", payload: { token: checkout.token, completed_at: checkout.updated_at } });
    expect(mocks.linkCreateMany).toHaveBeenCalledTimes(2);
    expect(mocks.linkCreateMany).toHaveBeenNthCalledWith(1, {
      data: { ...base, objectType: "shopify_checkout_completed", localId: checkoutHash, remoteId: checkoutHash }, skipDuplicates: true,
    });
    expect(mocks.reminderEventCreateMany).not.toHaveBeenCalled();
  });

  it("namespaces orders by integration and provides the exact checkout token when present", async () => {
    await handleShopifyEvent({ ...base, topic: "orders/create", payload: { id: 123, checkout_token: checkout.token, phone: "+919999988888" } });
    expect(mocks.recordStoreEvent).toHaveBeenCalledWith(expect.objectContaining({
      name: "order_placed", externalId: "shopify-order:int-1:123", contactId: "c-1",
      data: expect.objectContaining({ integration_id: "int-1", checkout_token: checkoutHash }),
    }));
  });

  it("skips checkouts without a stable token and unrelated paid orders", async () => {
    await handleShopifyEvent({ ...base, topic: "checkouts/update", payload: { customer: { phone: "+919999988888" } } });
    mocks.linkCreateMany.mockResolvedValueOnce({ count: 1 });
    await handleShopifyEvent({ ...base, topic: "orders/paid", payload: { id: 123, phone: "+919999988888" } });
    expect(mocks.recordStoreEvent).not.toHaveBeenCalled();
  });

  it("records a new WooCommerce order", async () => {
    mocks.linkCreateMany.mockResolvedValueOnce({ count: 1 });
    await handleWooEvent({ ...base, topic: "order.created", payload: { id: 77, number: "77", status: "processing", total: "999", billing: { phone: "+919999988888" } } });
    expect(mocks.recordStoreEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "order_placed", externalId: "woo-order:int-1:77", source: "WOOCOMMERCE" }));
  });
  it("records completed WooCommerce orders for follow-up with a stable store-scoped ID", async () => {
    const payload = { id: 77, number: "WEB-77", status: "completed", total: "999", billing: { phone: "+919999988888" } };
    await handleWooEvent({ ...base, topic: "order.updated", payload });
    expect(mocks.recordStoreEvent).toHaveBeenCalledWith(expect.objectContaining({
      name: "woo_order_completed",
      externalId: "woo-order:int-1:77",
      source: "WOOCOMMERCE",
      data: { order_name: "WEB-77", order_total: "999" },
    }));
  });

  it("does not record review events for cancelled orders or inactive stores", async () => {
    const payload = { id: 77, status: "cancelled", billing: { phone: "+919999988888" } };
    await handleWooEvent({ ...base, topic: "order.updated", payload });
    mocks.integrationUpdateMany.mockResolvedValueOnce({ count: 0 });
    await handleWooEvent({ ...base, topic: "order.updated", payload: { ...payload, status: "completed" } });
    expect(mocks.recordStoreEvent).not.toHaveBeenCalled();
  });

});

describe("Shopify recovery confirmation", () => {
  const domain = "verified-shop.myshopify.com";
  const secret = "shopify-app-secret";
  const accessToken = "test-access-token";
  const target = { tenantId: "t1", integrationId: "int-1", checkoutToken: checkoutHash,
    checkoutUrl: checkout.abandoned_checkout_url, checkoutCreatedAt: checkout.created_at, expectedPhone: "+919999988888" };
  const confirmedUrl = "https://my-shop.example/123/checkouts/ac/cart-42/recover?key=confirmed";
  const response = (nodes: Array<Record<string, unknown>>, endCursor: string | null = null) => Response.json({ data: { abandonedCheckouts: {
    nodes: nodes.map((node) => ({ billingAddress: { phone: target.expectedPhone }, shippingAddress: null, ...node })),
    pageInfo: { hasNextPage: !!endCursor, endCursor },
  } } });

  beforeEach(() => {
    vi.stubEnv("SHOPIFY_CLIENT_SECRET", secret);
    mocks.integrationFindFirst.mockResolvedValue({ secretId: "secret" });
    mocks.vaultFindFirst.mockResolvedValue({ ciphertext: "encrypted" });
    mocks.decryptToken.mockReturnValue(JSON.stringify({ shopDomain: domain, accessToken,
      shopifyProof: shopifyBindingProof(secret, target.tenantId, domain, accessToken) }));
  });

  it("uses only the exact open checkout from the verified Shopify connection and returns its current URL", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response([{ abandonedCheckoutUrl: confirmedUrl.replace("cart-42", "unrelated"), completedAt: null, updatedAt: checkout.updated_at }], "next"))
      .mockResolvedValueOnce(response([{ abandonedCheckoutUrl: confirmedUrl, completedAt: null, updatedAt: checkout.updated_at }]));
    vi.stubGlobal("fetch", fetchMock);
    expect(await verifyShopifyCheckoutRecovery(target)).toEqual({ updatedAt: new Date(checkout.updated_at), checkoutUrl: confirmedUrl });
    expect(fetchMock).toHaveBeenCalledWith(`https://${domain}/admin/api/2026-10/graphql.json`, expect.objectContaining({ redirect: "error" }));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).variables).toMatchObject({ after: "next", query: expect.stringContaining("recovery_state:not_recovered") });
    expect(mocks.linkFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: {
      tenantId: "t1", integrationId: "int-1", objectType: "shopify_checkout_completed", remoteId: checkoutHash,
    } }));
  });

  it("does not authorize recovery on unmatched, recovered, unavailable, changed-recipient or newly completed checkouts", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([{ abandonedCheckoutUrl: confirmedUrl, completedAt: checkout.updated_at, updatedAt: checkout.updated_at }]))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(response([{ abandonedCheckoutUrl: confirmedUrl, completedAt: null, updatedAt: checkout.updated_at, billingAddress: { phone: "+919876543210" } }]))
      .mockResolvedValueOnce(response([{ abandonedCheckoutUrl: confirmedUrl, completedAt: null, updatedAt: checkout.updated_at }]));
    vi.stubGlobal("fetch", fetchMock);
    for (let attempt = 0; attempt < 4; attempt += 1) expect(await verifyShopifyCheckoutRecovery(target)).toBeNull();
    mocks.linkFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "completed" });
    expect(await verifyShopifyCheckoutRecovery(target)).toBeNull();
    mocks.linkFindFirst.mockResolvedValueOnce({ id: "completed" });
    expect(await verifyShopifyCheckoutRecovery(target)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});

describe("Calendly bookings and signatures", () => {
  it("accepts only a fresh, correctly signed delivery", async () => {
    const { verifyCalendlySignature, normalizeStoreUrl } = await import("./oneClickConnect.service");
    const body = Buffer.from('{"event":"invitee.created"}');
    const now = 1_790_000_000_000;
    const sign = (t: number) => `t=${t},v1=${crypto.createHmac("sha256", "key").update(`${t}.${body}`).digest("hex")}`;
    expect(verifyCalendlySignature(body, sign(now / 1000), "key", now)).toBe(true);
    expect(verifyCalendlySignature(body, sign(now / 1000 - 301), "key", now)).toBe(false);
    expect(verifyCalendlySignature(body, sign(now / 1000), "other", now)).toBe(false);
    expect(verifyCalendlySignature(body, sign(now / 1000), "", now)).toBe(false);
    expect(normalizeStoreUrl("mystore.com/shop/")).toBe("https://mystore.com");
    expect(normalizeStoreUrl("https://mystore.com/store/wp-admin/")).toBe("https://mystore.com/store");
    for (const bad of ["http://mystore.com", "https://user@mystore.com", "localhost", "https://mystore.com:8443", ""]) expect(() => normalizeStoreUrl(bad)).toThrow("web address");
  });
  it("skips a moved booking's cancellation and a booking without a number", async () => {
    const { handleCalendlyEvent } = await import("./integrationEvents.service");
    const send = (event: string, payload: Record<string, unknown>) => handleCalendlyEvent({ tenantId: "t1", integrationId: "i1", body: { event, payload: { uri: "https://api.calendly.com/x", ...payload } } });
    await expect(send("invitee.canceled", { rescheduled: true, text_reminder_number: "+919999988888" })).resolves.toEqual({ outcome: "skipped_unhandled_topic" });
    await expect(send("invitee.created", {})).resolves.toEqual({ outcome: "skipped_no_phone" });
    await expect(send("routing_form", {})).resolves.toEqual({ outcome: "skipped_unhandled_topic" });
  });
});
