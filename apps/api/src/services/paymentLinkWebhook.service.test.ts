import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ intFindFirst: vi.fn(), intUpdate: vi.fn(), orderFindFirst: vi.fn(), getOrder: vi.fn(), sync: vi.fn(), redis: new Map<string, string>() }));
vi.mock("@nexaflow/db", () => ({
  IntegrationProvider: { RAZORPAY: "RAZORPAY" },
  IntegrationStatus: { CONNECTED: "CONNECTED", DISABLED: "DISABLED" },
  prisma: { integration: { findFirst: m.intFindFirst, update: m.intUpdate }, order: { findFirst: m.orderFindFirst } },
}));
vi.mock("../lib/tokenCrypto", () => ({ encryptToken: (s: string) => `enc:${s}`, decryptToken: (s: string) => s.replace(/^enc:/, "") }));
vi.mock("../lib/redis", () => ({
  getRedis: async () => ({
    set: async (k: string, v: string, o: { NX?: boolean }) => { if (o?.NX && m.redis.has(k)) return null; m.redis.set(k, v); return "OK"; },
    del: async (k: string) => { m.redis.delete(k); return 1; },
  }),
}));
vi.mock("./order.service", () => ({ getOrder: m.getOrder }));
vi.mock("./paymentInChat.service", () => ({ syncPaymentLink: m.sync }));

import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { handlePaymentLinkWebhook, verifyRazorpaySignature } from "./paymentLinkWebhook.service";

const SECRET = "whsec-test-123";
const event = (name: string, linkId = "plink_ABC123xyz") => ({ event: name, payload: { payment_link: { entity: { id: linkId, status: "paid" } } } });
function deliver(body: unknown, opts: { secret?: string; eventId?: string; signature?: string } = {}) {
  const raw = Buffer.from(JSON.stringify(body));
  const sig = opts.signature ?? crypto.createHmac("sha256", opts.secret ?? SECRET).update(raw).digest("hex");
  return handlePaymentLinkWebhook({ integrationId: "rz1", rawBody: raw, signature: sig, eventId: opts.eventId, payload: body });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.redis.clear();
  m.intFindFirst.mockResolvedValue({ id: "rz1", tenantId: "t1", status: "CONNECTED", tenant: { status: "ACTIVE" }, config: { secretEnc: `enc:${SECRET}`, secretHint: "-123" } });
  m.intUpdate.mockResolvedValue({});
  m.orderFindFirst.mockResolvedValue({ id: "ord1", contactId: "c1" });
  m.getOrder.mockResolvedValue({ id: "ord1", paymentRef: "plink_ABC123xyz" });
  m.sync.mockResolvedValue({ orderId: "ord1", orderStatus: "PAID", linkStatus: "paid" });
});

describe("verifyRazorpaySignature", () => {
  it("accepts only the hex HMAC of the raw body", () => {
    const raw = Buffer.from('{"a":1}');
    const good = crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
    expect(verifyRazorpaySignature(raw, good, SECRET)).toBe(true);
    expect(verifyRazorpaySignature(Buffer.from('{"a":2}'), good, SECRET)).toBe(false);
    expect(verifyRazorpaySignature(raw, good, "other")).toBe(false);
    expect(verifyRazorpaySignature(raw, "zz", SECRET)).toBe(false);
    expect(verifyRazorpaySignature(undefined, good, SECRET)).toBe(false);
  });
});

describe("handlePaymentLinkWebhook", () => {
  it("syncs the order from Razorpay on a paid event", async () => {
    const out = await deliver(event("payment_link.paid"), { eventId: "evt_1" });
    expect(out.status).toBe(200);
    expect(out.body.data).toMatchObject({ outcome: "synced", orderStatus: "PAID" });
    expect(m.orderFindFirst.mock.calls[0][0].where).toEqual({ tenantId: "t1", paymentRef: "plink_ABC123xyz" });
    expect(m.sync).toHaveBeenCalledWith({ tenantId: "t1", order: { id: "ord1", paymentRef: "plink_ABC123xyz" }, contactId: "c1", source: "razorpay_webhook" });
  });
  it("refuses a bad signature or unknown webhook with the same 401", async () => {
    expect((await deliver(event("payment_link.paid"), { secret: "wrong" })).status).toBe(401);
    m.intFindFirst.mockResolvedValueOnce(null);
    expect((await deliver(event("payment_link.paid"))).status).toBe(401);
    expect(m.sync).not.toHaveBeenCalled();
  });
  it("ignores other events, repeats and links it doesn't know", async () => {
    expect((await deliver(event("payment.captured"))).body.data).toMatchObject({ outcome: "ignored_event" });
    await deliver(event("payment_link.expired"), { eventId: "evt_2" });
    expect((await deliver(event("payment_link.expired"), { eventId: "evt_2" })).body.data).toEqual({ outcome: "duplicate" });
    m.orderFindFirst.mockResolvedValueOnce(null);
    expect((await deliver(event("payment_link.cancelled"))).body.data).toEqual({ outcome: "unknown_link" });
    expect((await deliver(event("payment_link.paid", "../etc"))).body.data).toEqual({ outcome: "ignored_no_link" });
    expect(m.sync).toHaveBeenCalledTimes(1);
  });
  it("asks Razorpay to retry a temporary failure, and allows the retry", async () => {
    m.sync.mockRejectedValueOnce(new Error("Razorpay GET /payment_links failed (503)"));
    expect((await deliver(event("payment_link.paid"), { eventId: "evt_3" })).status).toBe(500);
    expect((await deliver(event("payment_link.paid"), { eventId: "evt_3" })).body.data).toMatchObject({ outcome: "synced" });
  });
  it("acknowledges problems a retry can't fix", async () => {
    m.sync.mockRejectedValueOnce(new ApiError(ErrorCodes.CONFLICT, 409, "Razorpay payment link does not match the order."));
    const out = await deliver(event("payment_link.paid"));
    expect(out).toEqual({ status: 200, body: { success: true, data: { outcome: "not_synced" } } });
    expect(m.intUpdate.mock.calls.at(-1)![0].data.error).toMatch(/does not match/);
  });
  it("does nothing while turned off", async () => {
    m.intFindFirst.mockResolvedValueOnce({ id: "rz1", tenantId: "t1", status: "DISABLED", tenant: { status: "ACTIVE" }, config: { secretEnc: `enc:${SECRET}` } });
    expect((await deliver(event("payment_link.paid"))).body.data).toEqual({ outcome: "ignored_disabled" });
    expect(m.sync).not.toHaveBeenCalled();
  });
});
