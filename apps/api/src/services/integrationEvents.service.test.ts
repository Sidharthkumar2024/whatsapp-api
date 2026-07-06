// Phase 3: e-commerce event handling — HMAC verification, topic → tag
// mapping, contact upsert + one-shot flow trigger.

import crypto from "node:crypto";
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  contactUpsert: vi.fn(),
  contactUpdate: vi.fn(),
  integrationUpdate: vi.fn(),
  integrationFindFirst: vi.fn(),
  vaultFindFirst: vi.fn(),
  dispatchFlowTriggers: vi.fn(),
  decryptToken: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    contact: { upsert: mocks.contactUpsert, update: mocks.contactUpdate },
    integration: {
      update: mocks.integrationUpdate,
      findFirst: mocks.integrationFindFirst,
    },
    secretVaultEntry: { findFirst: mocks.vaultFindFirst },
  },
}));
vi.mock("./flow/flowTrigger.service", () => ({
  dispatchFlowTriggers: mocks.dispatchFlowTriggers,
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptToken: mocks.decryptToken }));

import {
  verifyBase64Hmac,
  handleShopifyEvent,
  handleWooEvent,
  resolveIntegrationForEvent,
} from "./integrationEvents.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.contactUpsert.mockResolvedValue({ id: "c-1", tags: [] });
  mocks.contactUpdate.mockResolvedValue({});
  mocks.integrationUpdate.mockResolvedValue({});
  mocks.dispatchFlowTriggers.mockResolvedValue(undefined);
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
  });

  it("refines updated orders by status", async () => {
    const result = await handleWooEvent({
      ...base,
      topic: "order.updated",
      payload: { status: "completed", billing: { phone: "+919888877777" } },
    });
    expect(result.tag).toBe("woo-order-completed");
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
    });
  });

  it("returns null for unknown or inactive integrations", async () => {
    mocks.integrationFindFirst.mockResolvedValue(null);
    expect(await resolveIntegrationForEvent("nope", "SHOPIFY")).toBeNull();
  });
});
