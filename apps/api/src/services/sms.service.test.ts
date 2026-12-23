import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  create: vi.fn(),
  updateMany: vi.fn(),
  segmentFindFirst: vi.fn(),
  contactFindMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    smsConfig: { findUnique: mocks.findUnique, upsert: mocks.upsert },
    smsMessage: { create: mocks.create, updateMany: mocks.updateMany },
    segment: { findFirst: mocks.segmentFindFirst },
    contact: { findMany: mocks.contactFindMany },
  },
}));

import { broadcastToSegment, normalizeSmsRecipient, sendSms, smsSegments, upsertConfig } from "./sms.service";
import { decryptToken, isEncryptedToken } from "../lib/tokenCrypto";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => ({ id: "m1", ...a.data }));
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("smsSegments", () => {
  it("counts GSM-7 segments (160 / 153)", () => {
    expect(smsSegments("")).toBe(0);
    expect(smsSegments("hello")).toBe(1);
    expect(smsSegments("a".repeat(160))).toBe(1);
    expect(smsSegments("a".repeat(161))).toBe(2);
  });
  it("counts Unicode segments (70 / 67) when non-GSM chars appear", () => {
    expect(smsSegments("你好")).toBe(1);
    expect(smsSegments("你".repeat(71))).toBe(2); // 71 > 70 single-segment limit
  });
});

describe("normalizeSmsRecipient", () => {
  it("keeps a leading + and strips other chars", () => {
    expect(normalizeSmsRecipient("+91 98765-43210")).toBe("+919876543210");
    expect(normalizeSmsRecipient("9876543210")).toBe("9876543210");
  });
  it("rejects too-short numbers", () => {
    expect(normalizeSmsRecipient("123")).toBeNull();
  });
});

describe("sendSms", () => {
  it("encrypts new and legacy saved credentials without double encryption or public disclosure", async () => {
    mocks.findUnique.mockResolvedValue({ apiKey: "legacy-key", apiSecret: "legacy-secret" });
    mocks.upsert.mockImplementation(({ create }: { create: Record<string, unknown> }) => create);
    const publicValue = await upsertConfig("t1", { enabled: true });
    const sealed = mocks.upsert.mock.calls[0][0].update;
    expect(isEncryptedToken(sealed.apiKey)).toBe(true); expect(decryptToken(sealed.apiKey)).toBe("legacy-key"); expect(decryptToken(sealed.apiSecret)).toBe("legacy-secret");
    expect(JSON.stringify(publicValue)).not.toMatch(/legacy-key|legacy-secret|v1:/);
    mocks.findUnique.mockResolvedValue(sealed);
    await upsertConfig("t1", { enabled: true });
    expect(mocks.upsert.mock.calls[1][0].update.apiKey).toBe(sealed.apiKey);
  });
  it("rejects saved private endpoints before connecting", async () => {
    mocks.findUnique.mockResolvedValue({ provider: "GENERIC", enabled: true, baseUrl: "http://127.0.0.1:5432" });
    const msg = await sendSms({ tenantId: "t1", to: "+919876543210", body: "hi" });
    expect(msg).toMatchObject({ status: "FAILED", providerMessageId: null, error: expect.stringMatching(/public IP/i) });
  });

  it("rejects a new private endpoint before persisting gateway credentials", async () => {
    await expect(upsertConfig("t1", { baseUrl: "http://[::ffff:127.0.0.1]", apiKey: "test-key" })).rejects.toThrow(/public IP/i);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("throws when the gateway is missing or disabled", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await expect(sendSms({ tenantId: "t1", to: "+919876543210", body: "hi" })).rejects.toThrow(
      /not configured or is disabled/i,
    );

    mocks.findUnique.mockResolvedValue({ provider: "GENERIC", enabled: false, baseUrl: "https://x" });
    await expect(sendSms({ tenantId: "t1", to: "+919876543210", body: "hi" })).rejects.toThrow(
      /disabled/i,
    );
  });

  it("records a FAILED message when enabled but no gateway URL is set", async () => {
    mocks.findUnique.mockResolvedValue({
      provider: "GENERIC",
      enabled: true,
      baseUrl: null,
      apiKey: null,
      senderId: null,
    });
    const msg = await sendSms({ tenantId: "t1", to: "+91 98765 43210", body: "hello" });
    expect(mocks.create).toHaveBeenCalled();
    expect(msg.status).toBe("FAILED");
    expect(msg.to).toBe("+919876543210");
    expect(msg.segments).toBe(1);
    expect(String(msg.error)).toMatch(/gateway url/i);
  });

  it("rejects an invalid recipient", async () => {
    mocks.findUnique.mockResolvedValue({ provider: "GENERIC", enabled: true, baseUrl: "https://x" });
    await expect(sendSms({ tenantId: "t1", to: "12", body: "hi" })).rejects.toThrow(/recipient/i);
  });
});

describe("broadcastToSegment", () => {
  it("404s for a missing segment", async () => {
    mocks.segmentFindFirst.mockResolvedValue(null);
    await expect(broadcastToSegment("t1", "nope", "hi")).rejects.toThrow(/segment not found/i);
  });

  it("throws when the gateway is disabled", async () => {
    mocks.segmentFindFirst.mockResolvedValue({ id: "s1", sources: ["META_ADS"] });
    mocks.findUnique.mockResolvedValue({ provider: "GENERIC", enabled: false });
    await expect(broadcastToSegment("t1", "s1", "hi")).rejects.toThrow(/disabled/i);
  });

  it("dispatches to every contact and tallies results (no gateway URL → all failed)", async () => {
    mocks.segmentFindFirst.mockResolvedValue({ id: "s1", sources: ["META_ADS"] });
    mocks.findUnique.mockResolvedValue({ provider: "GENERIC", enabled: true, baseUrl: null });
    mocks.contactFindMany.mockResolvedValue([
      { id: "c1", phoneNumber: "+919876543210" },
      { id: "c2", phoneNumber: "+919811111111" },
      { id: "c3", phoneNumber: "12" }, // invalid → failed without a dispatch attempt
    ]);
    const result = await broadcastToSegment("t1", "s1", "hello");
    expect(result).toEqual({ total: 3, sent: 0, failed: 3 });
    // a log row is written for each valid recipient (2), not the invalid one
    expect(mocks.create).toHaveBeenCalledTimes(2);
  });
});
