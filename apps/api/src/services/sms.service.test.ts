import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    smsConfig: { findUnique: mocks.findUnique },
    smsMessage: { create: mocks.create },
  },
}));

import { normalizeSmsRecipient, sendSms, smsSegments } from "./sms.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => ({ id: "m1", ...a.data }));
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
