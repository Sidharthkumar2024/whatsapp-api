import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  intFindFirst: vi.fn(), intUpdate: vi.fn(), tplFindFirst: vi.fn(), evCreate: vi.fn(), evFindMany: vi.fn(), evDeleteMany: vi.fn(),
  redis: new Map<string, string>(),
}));
vi.mock("@nexaflow/db", () => ({
  IntegrationProvider: { INCOMING_WEBHOOK: "INCOMING_WEBHOOK" },
  IntegrationStatus: { CONNECTED: "CONNECTED", DISABLED: "DISABLED" },
  prisma: {
    integration: { findFirst: m.intFindFirst, update: m.intUpdate },
    whatsAppTemplate: { findFirst: m.tplFindFirst },
    incomingWebhookEvent: { create: m.evCreate, findMany: m.evFindMany, deleteMany: m.evDeleteMany },
  },
}));
vi.mock("../lib/redis", () => ({
  getRedis: async () => ({
    set: async (k: string, v: string, o: { NX?: boolean }) => { if (o?.NX && m.redis.has(k)) return null; m.redis.set(k, v); return "OK"; },
    del: async (k: string) => { m.redis.delete(k); return 1; },
  }),
}));

import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { handleIncomingDelivery, hashToken, maskPhoneForLog, readPath, tokenMatches, validPath } from "./incomingWebhook.service";

const TOKEN = "iwh_test-token-123456";
const hook = (over: Record<string, unknown> = {}) => ({
  id: "iw1", tenantId: "t1", label: "New order", status: "CONNECTED", tenant: { status: "ACTIVE" },
  config: { templateId: "tpl1", phonePath: "customer.phone", namePath: "customer.name", paramPaths: ["customer.name", "order.id"], idPath: null, tokenHash: hashToken(TOKEN), tokenHint: "3456" },
  ...over,
});
const payload = { customer: { phone: "+91 98765 43210", name: "Asha" }, order: { id: 1042 } };
const send = vi.fn();
const deliver = (over: Partial<Parameters<typeof handleIncomingDelivery>[0]> = {}) =>
  handleIncomingDelivery({ integrationId: "iw1", token: TOKEN, idempotencyKey: null, payload, send, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  m.redis.clear();
  m.intFindFirst.mockResolvedValue(hook());
  m.tplFindFirst.mockResolvedValue({ name: "order_confirmed", language: "en", status: "APPROVED" });
  m.evFindMany.mockResolvedValue([]);
  send.mockResolvedValue({ messageId: "msg1" });
});

describe("helpers", () => {
  it("reads dot paths, list items and numbers", () => {
    expect(readPath(payload, "customer.phone")).toBe("+91 98765 43210");
    expect(readPath(payload, "order.id")).toBe("1042");
    expect(readPath({ items: [{ name: "Mug" }] }, "items[0].name")).toBe("Mug");
    expect(readPath(payload, "customer")).toBeNull();
    expect(readPath(payload, "missing.path")).toBeNull();
  });
  it("accepts only simple field paths", () => {
    expect(validPath("customer.phone")).toBe(true);
    expect(validPath("items[0].name")).toBe(true);
    expect(validPath("a..b")).toBe(false);
    expect(validPath("constructor.prototype; drop")).toBe(false);
  });
  it("checks tokens against the stored hash only", () => {
    expect(tokenMatches(TOKEN, hashToken(TOKEN))).toBe(true);
    expect(tokenMatches("wrong", hashToken(TOKEN))).toBe(false);
    expect(tokenMatches(null, hashToken(TOKEN))).toBe(false);
    expect(maskPhoneForLog("+91 98765 43210")).toBe("+••••••••3210");
  });
});

describe("deliveries", () => {
  it("sends the template with values from the JSON and logs it", async () => {
    const out = await deliver();
    expect(out).toEqual({ status: 200, body: { success: true, data: { sent: true, messageId: "msg1" } } });
    expect(send).toHaveBeenCalledWith({ tenantId: "t1", phoneNumber: "+91 98765 43210", templateName: "order_confirmed", languageCode: "en", bodyParams: ["Asha", "1042"], contactName: "Asha", reason: "Incoming webhook: New order" });
    expect(m.tplFindFirst.mock.calls[0][0].where).toEqual({ id: "tpl1", tenantId: "t1" });
    expect(m.evCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", integrationId: "iw1", ok: true, outcome: "sent", phone: "+••••••••3210", messageId: "msg1" });
  });
  it("gives the same answer for an unknown webhook and a wrong token", async () => {
    expect((await deliver({ token: "nope" })).status).toBe(401);
    m.intFindFirst.mockResolvedValueOnce(null);
    expect((await deliver()).status).toBe(401);
    expect(send).not.toHaveBeenCalled();
    expect(m.evCreate).not.toHaveBeenCalled();
  });
  it("refuses when the webhook or account is off", async () => {
    m.intFindFirst.mockResolvedValueOnce(hook({ status: "DISABLED" }));
    expect((await deliver()).status).toBe(403);
    m.intFindFirst.mockResolvedValueOnce(hook({ tenant: { status: "SUSPENDED" } }));
    expect((await deliver()).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });
  it("explains missing phone or values with 422", async () => {
    const noPhone = await deliver({ payload: { customer: {} } });
    expect(noPhone.status).toBe(422);
    expect(noPhone.body.error?.message).toMatch(/customer.phone/);
    const noValue = await deliver({ payload: { customer: { phone: "+919876543210", name: "Asha" } } });
    expect(noValue.body.error?.message).toMatch(/order.id/);
    expect(send).not.toHaveBeenCalled();
  });
  it("sends a repeated delivery once", async () => {
    expect((await deliver({ idempotencyKey: "order-1042" })).body.data).toMatchObject({ sent: true });
    expect((await deliver({ idempotencyKey: "order-1042" })).body.data).toEqual({ duplicate: true });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("lets a failed delivery be retried, and passes the reason on", async () => {
    send.mockRejectedValueOnce(new ApiError(ErrorCodes.BAD_REQUEST, 400, "Contact has opted out; cannot send."));
    const failed = await deliver({ idempotencyKey: "k1" });
    expect(failed.status).toBe(400);
    expect(m.evCreate.mock.calls.at(-1)![0].data).toMatchObject({ ok: false, outcome: "opted_out" });
    expect((await deliver({ idempotencyKey: "k1" })).body.data).toMatchObject({ sent: true });
  });
  it("refuses when the template is no longer approved", async () => {
    m.tplFindFirst.mockResolvedValueOnce({ name: "x", language: "en", status: "REJECTED" });
    expect((await deliver()).status).toBe(409);
    expect(send).not.toHaveBeenCalled();
  });
  it.each(["LOCATION", "GIF"])("rejects a synced %s template before calling the send adapter", async (headerType) => {
    m.tplFindFirst.mockResolvedValue({ name: "rich_header", language: "en", status: "APPROVED", headerType });
    const result = await deliver({ idempotencyKey: "rich-header" });
    expect(result.status).toBe(409);
    expect(result.body.error?.message).toMatch(/require/i);
    expect(m.evCreate.mock.calls.at(-1)?.[0].data).toMatchObject({ ok: false, outcome: "not_sent" });
    expect(send).not.toHaveBeenCalled();
    expect(m.redis.size).toBe(0);
  });
});
