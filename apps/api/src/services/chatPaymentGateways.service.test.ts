import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn(), fetch: vi.fn() }));
vi.mock("@nexaflow/db", () => {
  const secretVaultEntry = { findMany: mocks.findMany, create: mocks.create, update: mocks.update, deleteMany: mocks.deleteMany };
  return { prisma: { secretVaultEntry, $transaction: (work: unknown) => (typeof work === "function" ? work({ secretVaultEntry }) : Promise.all(work as Promise<unknown>[])) } };
});
vi.mock("../lib/tokenCrypto", () => ({ decryptToken: (value: string) => value.replace("enc:", ""), encryptToken: (value: string) => `enc:${value}` }));
vi.mock("./platformSettings.service", () => ({ getWebUrl: async () => "https://app.example.com" }));

import {
  activeChatGateway, assertGatewayCurrency, chooseChatGateway, connectChatGateway, createGatewayLink, gatewayOfRef, getGatewayAccount, readGatewayLink,
  type GatewayAccount, type OtherGateway,
} from "./chatPaymentGateways.service";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const account = (gateway: OtherGateway): GatewayAccount => ({ gateway, keyId: "id", secret: "secret-1234", live: false, merchantId: "m1", clientVersion: "1" });
const link = { orderId: "ord1", conversationId: "conv1", amount: 149950, currency: "INR", description: "Blue kurta", customerName: "Asha", customerPhone: "+919999988888" };
const row = (provider: string, metadata: object) => ({ id: provider, provider, last4: "1234", ciphertext: "enc:key", metadata: JSON.stringify(metadata) });
const sent = (index = 0) => ({ url: String(mocks.fetch.mock.calls[index][0]), init: mocks.fetch.mock.calls[index][1] as RequestInit });

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.findMany.mockResolvedValue([]);
});

describe("choosing the gateway", () => {
  it("prefers the chosen one, then Razorpay, and ignores other saved secrets", async () => {
    expect(await activeChatGateway("t1")).toBe("RAZORPAY");
    mocks.findMany.mockResolvedValue([row("STRIPE", { note: "platform use" }), row("CASHFREE", { chatPayments: true })]);
    expect(await activeChatGateway("t1")).toBe("CASHFREE");
    mocks.findMany.mockResolvedValue([row("CASHFREE", { chatPayments: true }), row("RAZORPAY", { keyId: "rzp_live_1" })]);
    expect(await activeChatGateway("t1")).toBe("RAZORPAY");
    mocks.findMany.mockResolvedValue([row("CASHFREE", { chatPayments: true, default: true }), row("RAZORPAY", { keyId: "rzp_live_1" })]);
    expect(await activeChatGateway("t1")).toBe("CASHFREE");
    expect(mocks.findMany.mock.calls.every(([query]) => query.where.tenantId === "t1" && query.where.scope === "CUSTOMER")).toBe(true);
  });
  it("knows a link's gateway from its reference", () => {
    expect(["plink_1", "cf_1", "pp_1", "pu_1", "cs_test_1", "manual"].map(gatewayOfRef)).toEqual(["RAZORPAY", "CASHFREE", "PHONEPE", "PAYU", "STRIPE", null]);
  });
  it("moves the choice and refuses one that is not connected", async () => {
    mocks.findMany.mockResolvedValue([row("CASHFREE", { chatPayments: true, default: true }), row("STRIPE", { chatPayments: true })]);
    await chooseChatGateway("t1", "STRIPE");
    expect(mocks.update.mock.calls.map(([query]) => [query.where.id, JSON.parse(query.data.metadata).default])).toEqual([["CASHFREE", false], ["STRIPE", true]]);
    await expect(chooseChatGateway("t1", "PAYU")).rejects.toMatchObject({ statusCode: 400 });
  });
  it("will not use a secret that was saved for something else", async () => {
    mocks.findMany.mockResolvedValue([row("STRIPE", {})]);
    await expect(getGatewayAccount("t1", "STRIPE")).rejects.toMatchObject({ statusCode: 400 });
  });
  it("keeps rupee-only gateways to rupees", () => {
    expect(() => assertGatewayCurrency("PHONEPE", "USD")).toThrow(/rupees/);
    expect(() => assertGatewayCurrency("STRIPE", "USD")).not.toThrow();
  });
});

describe("saving keys", () => {
  it("checks them with the gateway and stores them encrypted", async () => {
    mocks.fetch.mockResolvedValue(reply({ message: "link not found" }, 404));
    await connectChatGateway("t1", "u1", account("CASHFREE"));
    const { data } = mocks.create.mock.calls[0][0];
    expect(data).toMatchObject({ tenantId: "t1", scope: "CUSTOMER", provider: "CASHFREE", ciphertext: "enc:secret-1234", last4: "1234" });
    expect(data.metadata).not.toContain("secret-1234");
    expect(JSON.parse(data.metadata)).toMatchObject({ chatPayments: true, default: true, live: false });
  });
  it("saves nothing when the gateway refuses them", async () => {
    mocks.fetch.mockResolvedValue(reply({ message: "authentication Failed" }, 401));
    await expect(connectChatGateway("t1", "u1", account("CASHFREE"))).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("links", () => {
  it("Cashfree: rupees out, paise back", async () => {
    mocks.fetch.mockResolvedValueOnce(reply({ link_url: "https://payments.cashfree.com/links/x" }));
    expect(await createGatewayLink(account("CASHFREE"), link)).toEqual({ id: "cf_ord1", url: "https://payments.cashfree.com/links/x" });
    expect(sent().url).toBe("https://sandbox.cashfree.com/pg/links");
    expect(JSON.parse(String(sent().init.body))).toMatchObject({ link_id: "cf_ord1", link_amount: 1499.5, link_partial_payments: false, customer_details: { customer_phone: "9999988888" } });
    mocks.fetch.mockResolvedValueOnce(reply({ link_id: "cf_ord1", link_status: "PAID", link_amount: 1499.5, link_amount_paid: 1499.5, link_currency: "INR", link_notes: { nexaflow_conversation_id: "conv1" } }));
    expect(await readGatewayLink(account("CASHFREE"), "cf_ord1")).toMatchObject({ referenceId: "ord1", status: "paid", amount: 149950, amountPaid: 149950, conversationId: "conv1" });
  });
  it("PhonePe: signs in first and reads the order state", async () => {
    mocks.fetch.mockResolvedValueOnce(reply({ access_token: "tok" })).mockResolvedValueOnce(reply({ redirectUrl: "https://mercury.phonepe.com/x" }));
    expect(await createGatewayLink(account("PHONEPE"), link)).toEqual({ id: "pp_ord1", url: "https://mercury.phonepe.com/x" });
    expect(sent(1).init.headers).toMatchObject({ Authorization: "O-Bearer tok" });
    expect(JSON.parse(String(sent(1).init.body))).toMatchObject({ amount: 149950, merchantOrderId: "pp_ord1" });
    mocks.fetch.mockResolvedValueOnce(reply({ access_token: "tok" })).mockResolvedValueOnce(reply({ state: "FAILED", amount: 149950 }));
    expect(await readGatewayLink(account("PHONEPE"), "pp_ord1")).toMatchObject({ status: "expired", amountPaid: 0 });
  });
  it("PayU: treats an error inside a 200 as a failure, and an unpaid closed link as expired", async () => {
    mocks.fetch.mockResolvedValueOnce(reply({ access_token: "tok" })).mockResolvedValueOnce(reply({ status: -1, message: "description is required.", result: null }));
    await expect(createGatewayLink(account("PAYU"), link)).rejects.toThrow(/did not create/);
    mocks.fetch.mockResolvedValueOnce(reply({ access_token: "tok" })).mockResolvedValueOnce(reply({ status: 0, result: { invoiceNumber: "pu_ord1", totalAmount: 1499.5, totalAmountCollected: 0, active: false } }));
    expect(await readGatewayLink(account("PAYU"), "pu_ord1")).toMatchObject({ status: "expired", amount: 149950, amountPaid: 0 });
    mocks.fetch.mockResolvedValueOnce(reply({ access_token: "tok" })).mockResolvedValueOnce(reply({ status: 0, result: { invoiceNumber: "pu_ord1", totalAmount: 1499.5, totalAmountCollected: 1499.5, active: false } }));
    expect(await readGatewayLink(account("PAYU"), "pu_ord1")).toMatchObject({ status: "paid" });
  });
  it("PayU: may read links, takes its http links as https, and never calls a closed link unpaid without a figure", async () => {
    mocks.fetch.mockResolvedValueOnce(reply({ access_token: "tok" })).mockResolvedValueOnce(reply({ status: 0, result: { paymentLink: "http://pp72.pmny.in/a" } }));
    expect(await createGatewayLink(account("PAYU"), link)).toEqual({ id: "pu_ord1", url: "https://pp72.pmny.in/a" });
    expect(String(sent().init.body)).toContain("read_payment_links");
    mocks.fetch.mockResolvedValueOnce(reply({ access_token: "tok" })).mockResolvedValueOnce(reply({ status: 0, result: { invoiceNumber: "pu_ord1", totalAmount: 1499.5, active: false } }));
    expect(await readGatewayLink(account("PAYU"), "pu_ord1")).toMatchObject({ status: "open", amountPaid: 0 });
  });
  it("Stripe: one checkout per order, any currency", async () => {
    mocks.fetch.mockResolvedValueOnce(reply({ id: "cs_test_1", url: "https://checkout.stripe.com/c/1" }));
    expect(await createGatewayLink(account("STRIPE"), { ...link, currency: "USD" })).toEqual({ id: "cs_test_1", url: "https://checkout.stripe.com/c/1" });
    const body = new URLSearchParams(String(sent().init.body));
    expect([body.get("line_items[0][price_data][currency]"), body.get("line_items[0][price_data][unit_amount]"), body.get("client_reference_id")]).toEqual(["usd", "149950", "ord1"]);
    mocks.fetch.mockResolvedValueOnce(reply({ id: "cs_test_1", client_reference_id: "ord1", status: "complete", payment_status: "unpaid", amount_total: 149950, currency: "usd" }));
    expect(await readGatewayLink(account("STRIPE"), "cs_test_1")).toMatchObject({ status: "open", currency: "USD" });
  });
  it("refuses an address that is not https", async () => {
    mocks.fetch.mockResolvedValueOnce(reply({ link_url: "javascript:alert(1)" }));
    await expect(createGatewayLink(account("CASHFREE"), link)).rejects.toThrow(/did not return/);
  });
});
