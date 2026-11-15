import { beforeEach, describe, expect, it, vi } from "vitest";

const redis = {
  set: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
  eval: vi.fn(),
};

vi.mock("../lib/redis", () => ({
  getRedis: vi.fn(async () => redis),
}));

import {
  assertCanAccessSupportTenant,
  canStartPinSupportAccess,
  consumeSupportAccessPin,
  digestSupportPin,
  generateSixDigitSupportPin,
  issueSupportAccessPin,
  parseSupportAccessPinRecord,
  supportAccessPinKey,
  supportPinMatches,
} from "./supportAccess.service";

describe("support access PIN", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-hmac";
  });

  it("generates a zero-padded six-digit code", () => {
    for (let index = 0; index < 50; index += 1) {
      expect(generateSixDigitSupportPin()).toMatch(/^\d{6}$/);
    }
  });

  it("uses a tenant hash tag and tenant-bound digest", () => {
    expect(supportAccessPinKey("tenant_1")).toBe(
      "support-access:{tenant_1}:pin",
    );
    const digest = digestSupportPin("tenant_1", "123456");
    expect(supportPinMatches("tenant_1", "123456", digest)).toBe(true);
    expect(supportPinMatches("tenant_2", "123456", digest)).toBe(false);
    expect(supportPinMatches("tenant_1", "654321", digest)).toBe(false);
  });

  it("allows only platform and partner operators", () => {
    expect(canStartPinSupportAccess("SUPER_ADMIN")).toBe(true);
    expect(canStartPinSupportAccess("WHITE_LABEL_ADMIN")).toBe(true);
    expect(canStartPinSupportAccess("BUSINESS_ADMIN")).toBe(false);
    expect(canStartPinSupportAccess("TEAM_LEAD")).toBe(false);
    expect(canStartPinSupportAccess("AGENT")).toBe(false);
  });

  it("allows a partner only inside its own customer tree", () => {
    expect(() =>
      assertCanAccessSupportTenant({
        actorRole: "WHITE_LABEL_ADMIN",
        actorTenantId: "partner_1",
        targetParentTenantId: "partner_1",
      }),
    ).not.toThrow();
    expect(() =>
      assertCanAccessSupportTenant({
        actorRole: "WHITE_LABEL_ADMIN",
        actorTenantId: "partner_1",
        targetParentTenantId: "partner_2",
      }),
    ).toThrow(/does not belong/i);
    expect(() =>
      assertCanAccessSupportTenant({
        actorRole: "SUPER_ADMIN",
        actorTenantId: undefined,
        targetParentTenantId: "partner_2",
      }),
    ).not.toThrow();
  });

  it("stores only a digest and returns the raw PIN once", async () => {
    redis.set.mockResolvedValue("OK");
    const issued = await issueSupportAccessPin({
      tenantId: "tenant_1",
      issuedByUserId: "user_1",
    });
    expect(issued.pin).toMatch(/^\d{6}$/);
    const stored = parseSupportAccessPinRecord(redis.set.mock.calls[0][1]);
    expect(stored?.digest).toHaveLength(64);
    expect(redis.set.mock.calls[0][1]).not.toContain(issued.pin);
    expect(stored?.tenantId).toBe("tenant_1");
  });

  it("atomically consumes a correct PIN", async () => {
    const digest = digestSupportPin("tenant_1", "123456");
    redis.get.mockResolvedValue(
      JSON.stringify({
        grantId: "grant_1",
        tenantId: "tenant_1",
        issuedByUserId: "user_1",
        digest,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        attempts: 0,
        maxAttempts: 5,
      }),
    );
    redis.eval.mockResolvedValue(1);

    await expect(
      consumeSupportAccessPin({ tenantId: "tenant_1", pin: "123456" }),
    ).resolves.toEqual({
      ok: true,
      grantId: "grant_1",
      issuedByUserId: "user_1",
    });
    expect(redis.eval).toHaveBeenCalledOnce();
  });

  it("increments an invalid attempt without disclosing the digest", async () => {
    const digest = digestSupportPin("tenant_1", "123456");
    redis.get.mockResolvedValue(
      JSON.stringify({
        grantId: "grant_1",
        tenantId: "tenant_1",
        issuedByUserId: "user_1",
        digest,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        attempts: 0,
        maxAttempts: 5,
      }),
    );
    redis.eval.mockResolvedValue("INVALID");

    await expect(
      consumeSupportAccessPin({ tenantId: "tenant_1", pin: "000000" }),
    ).resolves.toEqual({ ok: false, reason: "INVALID" });
    expect(redis.eval.mock.calls[0][1].arguments).toEqual(["grant_1"]);
  });

  it("fails closed for malformed or expired records", async () => {
    redis.get.mockResolvedValueOnce("not-json").mockResolvedValueOnce(
      JSON.stringify({
        grantId: "grant_1",
        tenantId: "tenant_1",
        issuedByUserId: "user_1",
        digest: digestSupportPin("tenant_1", "123456"),
        createdAt: new Date(Date.now() - 120_000).toISOString(),
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        attempts: 0,
        maxAttempts: 5,
      }),
    );

    await expect(
      consumeSupportAccessPin({ tenantId: "tenant_1", pin: "123456" }),
    ).resolves.toEqual({ ok: false, reason: "MISSING" });
    await expect(
      consumeSupportAccessPin({ tenantId: "tenant_1", pin: "123456" }),
    ).resolves.toEqual({ ok: false, reason: "MISSING" });
    expect(redis.del).toHaveBeenCalledWith(supportAccessPinKey("tenant_1"));
  });
});
