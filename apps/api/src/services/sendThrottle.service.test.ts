// T-071: send-throttle coverage — per-tenant and per-phone sliding
// windows, fail-open behaviour, the 429 wrapper, and recordSend's
// counter writes. Redis is replaced with a call-recording fake; the
// wallet-debit half of T-071 lives in billing.service.test.ts.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { ApiError } from "@nexaflow/shared";

const mocks = vi.hoisted(() => ({
  zRemRangeByScore: vi.fn(),
  zCard: vi.fn(),
  zAdd: vi.fn(),
  expire: vi.fn(),
  incr: vi.fn(),
  get: vi.fn(),
  getRedis: vi.fn(),
}));

vi.mock("../lib/redis", () => ({
  getRedis: mocks.getRedis,
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: vi.fn() },
  },
}));

import { canSendNow, recordSend, assertCanSend } from "./sendThrottle.service";

const fakeRedis = {
  zRemRangeByScore: mocks.zRemRangeByScore,
  zCard: mocks.zCard,
  zAdd: mocks.zAdd,
  expire: mocks.expire,
  incr: mocks.incr,
  get: mocks.get,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getRedis.mockResolvedValue(fakeRedis);
  mocks.get.mockResolvedValue(null); // monthly counter empty
  mocks.zRemRangeByScore.mockResolvedValue(0);
  mocks.zCard.mockResolvedValue(0);
  mocks.zAdd.mockResolvedValue(1);
  mocks.expire.mockResolvedValue(1);
  mocks.incr.mockResolvedValue(1);
});

describe("canSendNow — per-tenant window", () => {
  it("allows a send when under the per-second limit", async () => {
    mocks.zCard.mockResolvedValue(3);
    const result = await canSendNow("t1");
    expect(result.allowed).toBe(true);
  });

  it("blocks when the tenant window is at the limit (default 20/s)", async () => {
    mocks.zCard.mockResolvedValue(20);
    const result = await canSendNow("t1");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("rate limit");
    expect(result.retryAfterMs).toBe(1000);
  });

  it("prunes expired window entries before counting", async () => {
    await canSendNow("t1");
    expect(mocks.zRemRangeByScore).toHaveBeenCalledWith(
      "send:{t1}:sec",
      0,
      expect.any(Number),
    );
  });
});

describe("canSendNow — per-phone window (T-093)", () => {
  it("also gates against the WABA phone-number ceiling", async () => {
    // Tenant window fine (first zCard), phone window saturated (second).
    mocks.zCard.mockResolvedValueOnce(1).mockResolvedValueOnce(80);
    const result = await canSendNow("t1", { phoneNumberId: "ph-9" });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("phone-number rate limit");
  });

  it("skips the phone check when no phoneNumberId is supplied", async () => {
    await canSendNow("t1");
    expect(mocks.zCard).toHaveBeenCalledTimes(1);
  });
});

describe("canSendNow — fail-open", () => {
  it("allows the send when Redis is unavailable", async () => {
    mocks.getRedis.mockRejectedValue(new Error("ECONNREFUSED"));
    const result = await canSendNow("t1");
    expect(result.allowed).toBe(true);
  });
});

describe("assertCanSend", () => {
  it("throws ApiError 429 when throttled", async () => {
    mocks.zCard.mockResolvedValue(20);
    await expect(assertCanSend("t1")).rejects.toMatchObject({
      statusCode: 429,
    });
    await expect(assertCanSend("t1")).rejects.toBeInstanceOf(ApiError);
  });

  it("resolves quietly when allowed", async () => {
    mocks.zCard.mockResolvedValue(0);
    await expect(assertCanSend("t1")).resolves.toBeUndefined();
  });
});

describe("recordSend", () => {
  it("writes the sliding window and monthly counter", async () => {
    await recordSend("t1");
    expect(mocks.zAdd).toHaveBeenCalledWith(
      "send:{t1}:sec",
      expect.objectContaining({ score: expect.any(Number) }),
    );
    const monthKey = mocks.incr.mock.calls[0][0] as string;
    expect(monthKey).toMatch(/^send:\{t1\}:month:\d{4}-\d{2}$/);
  });

  it("also records the per-phone window when phoneNumberId is given", async () => {
    await recordSend("t1", { phoneNumberId: "ph-9" });
    expect(mocks.zAdd).toHaveBeenCalledWith(
      "send:phone:{ph-9}:sec",
      expect.anything(),
    );
  });

  it("swallows Redis failures (recording is best-effort)", async () => {
    mocks.getRedis.mockRejectedValue(new Error("down"));
    await expect(recordSend("t1")).resolves.toBeUndefined();
  });
});
